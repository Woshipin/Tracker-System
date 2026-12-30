"""
文件说明：多免费大模型 Function Calling 路由调度器（Gemini 2.5 Flash -> Groq -> OpenRouter -> 本地 Ollama -> 本地微调引擎）
已升级复用全局 httpx.AsyncClient 连接池、动态 Few-Shot 检索注入与真上游 SSE Token 流式推送。
"""

import json
from typing import Any, AsyncGenerator, Dict, List, Optional, Tuple
import httpx

from .config import (
    GEMINI_API_KEY,
    GEMINI_MODEL,
    GROQ_API_KEY,
    GROQ_MODEL,
    OPENROUTER_API_KEY,
    OPENROUTER_MODEL,
    OLLAMA_BASE_URL,
    OLLAMA_MODEL,
)
from .guardrails import (
    check_security_violation,
    check_off_topic,
    detect_language,
    redact_sensitive_output,
)
from .prompts import build_system_prompt
from .tools_schema import (
    get_permitted_tools_gemini,
    get_permitted_tools_openai,
    is_tool_permitted,
)
from .intent_engine import plan_with_local_engine, compose_empathetic_tool_reply, extract_date_from_text

# 1. 全局复用 httpx.AsyncClient 连接池（避免每次 AI 请求重复建立 TCP/TLS 握手）
_HTTP_CLIENT: Optional[httpx.AsyncClient] = None


def get_http_client() -> httpx.AsyncClient:
    global _HTTP_CLIENT
    if _HTTP_CLIENT is None or _HTTP_CLIENT.is_closed:
        _HTTP_CLIENT = httpx.AsyncClient(
            timeout=httpx.Timeout(22.0, connect=6.0),
            limits=httpx.Limits(max_connections=100, max_keepalive_connections=20),
        )
    return _HTTP_CLIENT


async def close_http_client() -> None:
    global _HTTP_CLIENT
    if _HTTP_CLIENT is not None and not _HTTP_CLIENT.is_closed:
        await _HTTP_CLIENT.aclose()
    _HTTP_CLIENT = None


# 2. 调用 Google Gemini 2.5 Flash 原生 Function Calling
async def _call_gemini_plan(
    system_prompt: str,
    history: List[Dict[str, str]],
    message: str,
    gemini_tools: List[Dict[str, Any]],
) -> Optional[Dict[str, Any]]:
    if not GEMINI_API_KEY:
        return None

    contents = []
    for h in history[-8:]:
        role = "model" if h.get("role") == "assistant" else "user"
        contents.append({"role": role, "parts": [{"text": str(h.get("content", ""))}]})
    contents.append({"role": "user", "parts": [{"text": message}]})

    payload: Dict[str, Any] = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": contents,
        "generationConfig": {"temperature": 0.4, "maxOutputTokens": 900},
    }
    if gemini_tools:
        payload["tools"] = [{"functionDeclarations": gemini_tools}]

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent?key={GEMINI_API_KEY}"
    try:
        client = get_http_client()
        res = await client.post(url, json=payload)
        if res.status_code != 200:
            return None
        data = res.json()
        parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
        tool_calls = []
        text_chunks = []
        for p in parts:
            if "functionCall" in p:
                fc = p["functionCall"]
                tool_calls.append({"name": fc.get("name", ""), "arguments": fc.get("args") or {}})
            elif "text" in p:
                text_chunks.append(p["text"])
        if tool_calls:
            return {"status": "tool_calls", "tool_calls": tool_calls, "reply": "", "provider": "gemini"}
        if text_chunks:
            return {"status": "reply", "tool_calls": [], "reply": "\n".join(text_chunks).strip(), "provider": "gemini"}
    except Exception:
        return None
    return None


