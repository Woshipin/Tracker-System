"""
文件说明：Python AI 微调与 Function Calling FastAPI 微服务入口（端口 8001，已升级支持真实 SSE 流式输出）
供 Node.js Backend 调用：提供每次打开问候语、安全护栏+工具规划、真实数据拟人化总结、SSE 实时流式输出与微调统计接口。
"""

import asyncio
import json
import re
from typing import Any, AsyncGenerator, Dict, List
from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .config import AI_SERVICE_HOST, AI_SERVICE_PORT, GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY
from .prompts import build_opening_greeting, load_sft_stats
from .tools_schema import TOOL_DEFINITIONS
from .llm_router import plan_chat_turn, finalize_tool_reply

app = FastAPI(
    title="Tracker System AI Fine-Tuning Service",
    version="2.0.0",
    description="Guarded, Persona-Tuned, RBAC-Verified Function Calling & SSE Streaming Microservice.",
)


# 1. 请求体数据模型
class GreetingRequest(BaseModel):
    user_name: str = "friend"
    language: str = "en"


class PlanRequest(BaseModel):
    message: str
    history: List[Dict[str, str]] = Field(default_factory=list)
    user_context: Dict[str, Any] = Field(default_factory=dict)
    allowed_pages: Dict[str, bool] = Field(default_factory=dict)


class FinalizeRequest(BaseModel):
    message: str
    tool_results: List[Dict[str, Any]] = Field(default_factory=list)
    user_context: Dict[str, Any] = Field(default_factory=dict)


class StreamTextRequest(BaseModel):
    message: str = ""
    reply_override: str = ""
    tool_results: List[Dict[str, Any]] = Field(default_factory=list)
    user_context: Dict[str, Any] = Field(default_factory=dict)


class AnalyzeRequest(BaseModel):
    summary: Dict[str, Any] = Field(default_factory=dict)
    user_context: Dict[str, Any] = Field(default_factory=dict)


# 2. 健康检查与免费 AI 提供商状态接口
@app.get("/health")
def health() -> Dict[str, Any]:
    active_provider = (
        "google_gemini" if GEMINI_API_KEY
        else "groq" if GROQ_API_KEY
        else "openrouter" if OPENROUTER_API_KEY
        else "local_finetuned_engine"
    )
    return {
        "status": "ok",
        "service": "tracker-ai-fine-tuning",
        "version": "2.0.0",
        "sseStreaming": True,
        "activeProvider": active_provider,
        "freeProviders": {
            "gemini_2_5_flash": bool(GEMINI_API_KEY),
            "groq_llama_3_3_70b": bool(GROQ_API_KEY),
            "openrouter_free": bool(OPENROUTER_API_KEY),
            "local_finetuned_engine": True,
        },
        "allowedToolsCount": len(TOOL_DEFINITIONS),
        "dataset": load_sft_stats(),
    }


# 3. 每次打开 Chatbot 时的个性化温暖问候语接口
@app.post("/api/ai/greeting")
def get_greeting(req: GreetingRequest) -> Dict[str, Any]:
    return {
        "assistantName": "小追 (Aria)",
        "greeting": build_opening_greeting(req.user_name, req.language),
    }


# 4. 阶段一接口：护栏拦截 + 角色权限校验 + Function Calling 意图规划
@app.post("/api/ai/plan")
async def plan_turn(req: PlanRequest) -> Dict[str, Any]:
    return await plan_chat_turn(
        message=req.message,
        history=req.history,
        user_context=req.user_context,
        allowed_pages=req.allowed_pages,
    )


# 5. 阶段二接口：基于 PostgreSQL 真实工具结果生成温暖准确的最终回复
@app.post("/api/ai/finalize")
async def finalize_turn(req: FinalizeRequest) -> Dict[str, Any]:
    return await finalize_tool_reply(
        user_message=req.message,
        tool_results=req.tool_results,
        user_context=req.user_context,
    )


# 6. 阶段二流式接口：Server-Sent Events (SSE) 逐段流式推送回复（供 Node 后端与前端实时打字机展示）
def _chunk_text_for_sse(text: str) -> List[str]:
    if not text:
        return []
    # 保留换行与中文/英文词语边界，确保流式渲染平滑且不破坏 Markdown 加粗符号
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
        if req.reply_override:
            full_text = req.reply_override
            provider = "local_finetuned_engine"
        else:
            res = await finalize_tool_reply(
                user_message=req.message,
                tool_results=req.tool_results,
                user_context=req.user_context,
            )
            full_text = res.get("reply", "")
            provider = res.get("provider", "local_finetuned_engine")

        for chunk in _chunk_text_for_sse(full_text):
            payload = json.dumps({"delta": chunk}, ensure_ascii=False)
            yield f"event: token\ndata: {payload}\n\n"
            await asyncio.sleep(0.015)

        done_payload = json.dumps(
            {"reply": full_text, "provider": provider},
            ensure_ascii=False,
        )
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


# 7. 仪表盘温暖全面财务分析接口
@app.post("/api/ai/analyze")
async def analyze_dashboard(req: AnalyzeRequest) -> Dict[str, Any]:
    s = req.summary or {}
    cur = s.get("currency") or req.user_context.get("currency") or "MYR"
    inc = float(s.get("totalIncome", 0))
    exp = float(s.get("totalExpense", 0))
    net = round(inc - exp, 2)
    rate = round((net / inc) * 100, 1) if inc > 0 else 0.0
    score = max(20, min(98, 55 + round(rate * 0.45)))
    unpaid_cnt = int(s.get("pendingSplitsCount", 0))
    unpaid_amt = float(s.get("pendingSplitsAmount", 0))
    top_cats = s.get("topExpenseCategories") or []
    top_cat = str(top_cats[0].get("category", "other")).title() if top_cats else "General"

    headline = "Positive Cash Flow Momentum" if net >= 0 else "Spending Needs Gentle Rebalancing"
    summary_text = (
        f"Hi {req.user_context.get('fullName', 'friend')}! I reviewed your live PostgreSQL ledger: "
        f"your total income is {cur} {inc:,.2f} against {cur} {exp:,.2f} in expenses, leaving a net cash flow of "
        f"{cur} {net:,.2f} ({rate}% savings rate). Keep going—every tracked receipt builds stronger financial clarity!"
    )
    anomalies = [
        f"Top spending category is {top_cat}. Keeping an eye on it gives you the fastest savings boost.",
        (
            f"You have {unpaid_cnt} unpaid friend split(s) totaling {cur} {unpaid_amt:,.2f}—a gentle nudge can bring that cash right back."
            if unpaid_cnt > 0
            else "Every friend split is settled—super clean ledger!"
        ),
    ]
    recommendations = [
        f"Set a comfortable monthly target for {top_cat} in Budgets & Alerts to keep your savings rate strong.",
        "Tag eligible receipts with Malaysia LHDN Tax Relief tags so your annual PDF/Excel export is tax-ready.",
        "Reserve 20% of your positive monthly net cash flow into a dedicated emergency cushion.",
    ]
    return {
        "healthScore": score,
        "headline": headline,
        "summary": summary_text,
        "anomalies": anomalies,
        "recommendations": recommendations,
        "savingsProjection": net,
    }


# 8. 查看微调数据集与白名单工具统计
@app.get("/api/ai/dataset/stats")
def dataset_stats() -> Dict[str, Any]:
    return {
        "dataset": load_sft_stats(),
        "allowedTools": [
            {"name": t["name"], "requiredPage": t["required_page"]} for t in TOOL_DEFINITIONS
        ],
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host=AI_SERVICE_HOST, port=AI_SERVICE_PORT, reload=False)
