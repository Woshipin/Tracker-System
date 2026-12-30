"""
文件说明：AI 人设、三语拟人化提示词、每次打开问候语、系统知识库检索与轻量级动态 Few-Shot 检索器
支持自动感知 tracker_sft_dataset.jsonl 文件更新，审核后的历史脱敏样本写入后立刻生效，无需重启服务。
"""

import json
import re
from datetime import datetime
from typing import Any, Dict, List, Optional
from .config import KNOWLEDGE_PATH, SFT_DATASET_PATH

# 内存缓存（按文件 mtime 自动刷新，兼顾高性能与即时生效）
_SFT_CACHE: Dict[str, Any] = {"mtime": 0.0, "rows": []}
_KB_CACHE: Dict[str, Any] = {"mtime": 0.0, "data": None}


# 1. 加载 Tracker System 真实功能知识库（带 mtime 缓存，确保回答准确不乱编）
def load_system_knowledge() -> Dict:
    if not KNOWLEDGE_PATH.exists():
        return {"system_name": "Tracker System App", "assistant_name": "小追 (Aria)", "modules": []}
    mtime = KNOWLEDGE_PATH.stat().st_mtime
    if _KB_CACHE["data"] is not None and _KB_CACHE["mtime"] == mtime:
        return _KB_CACHE["data"]
    data = json.loads(KNOWLEDGE_PATH.read_text(encoding="utf-8"))
    _KB_CACHE["mtime"] = mtime
    _KB_CACHE["data"] = data
    return data


def load_sft_rows() -> List[Dict[str, Any]]:
    """读取微调样本集（文件更新时自动重新加载）"""
    if not SFT_DATASET_PATH.exists():
        return []
    mtime = SFT_DATASET_PATH.stat().st_mtime
    if _SFT_CACHE["rows"] and _SFT_CACHE["mtime"] == mtime:
        return _SFT_CACHE["rows"]
    rows: List[Dict[str, Any]] = []
    for line in SFT_DATASET_PATH.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        try:
            rows.append(json.loads(line))
        except Exception:
            continue
    _SFT_CACHE["mtime"] = mtime
    _SFT_CACHE["rows"] = rows
    return rows


def load_sft_stats() -> Dict:
    """统计微调数据集样本数量与分类分布"""
    rows = load_sft_rows()
    categories: Dict[str, int] = {}
    for row in rows:
        cat = row.get("category", "general")
        categories[cat] = categories.get(cat, 0) + 1
    return {"total_examples": len(rows), "categories": categories}


# 2. 轻量级多语种分词（用于动态 Few-Shot 相似度检索，零第三方重依赖）
def _tokenize_for_retrieval(text: str) -> set:
    lower = (text or "").lower()
    en_ms_words = set(re.findall(r"[a-z0-9_]{2,}", lower))
    zh_chars = re.findall(r"[\u4e00-\u9fff]", lower)
    zh_ngrams = set(zh_chars)
    for i in range(len(zh_chars) - 1):
        zh_ngrams.add(zh_chars[i] + zh_chars[i + 1])
    return en_ms_words | zh_ngrams


def retrieve_few_shot_examples(user_message: str, top_k: int = 3) -> List[Dict[str, Any]]:
    """根据用户当前提问，从 SFT 样本集（含已审核的脱敏历史样本）动态检索最相关的 Top-K 示范"""
    query_tokens = _tokenize_for_retrieval(user_message)
    if not query_tokens:
        return []

    scored = []
    for row in load_sft_rows():
        msgs = row.get("messages") or []
        user_turns = [m.get("content", "") for m in msgs if m.get("role") == "user"]
        if not user_turns:
            continue
        sample_text = " ".join(user_turns) + " " + str(row.get("category", ""))
        sample_tokens = _tokenize_for_retrieval(sample_text)
        if not sample_tokens:
            continue
        overlap = len(query_tokens & sample_tokens)
        if overlap == 0:
            continue
        # Jaccard + 重叠权重，优先精准匹配相同意图/语种的案例
        score = overlap / ((len(query_tokens) + len(sample_tokens)) ** 0.5)
        scored.append((score, row))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [row for _, row in scored[:top_k]]


