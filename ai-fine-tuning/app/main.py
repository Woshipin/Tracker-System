"""
文件说明：Python AI 微调与 Function Calling FastAPI 微服务入口（端口 8001）
安全与稳定性升级：
  1. 内部密钥恒定时间比对（hmac.compare_digest）与生产严格鉴权开关；
  2. 请求体上限校验（512 KB）与每 IP 滑动窗口防刷限流（HTTP 429）；
  3. Pydantic 严格输入长度/历史条数限制，防止 Token 爆炸与 ReDoS；
  4. SSE 滑动窗口跨分片敏感信息脱敏；
  5. 结构化 JSON 日志、X-Request-ID 链路追踪与 /api/ai/metrics 运行指标接口。
"""

import asyncio
import hmac
import json
import re
import time
import uuid
from contextlib import asynccontextmanager
from typing import Any, AsyncGenerator, Dict, List
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator

from .config import (
    AI_APP_VERSION,
    AI_INTERNAL_SECRET,
    AI_MAX_BODY_BYTES,
    AI_MAX_HISTORY_TURNS,
    AI_MAX_MESSAGE_CHARS,
    AI_RATE_LIMIT_PER_MIN,
    AI_SERVICE_HOST,
    AI_SERVICE_PORT,
    GEMINI_API_KEY,
    GEMINI_MODEL,
    GEMINI_TUNED_MODEL,
    GROQ_API_KEY,
    IS_CLOUD_RUN,
    OLLAMA_BASE_URL,
    OPENROUTER_API_KEY,
    REQUIRE_INTERNAL_SECRET,
)
from .guardrails import StreamRedactionBuffer, redact_sensitive_output
from .observability import BoundedRateLimiter, log_event, metrics
from .prompts import build_opening_greeting, load_sft_stats, retrieve_few_shot_examples
from .tools_schema import TOOL_DEFINITIONS
from .llm_router import (
    plan_chat_turn,
    finalize_tool_reply,
    stream_upstream_finalize_tokens,
    analyze_dashboard_with_llm,
    close_http_client,
)

# 全局限流器（有界内存，每分钟每 IP 默认 120 次）
_RATE_LIMITER = BoundedRateLimiter(max_per_minute=AI_RATE_LIMIT_PER_MIN)


# 1. FastAPI 生命周期管理：启动安全自检 + 关闭时优雅释放 httpx 全局连接池
@asynccontextmanager
async def lifespan(_app: FastAPI):
    if IS_CLOUD_RUN and not AI_INTERNAL_SECRET:
        log_event(
            "security_warning",
            level="WARNING",
            detail="Running on Cloud Run without AI_INTERNAL_SECRET. Configure AI_INTERNAL_SECRET on both backend and AI service for zero-trust protection.",
        )
    log_event(
        "service_started",
        version=AI_APP_VERSION,
        internal_auth_enabled=bool(AI_INTERNAL_SECRET),
        strict_auth_mode=REQUIRE_INTERNAL_SECRET,
        rate_limit_per_min=AI_RATE_LIMIT_PER_MIN,
        tuned_model_enabled=bool(GEMINI_TUNED_MODEL),
    )
    yield
    await close_http_client()


app = FastAPI(
    title="Tracker System AI Fine-Tuning Service",
    version=AI_APP_VERSION,
    description="Guarded, Multilingual, Persona-Tuned, RBAC-Verified Function Calling, BM25 Few-Shot RAG & SSE Streaming Microservice.",
    lifespan=lifespan,
)