# 3. 调用 Groq / OpenRouter / 本地 Ollama（OpenAI 兼容 Function Calling）
async def _call_openai_compat_plan(
    url: str,
    api_key: str,
    model: str,
    system_prompt: str,
    history: List[Dict[str, str]],
    message: str,
    openai_tools: List[Dict[str, Any]],
    provider: str,
) -> Optional[Dict[str, Any]]:
    messages = [{"role": "system", "content": system_prompt}]
    for h in history[-8:]:
        messages.append({"role": h.get("role", "user"), "content": str(h.get("content", ""))})
    messages.append({"role": "user", "content": message})

    payload: Dict[str, Any] = {
        "model": model,
        "temperature": 0.4,
        "messages": messages,
    }
    if openai_tools:
        payload["tools"] = openai_tools
        payload["tool_choice"] = "auto"

    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    try:
        client = get_http_client()
        res = await client.post(url, headers=headers, json=payload)
        if res.status_code != 200:
            return None
        msg_obj = res.json().get("choices", [{}])[0].get("message", {})
        raw_calls = msg_obj.get("tool_calls") or []
        if raw_calls:
            parsed = []
            for tc in raw_calls:
                fn = tc.get("function") or {}
                raw_args = fn.get("arguments") or "{}"
                try:
                    args_dict = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
                except Exception:
                    args_dict = {}
                parsed.append({"name": fn.get("name", ""), "arguments": args_dict})
            return {"status": "tool_calls", "tool_calls": parsed, "reply": "", "provider": provider}
        content = (msg_obj.get("content") or "").strip()
        if content:
            return {"status": "reply", "tool_calls": [], "reply": content, "provider": provider}
    except Exception:
        return None
    return None


# 4. 阶段一：护栏检查 + 权限过滤 + 规划直接回复或 Function Calling
async def plan_chat_turn(
    message: str,
    history: List[Dict[str, str]],
    user_context: Dict[str, Any],
    allowed_pages: Dict[str, bool],
) -> Dict[str, Any]:
    # 第1道防线：敏感数据与安全越权拦截
    sec_block = check_security_violation(message)
    if sec_block:
        return {
            "status": "blocked_security",
            "reply": sec_block,
            "tool_calls": [],
            "blocked": True,
            "provider": "guardrail_security",
        }

    # 第2道防线：领域范围拦截（支持中/英/马来文）
    off_block = check_off_topic(message, history)
    if off_block:
        return {
            "status": "blocked_off_topic",
            "reply": off_block,
            "tool_calls": [],
            "blocked": True,
            "provider": "guardrail_scope",
        }

    user_role = user_context.get("role", "")
    local_plan = plan_with_local_engine(message, history, user_context, allowed_pages)
    if local_plan.get("status") == "permission_denied":
        return {**local_plan, "provider": "guardrail_rbac"}

    # 如果配置了免费外部大模型或本地 Ollama，则注入动态 Few-Shot + 个人记忆调用真模型
    if GEMINI_API_KEY or GROQ_API_KEY or OPENROUTER_API_KEY or OLLAMA_BASE_URL:
        gemini_tools = get_permitted_tools_gemini(allowed_pages, user_role)
        openai_tools = get_permitted_tools_openai(allowed_pages, user_role)
        allowed_names = [t["name"] for t in gemini_tools]
        system_prompt = build_system_prompt(user_context, allowed_names, user_message=message) + "\n\n" + _language_directive(message)

        llm_res = None
        if GEMINI_API_KEY:
            llm_res = await _call_gemini_plan(system_prompt, history, message, gemini_tools)
        if not llm_res and GROQ_API_KEY:
            llm_res = await _call_openai_compat_plan(
                "https://api.groq.com/openai/v1/chat/completions",
                GROQ_API_KEY,
                GROQ_MODEL,
                system_prompt,
                history,
                message,
                openai_tools,
                "groq",
            )
        if not llm_res and OPENROUTER_API_KEY:
            llm_res = await _call_openai_compat_plan(
                "https://openrouter.ai/api/v1/chat/completions",
                OPENROUTER_API_KEY,
                OPENROUTER_MODEL,
                system_prompt,
                history,
                message,
                openai_tools,
                "openrouter",
            )
        if not llm_res and OLLAMA_BASE_URL:
            llm_res = await _call_openai_compat_plan(
                f"{OLLAMA_BASE_URL}/v1/chat/completions",
                "",
                OLLAMA_MODEL,
                system_prompt,
                history,
                message,
                openai_tools,
                "ollama_local",
            )

        if llm_res:
            if llm_res["status"] == "tool_calls":
                # Deterministic safety enrichment: ensure relative dates & [CONFIRM_DELETE] UUIDs are never dropped by LLM
                local_calls = local_plan.get("tool_calls") or []
                if local_calls and local_calls[0].get("name", "").endswith("_delete") and local_calls[0].get("arguments", {}).get("confirmed") and local_calls[0].get("arguments", {}).get("id"):
                    return {**local_plan, "reply": redact_sensitive_output(local_plan.get("reply", "")), "provider": llm_res.get("provider", "gemini")}
                inferred_date = extract_date_from_text(message)
                safe_calls = []
                for tc in llm_res["tool_calls"]:
                    if not is_tool_permitted(tc.get("name", ""), allowed_pages, user_role):
                        continue
                    args = dict(tc.get("arguments") or {})
                    if tc.get("name") == "expense_add" and isinstance(args.get("expenses"), list):
                        args["expenses"] = [
                            {**exp, "date": exp.get("date") or inferred_date} if isinstance(exp, dict) else exp
                            for exp in args["expenses"]
                        ]
                    safe_calls.append({**tc, "arguments": args})
                if safe_calls:
                    return {**llm_res, "tool_calls": safe_calls, "blocked": False}
            elif llm_res.get("reply"):
                return {
                    **llm_res,
                    "reply": redact_sensitive_output(llm_res["reply"]),
                    "blocked": False,
                }

    # 无外网 Key / Ollama 未运行 -> 使用本地微调引擎（100% 稳定支持全部 24 个工具与三语拟人化回复）
    return {
        **local_plan,
        "reply": redact_sensitive_output(local_plan.get("reply", "")),
        "provider": "local_finetuned_engine",
    }