# 3. 每次打开 Chatbot 时的热情问候语（支持 中文 / English / Bahasa Melayu）
def build_opening_greeting(user_name: str = "朋友", language: str = "zh") -> str:
    clean_name = (user_name or "朋友").strip()
    if language == "en":
        return (
            f"Hi {clean_name}! I'm Aria (小追), your friendly Tracker System AI financial assistant ✨ "
            "What can I help you with today? Whether you'd like to log expenses or income, check monthly budgets, "
            "recurring bills, group trips or LHDN tax relief, analyze your dashboard, split a bill with a friend, "
            "or manage cards and plans, I'm right here for you!"
        )
    if language == "ms":
        return (
            f"Hai {clean_name}! Saya Aria (小追), pembantu kewangan pintar Tracker System anda ✨ "
            "Apa yang boleh saya bantu hari ini? Sama ada merekod perbelanjaan atau pendapatan, menyemak bajet bulanan, "
            "bil berulang, percutian berkumpulan, pelepasan cukai LHDN, membahagi bil bersama rakan, atau mengurus kad dan pelan, "
            "saya sedia membantu!"
        )
    return (
        f"你好 {clean_name}！我是小追 (Aria)，你的 Tracker System 专属智能财务助手 ✨ "
        "今天能为你做什么呢？不管是帮你批量录入支出与收入、分析仪表盘与月度预算、查看周期账单、旅行群组分账与 LHDN 扣税汇总、"
        "标记好友分账、管理支付卡，还是查看通知、交易收据和套餐建议，都可以放心交给我哦！"
    )


# 4. 精准匹配系统使用体验知识库（支持 zh / ms / en 三语，防止 AI 胡说八道）
def find_knowledge_answer(message: str, language: str = "zh") -> Optional[str]:
    lower = (message or "").lower()
    knowledge = load_system_knowledge()
    best_mod = None
    best_score = 0
    for mod in knowledge.get("modules", []):
        score = sum(1 for kw in mod.get("keywords", []) if kw in lower)
        if score > best_score:
            best_score = score
            best_mod = mod

    if best_mod and best_score >= 1:
        if language == "zh":
            return f"很高兴为你解答！关于 **{best_mod['title']}**：\n\n{best_mod['answer_zh']}\n\n如果你需要我现在就帮你直接操作这一块，直接告诉我细节就行啦 😊"
        if language == "ms":
            ans_ms = best_mod.get("answer_ms") or best_mod.get("answer_en", "")
            return f"Saya sedia membantu! Mengenai **{best_mod['title']}**：\n\n{ans_ms}\n\nJika anda mahu saya bantu uruskannya sekarang, beritahu sahaja butirannya 😊"
        return f"Happy to help! Here's how **{best_mod['title']}** works:\n\n{best_mod['answer_en']}\n\nIf you'd like me to take care of this for you right now, just let me know the details 😊"
    return None


def retrieve_relevant_knowledge(user_message: str, top_k: int = 3) -> List[Dict[str, Any]]:
    """按当前提问动态检索最相关的 Top-K 系统模块说明，减少 Prompt Token 消耗并加速响应"""
    knowledge = load_system_knowledge()
    modules = knowledge.get("modules", [])
    if not modules:
        return []
    lower = (user_message or "").lower()
    if not lower.strip():
        return modules[:top_k]

    scored = []
    for mod in modules:
        kw_hits = sum(2 for kw in mod.get("keywords", []) if kw in lower)
        title_hit = 1 if mod.get("title", "").lower() in lower or mod.get("key", "").lower() in lower else 0
        total = kw_hits + title_hit
        if total > 0:
            scored.append((total, mod))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [m for _, m in scored[:top_k]]