# 2. 全局安全、限流、请求体大小与可观测性中间件
@app.middleware("http")
async def security_and_observability_middleware(request: Request, call_next):
    req_id = request.headers.get("X-Request-ID", "").strip() or uuid.uuid4().hex[:12]
    start = time.perf_counter()
    path = request.url.path

    # 2a. 请求体大小上限保护（防止超大载荷导致内存飙升或解析卡死）
    content_length = request.headers.get("content-length")
    if content_length and content_length.isdigit() and int(content_length) > AI_MAX_BODY_BYTES:
        metrics.payload_rejected_requests += 1
        log_event("payload_too_large", level="WARNING", request_id=req_id, path=path, bytes=int(content_length))
        return JSONResponse(
            status_code=413,
            content={"error": f"Request payload exceeds maximum allowed size ({AI_MAX_BODY_BYTES} bytes)."},
            headers={"X-Request-ID": req_id},
        )

    # 2b. 内部服务密钥校验（使用 hmac.compare_digest 防止时序攻击；支持生产严格模式）
    if path != "/health":
        if REQUIRE_INTERNAL_SECRET and not AI_INTERNAL_SECRET:
            metrics.auth_rejected_requests += 1
            return JSONResponse(
                status_code=503,
                content={"error": "AI service misconfigured: AI_INTERNAL_SECRET is required in strict mode."},
                headers={"X-Request-ID": req_id},
            )
        if AI_INTERNAL_SECRET:
            provided = request.headers.get("X-Internal-AI-Key", "").strip()
            if not provided or not hmac.compare_digest(provided, AI_INTERNAL_SECRET):
                metrics.auth_rejected_requests += 1
                log_event("unauthorized_call", level="WARNING", request_id=req_id, path=path)
                return JSONResponse(
                    status_code=401,
                    content={"error": "Unauthorized internal AI call."},
                    headers={"X-Request-ID": req_id},
                )

    # 2c. 按客户端 IP 进行每分钟滑动窗口限流（豁免 /health 与单元测试客户端）
    client_ip = (
        (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
        or (request.client.host if request.client else "unknown")
    )
    if path != "/health" and client_ip not in ("testclient",):
        if not _RATE_LIMITER.allow(client_ip):
            metrics.rate_limited_requests += 1
            log_event("rate_limited", level="WARNING", request_id=req_id, path=path)
            return JSONResponse(
                status_code=429,
                content={"error": "Too many AI requests. Please slow down and try again shortly."},
                headers={"X-Request-ID": req_id, "Retry-After": "15"},
            )

    response = await call_next(request)
    elapsed_ms = (time.perf_counter() - start) * 1000.0
    if path != "/health":
        metrics.record_request(elapsed_ms)
        log_event(
            "http_request",
            request_id=req_id,
            method=request.method,
            path=path,
            status=response.status_code,
            latency_ms=round(elapsed_ms, 2),
        )

    # 2d. 统一附加安全响应头
    response.headers["X-Request-ID"] = req_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    return response


# 3. 严格输入校验的请求体数据模型（防超长输入与历史上下文无限膨胀）
def _clamp_history(history: List[Dict[str, str]]) -> List[Dict[str, str]]:
    trimmed = []
    for item in (history or [])[-AI_MAX_HISTORY_TURNS:]:
        if not isinstance(item, dict):
            continue
        role = str(item.get("role", "user"))[:20]
        content = str(item.get("content", ""))[:AI_MAX_MESSAGE_CHARS]
        trimmed.append({"role": role, "content": content})
    return trimmed


class GreetingRequest(BaseModel):
    user_name: str = Field(default="friend", max_length=120)
    language: str = Field(default="en", max_length=16)


class PlanRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=AI_MAX_MESSAGE_CHARS)
    history: List[Dict[str, str]] = Field(default_factory=list)
    user_context: Dict[str, Any] = Field(default_factory=dict)
    allowed_pages: Dict[str, bool] = Field(default_factory=dict)

    @field_validator("history")
    @classmethod
    def validate_history(cls, v: List[Dict[str, str]]) -> List[Dict[str, str]]:
        return _clamp_history(v)


class FinalizeRequest(BaseModel):
    message: str = Field(default="", max_length=AI_MAX_MESSAGE_CHARS)
    tool_results: List[Dict[str, Any]] = Field(default_factory=list, max_length=30)
    user_context: Dict[str, Any] = Field(default_factory=dict)


