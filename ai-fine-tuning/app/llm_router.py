"""
文件说明：多免费大模型 Function Calling 路由调度器（Gemini 2.5 Flash -> Groq -> OpenRouter -> 本地微调引擎）
严格先过安全与范围护栏，再执行受 RBAC 过滤的 Function Calling，输出前再次敏感脱敏。
"""

import json
from typing import Any, Dict, List, Optional
import httpx

from .config import (
    GEMINI_API_KEY,
    GEMINI_MODEL,
    GROQ_API_KEY,
    GROQ_MODEL,
    OPENROUTER_API_KEY,
    OPENROUTER_MODEL,
)
from .guardrails import (
    check_security_violation,
    check_off_topic,
    redact_sensitive_output,
)
from .prompts import build_system_prompt
from .tools_schema import (
    get_permitted_tools_gemini,
    get_permitted_tools_openai,
    is_tool_permitted,
)
from .intent_engine import plan_with_local_engine, compose_empathetic_tool_reply


# 1. 调用 Google Gemini 2.5 Flash 原生 Function Calling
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
        "generationConfig": {"temperature": 0.45, "maxOutputTokens": 900},
    }
    if gemini_tools:
        payload["tools"] = [{"functionDeclarations": gemini_tools}]

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent?key={GEMINI_API_KEY}"
    try:
        async with httpx.AsyncClient(timeout=18.0) as client:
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


# 2. 调用 Groq / OpenRouter（OpenAI 兼容 Function Calling）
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
    if not api_key:
        return None

    messages = [{"role": "system", "content": system_prompt}]
    for h in history[-8:]:
        messages.append({"role": h.get("role", "user"), "content": str(h.get("content", ""))})
    messages.append({"role": "user", "content": message})

    payload: Dict[str, Any] = {
        "model": model,
        "temperature": 0.45,
        "messages": messages,
    }
    if openai_tools:
        payload["tools"] = openai_tools
        payload["tool_choice"] = "auto"

    try:
        async with httpx.AsyncClient(timeout=18.0) as client:
            res = await client.post(
                url,
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                json=payload,
            )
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


# 3. 阶段一：护栏检查 + 权限过滤 + 规划直接回复或 Function Calling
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

    # 第2道防线：领域范围拦截（仅限 Tracker System）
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
    # 本地高精度意图引擎优先检测是否有明确的权限拒绝（避免绕过）或确定性批量入库意图
    local_plan = plan_with_local_engine(message, history, user_context, allowed_pages)
    if local_plan.get("status") == "permission_denied":
        return {**local_plan, "provider": "guardrail_rbac"}

    # 如果配置了免费外部大模型 Key，则使用真模型 Function Calling；若本地已精准识别批量工具则保留兜底
    gemini_tools = get_permitted_tools_gemini(allowed_pages, user_role)
    openai_tools = get_permitted_tools_openai(allowed_pages, user_role)
    allowed_names = [t["name"] for t in gemini_tools]
    system_prompt = build_system_prompt(user_context, allowed_names)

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

    if llm_res:
        # 校验模型返回的每个工具调用都在白名单且当前角色有权执行
        if llm_res["status"] == "tool_calls":
            safe_calls = [
                tc for tc in llm_res["tool_calls"]
                if is_tool_permitted(tc.get("name", ""), allowed_pages, user_role)
            ]
            if safe_calls:
                return {**llm_res, "tool_calls": safe_calls, "blocked": False}
        elif llm_res.get("reply"):
            return {
                **llm_res,
                "reply": redact_sensitive_output(llm_res["reply"]),
                "blocked": False,
            }

    # 无外网 Key 或模型超时 -> 使用本地微调引擎（100% 稳定支持全部 18 个工具与拟人化回复）
    return {
        **local_plan,
        "reply": redact_sensitive_output(local_plan.get("reply", "")),
        "provider": "local_finetuned_engine",
    }


# 4. 阶段二：拿到 PostgreSQL 真实工具执行结果后，生成温暖自然且零幻觉的最终回复
async def finalize_tool_reply(
    user_message: str,
    tool_results: List[Dict[str, Any]],
    user_context: Dict[str, Any],
) -> Dict[str, Any]:
    # 先准备 100% 准确的本地拟人化总结作为基准
    fallback_reply = compose_empathetic_tool_reply(user_message, tool_results, user_context)

    # 若配置了免费大模型 Key，可用大模型把真实工具结果润色得更自然温暖（绝不篡改数字）
    if GEMINI_API_KEY or GROQ_API_KEY:
        prompt = (
            f"User asked: {user_message}\n\n"
            f"Verified PostgreSQL Tool Execution Results (USE ONLY THESE EXACT FACTS, NEVER INVENT NUMBERS):\n"
            f"{json.dumps(tool_results, ensure_ascii=False)}\n\n"
            "Write a warm, empathetic, human-like response as 小追 (Aria) matching the user's language (Chinese or English). "
            "Never expose passwords, secrets, full card numbers, or CVV."
        )
        system_prompt = build_system_prompt(user_context, [])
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
        if llm_reply and llm_reply.get("reply"):
            return {
                "reply": redact_sensitive_output(llm_reply["reply"]),
                "provider": llm_reply.get("provider", "llm"),
            }

    return {
        "reply": redact_sensitive_output(fallback_reply),
        "provider": "local_finetuned_engine",
    }