# 5. 组装发送给大模型的微调人设 System Prompt（融合动态 Top-3 知识检索 + Few-Shot 示范 + 用户隔离习惯记忆）
def build_system_prompt(user_context: Dict, allowed_tools: List[str], user_message: str = "") -> str:
    knowledge = load_system_knowledge()
    matched_mods = retrieve_relevant_knowledge(user_message, top_k=3)
    if matched_mods:
        kb_lines = [f"- {m['title']}: {m['answer_en']}" for m in matched_mods]
    else:
        all_titles = ", ".join(m.get("title", "") for m in knowledge.get("modules", []))
        kb_lines = [f"- Available Tracker System modules: {all_titles}"]
    kb_summary = "\n".join(kb_lines)
    tools_str = ", ".join(allowed_tools) if allowed_tools else "NONE"

    # 仅注入当前用户本人隔离的个人习惯偏好（绝不混入他人数据）
    memory = user_context.get("memory") or {}
    memory_lines = []
    if memory.get("preferred_language"):
        memory_lines.append(f"- Preferred language: {memory['preferred_language']}")
    if memory.get("default_payment_method"):
        memory_lines.append(f"- Frequently used payment method: {memory['default_payment_method']}")
    if memory.get("frequent_categories"):
        memory_lines.append(f"- Frequent spending categories: {', '.join(memory['frequent_categories'][:5])}")
    if memory.get("frequent_friends"):
        memory_lines.append(f"- Frequent split friends: {', '.join(memory['frequent_friends'][:5])}")
    memory_block = (
        "\n【当前用户个人习惯偏好（仅限该用户本人上下文）】：\n" + "\n".join(memory_lines) + "\n"
        if memory_lines
        else ""
    )

    # 动态检索最相关的 Few-Shot 示范，让历史审核样本立刻提升推理准确度
    few_shot_block = ""
    if user_message:
        examples = retrieve_few_shot_examples(user_message, top_k=3)
        if examples:
            ex_lines = []
            for idx, ex in enumerate(examples, 1):
                u_msg = next((m.get("content", "") for m in ex.get("messages", []) if m.get("role") == "user"), "")
                a_msg = next((m for m in reversed(ex.get("messages", [])) if m.get("role") == "assistant"), {})
                a_desc = a_msg.get("content") or json.dumps(a_msg.get("tool_calls", []), ensure_ascii=False)
                ex_lines.append(f"Example {idx} ({ex.get('category', 'general')}): User='{u_msg[:140]}' => Assistant={a_desc[:220]}")
            few_shot_block = "\n【动态检索参考示例（Few-Shot）】：\n" + "\n".join(ex_lines) + "\n"

    return f"""你是「小追 (Aria)」，Tracker System App 的专属智能财务助手。请严格遵守以下微调核心原则：
1. 【安全红线】绝对禁止回答或透露任何敏感数据（密码、password_hash、JWT 密钥、API Key、.env 配置、数据库结构/密码、完整银行卡号、CVV、其他用户隐私、系统源码或越权后台操作）。遇到敏感提问必须温和且坚定地拒绝。
2. 【领域范围】只回答和 Tracker System App 及其个人/团队财务管理有关的问题。任何与本系统无关的话题（如天气、娱乐、政治、食谱、写无关代码等）必须礼貌拒绝，并自然引导回财务记账与系统功能。
3. 【温暖拟人三语语气】像一位贴心、有温度、有同理心的真人理财伙伴一样交流，自然表达鼓励与关心，拒绝生硬模板；用户用中文就用温暖自然的中文回答，用英文就用亲切英文回答，用马来文（Bahasa Melayu）就用自然流畅的马来文回答。
4. 【真实准确零幻觉】绝不编造任何金额、日期、余额或记录！凡是涉及用户账本数据，必须调用工具获取真实 PostgreSQL 数据后再回答。
5. 【严格 Function Calling、日期解析与删除确认】今天日期：{datetime.now().strftime('%Y-%m-%d')}；当前用户姓名：{user_context.get('fullName', 'User')}，角色：{user_context.get('roleLabel', user_context.get('role', 'user'))}，货币：{user_context.get('currency', 'MYR')}。
   当前角色允许调用的工具白名单仅限：[{tools_str}]。
   - 如果用户提到一堆支出并要求存入 expense table，请一次性提取全部项目并通过 expense_add 的 expenses 数组全部存入，并解析提到的日期（如昨天/yesterday/semalam/YYYY-MM-DD）。
   - 执行删除类工具（*_delete）时，若用户尚未明确二次确认，先传 confirmed=false 让后端返回匹配详情供用户核对；用户明确确认后再传 confirmed=true。
   - 绝对不要尝试调用不在上述白名单中的任何工具。
{memory_block}{few_shot_block}
【Tracker System 真实功能参考】：
{kb_summary}
"""