class StreamTextRequest(BaseModel):
    message: str = Field(default="", max_length=AI_MAX_MESSAGE_CHARS)
    reply_override: str = Field(default="", max_length=AI_MAX_MESSAGE_CHARS * 2)
    tool_results: List[Dict[str, Any]] = Field(default_factory=list, max_length=30)
    user_context: Dict[str, Any] = Field(default_factory=dict)


class AnalyzeRequest(BaseModel):
    summary: Dict[str, Any] = Field(default_factory=dict)
    user_context: Dict[str, Any] = Field(default_factory=dict)


# 4. 健康检查与免费 AI 提供商状态接口
@app.get("/health")
def health() -> Dict[str, Any]:
    active_provider = (
        "google_gemini_tuned" if (GEMINI_API_KEY and GEMINI_TUNED_MODEL)
        else "google_gemini" if GEMINI_API_KEY
        else "groq" if GROQ_API_KEY
        else "openrouter" if OPENROUTER_API_KEY
        else "ollama_local" if OLLAMA_BASE_URL
        else "local_finetuned_engine"
    )
    return {
        "status": "ok",
        "service": "tracker-ai-fine-tuning",
        "version": AI_APP_VERSION,
        "sseStreaming": True,
        "trilingual": ["en", "zh", "ms"],
        "multilingual": True,
        "fewShotRagEnabled": True,
        "retrievalEngine": "bm25_multilingual",
        "internalAuthEnabled": bool(AI_INTERNAL_SECRET),
        "strictAuthMode": REQUIRE_INTERNAL_SECRET,
        "rateLimitPerMin": AI_RATE_LIMIT_PER_MIN,
        "activeProvider": active_provider,
        "geminiModel": (GEMINI_TUNED_MODEL or GEMINI_MODEL) if GEMINI_API_KEY else "",
        "freeProviders": {
            "gemini_tuned_model": bool(GEMINI_API_KEY and GEMINI_TUNED_MODEL),
            "gemini_2_5_flash": bool(GEMINI_API_KEY),
            "groq_llama_3_3_70b": bool(GROQ_API_KEY),
            "openrouter_free": bool(OPENROUTER_API_KEY),
            "ollama_local": bool(OLLAMA_BASE_URL),
            "local_finetuned_engine": True,
        },
        "allowedToolsCount": len(TOOL_DEFINITIONS),
        "dataset": load_sft_stats(),
    }


# 5. 运行可观测性指标接口（受内部密钥保护）
@app.get("/api/ai/metrics")
def get_metrics() -> Dict[str, Any]:
    return {
        "version": AI_APP_VERSION,
        "metrics": metrics.snapshot(),
    }


# 6. 每次打开 Chatbot 时的个性化温暖问候语接口
@app.post("/api/ai/greeting")
def get_greeting(req: GreetingRequest) -> Dict[str, Any]:
    return {
        "assistantName": "小追 (Aria)",
        "greeting": build_opening_greeting(req.user_name, req.language),
    }


# 7. 阶段一接口：护栏拦截 + 角色权限校验 + Function Calling 意图规划
@app.post("/api/ai/plan")
async def plan_turn(req: PlanRequest) -> Dict[str, Any]:
    return await plan_chat_turn(
        message=req.message,
        history=req.history,
        user_context=req.user_context,
        allowed_pages=req.allowed_pages,
    )


# 8. 阶段二接口：基于 PostgreSQL 真实工具结果生成温暖准确的最终回复
@app.post("/api/ai/finalize")
async def finalize_turn(req: FinalizeRequest) -> Dict[str, Any]:
    return await finalize_tool_reply(
        user_message=req.message,
        tool_results=req.tool_results,
        user_context=req.user_context,
    )