def _language_directive(user_message: str) -> str:
    lang = detect_language(user_message)
    if lang == "zh":
        return "CRITICAL LANGUAGE RULE: The user wrote in Chinese. You MUST reply ONLY in warm, natural Simplified Chinese (简体中文), regardless of any earlier English messages."
    if lang == "ms":
        return "CRITICAL LANGUAGE RULE: The user wrote in Bahasa Melayu. You MUST reply ONLY in natural Bahasa Melayu, regardless of any earlier messages."
    return "CRITICAL LANGUAGE RULE: The user wrote in English. You MUST reply ONLY in warm, natural English."


def _build_finalize_prompt(user_message: str, tool_results: List[Dict[str, Any]]) -> str:
    lang_rule = _language_directive(user_message)
    return (
        f"User asked: {user_message}\n\n"
        f"{lang_rule}\n\n"
        f"Verified PostgreSQL Tool Execution Results (USE ONLY THESE EXACT FACTS, NEVER INVENT NUMBERS):\n"
        f"{json.dumps(tool_results, ensure_ascii=False)}\n\n"
        "Write a warm, empathetic, human-like response as 小追 (Aria) strictly following the CRITICAL LANGUAGE RULE above. "
        "If any tool returned requiresConfirmation=true, clearly show the matched item and keep the exact [CONFIRM_DELETE:...] token so the user can confirm. "
        "Never expose passwords, secrets, full card numbers, or CVV."
    )