# 9. 阶段二流式接口：优先上游大模型真流式 Token + 滑动窗口跨分片脱敏，无外部模型时自动降级平滑分段 SSE
def _chunk_text_for_sse(text: str) -> List[str]:
    if not text:
        return []
    tokens = re.findall(r"\S+\s*|\n+", text)
    chunks: List[str] = []
    buf = ""
    for tok in tokens:
        buf += tok
        if len(buf) >= 10 or "\n" in tok:
            chunks.append(buf)
            buf = ""
    if buf:
        chunks.append(buf)
    return chunks


@app.post("/api/ai/stream-finalize")
async def stream_finalize_turn(req: StreamTextRequest) -> StreamingResponse:
    async def event_generator() -> AsyncGenerator[str, None]:
        # 若没有 reply_override 且配置了上游大模型/Ollama，则直连上游真流式输出，并使用滑动窗口防跨 Chunk 泄露
        if not req.reply_override and req.tool_results:
            upstream = await stream_upstream_finalize_tokens(
                user_message=req.message,
                tool_results=req.tool_results,
                user_context=req.user_context,
            )
            if upstream is not None:
                provider_name, token_gen = upstream
                redactor = StreamRedactionBuffer(holdback=48)
                accumulated = ""
                try:
                    async for delta in token_gen:
                        if not delta:
                            continue
                        safe_part = redactor.push(delta)
                        if safe_part:
                            accumulated += safe_part
                            payload = json.dumps({"delta": safe_part}, ensure_ascii=False)
                            yield f"event: token\ndata: {payload}\n\n"
                    tail = redactor.flush()
                    if tail:
                        accumulated += tail
                        payload = json.dumps({"delta": tail}, ensure_ascii=False)
                        yield f"event: token\ndata: {payload}\n\n"
                except Exception as exc:
                    metrics.record_provider_error(provider_name, f"stream_error: {exc}")
                    accumulated = ""
                if accumulated.strip():
                    safe_full = redact_sensitive_output(accumulated)
                    done_payload = json.dumps({"reply": safe_full, "provider": provider_name}, ensure_ascii=False)
                    yield f"event: done\ndata: {done_payload}\n\n"
                    return

        if req.reply_override:
            full_text = redact_sensitive_output(req.reply_override)
            provider = "local_finetuned_engine"
        else:
            res = await finalize_tool_reply(
                user_message=req.message,
                tool_results=req.tool_results,
                user_context=req.user_context,
            )
            full_text = redact_sensitive_output(res.get("reply", ""))
            provider = res.get("provider", "local_finetuned_engine")

        for chunk in _chunk_text_for_sse(full_text):
            payload = json.dumps({"delta": chunk}, ensure_ascii=False)
            yield f"event: token\ndata: {payload}\n\n"
            await asyncio.sleep(0.015)

        done_payload = json.dumps({"reply": full_text, "provider": provider}, ensure_ascii=False)
        yield f"event: done\ndata: {done_payload}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# 10. 仪表盘温暖全面财务分析接口（优先调用 Gemini 真实多语种分析，无 Key 自动回退本地分析）
@app.post("/api/ai/analyze")
async def analyze_dashboard(req: AnalyzeRequest) -> Dict[str, Any]:
    return await analyze_dashboard_with_llm(req.summary, req.user_context)


# 11. 查看微调数据集、动态 Few-Shot 检索预览与白名单工具统计
@app.get("/api/ai/dataset/stats")
def dataset_stats(sample_query: str = "") -> Dict[str, Any]:
    res: Dict[str, Any] = {
        "dataset": load_sft_stats(),
        "allowedTools": [
            {"name": t["name"], "requiredPage": t["required_page"]} for t in TOOL_DEFINITIONS
        ],
    }
    if sample_query.strip():
        res["fewShotPreview"] = [
            {"category": ex.get("category"), "messages": ex.get("messages")}
            for ex in retrieve_few_shot_examples(sample_query[:300], top_k=3)
        ]
    return res


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host=AI_SERVICE_HOST, port=AI_SERVICE_PORT, reload=False)