# 5. 阶段二（非流式）：拿到 PostgreSQL 真实工具执行结果后，生成温暖自然且零幻觉的最终回复
async def finalize_tool_reply(
    user_message: str,
    tool_results: List[Dict[str, Any]],
    user_context: Dict[str, Any],
) -> Dict[str, Any]:
    fallback_reply = compose_empathetic_tool_reply(user_message, tool_results, user_context)

    # 删除二次确认必须保留精确标记，直接走零偏差本地模板更可靠
    if any((r.get("result") or {}).get("requiresConfirmation") for r in tool_results):
        return {"reply": redact_sensitive_output(fallback_reply), "provider": "local_finetuned_engine"}

    if GEMINI_API_KEY or GROQ_API_KEY or OLLAMA_BASE_URL:
        prompt = _build_finalize_prompt(user_message, tool_results)
        system_prompt = build_system_prompt(user_context, [], user_message=user_message)
        llm_reply = None
        if GEMINI_API_KEY:
            llm_reply = await _call_gemini_plan(system_prompt, [], prompt, [])
        elif GROQ_API_KEY:
            llm_reply = await _call_openai_compat_plan(
                "https://api.groq.com/openai/v1/chat/completions",
                GROQ_API_KEY,
                GROQ_MODEL,
                system_prompt,
                [],
                prompt,
                [],
                "groq",
            )
        elif OLLAMA_BASE_URL:
            llm_reply = await _call_openai_compat_plan(
                f"{OLLAMA_BASE_URL}/v1/chat/completions",
                "",
                OLLAMA_MODEL,
                system_prompt,
                [],
                prompt,
                [],
                "ollama_local",
            )
        if llm_reply and llm_reply.get("reply"):
            return {
                "reply": redact_sensitive_output(llm_reply["reply"]),
                "provider": llm_reply.get("provider", "llm"),
            }

    return {
        "reply": redact_sensitive_output(fallback_reply),
        "provider": "local_finetuned_engine",
    }


# 6. 阶段二（真上游流式 Token 推送）：接入 Gemini / Groq / Ollama 时逐 Token 透传，降低首字延迟
async def stream_upstream_finalize_tokens(
    user_message: str,
    tool_results: List[Dict[str, Any]],
    user_context: Dict[str, Any],
) -> Optional[Tuple[str, AsyncGenerator[str, None]]]:
    if any((r.get("result") or {}).get("requiresConfirmation") for r in tool_results):
        return None
    if not (GEMINI_API_KEY or GROQ_API_KEY or OLLAMA_BASE_URL):
        return None

    prompt = _build_finalize_prompt(user_message, tool_results)
    system_prompt = build_system_prompt(user_context, [], user_message=user_message)

    # 优先 Gemini 原生 SSE 流式输出
    if GEMINI_API_KEY:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:streamGenerateContent?alt=sse&key={GEMINI_API_KEY}"
        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0.4, "maxOutputTokens": 900},
        }

        async def _gemini_gen() -> AsyncGenerator[str, None]:
            client = get_http_client()
            async with client.stream("POST", url, json=payload) as resp:
                if resp.status_code != 200:
                    return
                async for line in resp.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if not raw or raw == "[DONE]":
                        continue
                    try:
                        chunk_obj = json.loads(raw)
                        parts = chunk_obj.get("candidates", [{}])[0].get("content", {}).get("parts", [])
                        for p in parts:
                            if p.get("text"):
                                yield redact_sensitive_output(p["text"])
                    except Exception:
                        continue

        return ("gemini_stream", _gemini_gen())

    # 其次 Groq 或本地 Ollama OpenAI 兼容真流式
    stream_url = "https://api.groq.com/openai/v1/chat/completions" if GROQ_API_KEY else f"{OLLAMA_BASE_URL}/v1/chat/completions"
    stream_key = GROQ_API_KEY if GROQ_API_KEY else ""
    stream_model = GROQ_MODEL if GROQ_API_KEY else OLLAMA_MODEL
    provider_label = "groq_stream" if GROQ_API_KEY else "ollama_stream"

    async def _openai_gen() -> AsyncGenerator[str, None]:
        client = get_http_client()
        headers = {"Content-Type": "application/json"}
        if stream_key:
            headers["Authorization"] = f"Bearer {stream_key}"
        body = {
            "model": stream_model,
            "temperature": 0.4,
            "stream": True,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": prompt},
            ],
        }
        async with client.stream("POST", stream_url, headers=headers, json=body) as resp:
            if resp.status_code != 200:
                return
            async for line in resp.aiter_lines():
                if not line.startswith("data:"):
                    continue
                raw = line[5:].strip()
                if not raw or raw == "[DONE]":
                    continue
                try:
                    chunk_obj = json.loads(raw)
                    delta = chunk_obj.get("choices", [{}])[0].get("delta", {}).get("content", "")
                    if delta:
                        yield redact_sensitive_output(delta)
                except Exception:
                    continue

    return (provider_label, _openai_gen())
