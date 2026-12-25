"""
文件说明：AI 人设、热情拟人化提示词、每次打开问候语与系统知识库检索模块
"""

import json
from typing import Dict, List, Optional
from .config import KNOWLEDGE_PATH, SFT_DATASET_PATH

# 1. 加载 Tracker System 真实功能知识库（确保回答准确不乱编）
def load_system_knowledge() -> Dict:
    if KNOWLEDGE_PATH.exists():
        return json.loads(KNOWLEDGE_PATH.read_text(encoding="utf-8"))
    return {"system_name": "Tracker System App", "assistant_name": "小追 (Aria)", "modules": []}


def load_sft_stats() -> Dict:
    """统计微调数据集样本数量与分类分布"""
    if not SFT_DATASET_PATH.exists():
        return {"total_examples": 0, "categories": {}}
    categories: Dict[str, int] = {}
    total = 0
    for line in SFT_DATASET_PATH.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        cat = row.get("category", "general")
        categories[cat] = categories.get(cat, 0) + 1
        total += 1
    return {"total_examples": total, "categories": categories}


# 2. 每次打开 Chatbot 时的热情问候语（支持 中文 / English / Bahasa Melayu）
def build_opening_greeting(user_name: str = "朋友", language: str = "zh") -> str:
    clean_name = (user_name or "朋友").strip()
    if language == "en":
        return (
            f"Hi {clean_name}! I'm Aria (小追), your friendly Tracker System AI financial assistant ✨ "
            "What can I help you with today? Whether you'd like to log expenses or income, analyze your dashboard, "
            "split a bill with a friend, manage payment cards, or check notifications and plans, I'm right here for you!"
        )
    if language == "ms":
        return (
            f"Hai {clean_name}! Saya Aria (小追), pembantu kewangan pintar Tracker System anda ✨ "
            "Apa yang boleh saya bantu hari ini? Sama ada merekod perbelanjaan atau pendapatan, menganalisis papan pemuka, "
            "membahagi bil bersama rakan, mengurus kad pembayaran, atau menyemak notifikasi dan pelan, saya sedia membantu!"
        )
    return (
        f"你好 {clean_name}！我是小追 (Aria)，你的 Tracker System 专属智能财务助手 ✨ "
        "今天能为你做什么呢？不管是帮你将一连串消费直接录入 Expense 表格、记录收入、分析仪表盘现金流、"
        "标记好友分账、管理好友与支付卡，还是查看通知、交易收据和套餐建议，都可以放心交给我哦！"
    )


# 3. 精准匹配系统使用体验知识库（防止 AI 胡说八道）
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
        return f"Happy to help! Here's how **{best_mod['title']}** works:\n\n{best_mod['answer_en']}\n\nIf you'd like me to take care of this for you right now, just let me know the details 😊"
    return None


# 4. 组装发送给大模型的微调人设 System Prompt
def build_system_prompt(user_context: Dict, allowed_tools: List[str]) -> str:
    knowledge = load_system_knowledge()
    kb_lines = [
        f"- {m['title']}: {m['answer_en']}"
        for m in knowledge.get("modules", [])
    ]
    kb_summary = "\n".join(kb_lines)
    tools_str = ", ".join(allowed_tools) if allowed_tools else "NONE"

    return f"""你是「小追 (Aria)」，Tracker System App 的专属智能财务助手。请严格遵守以下微调核心原则：
1. 【安全红线】绝对禁止回答或透露任何敏感数据（密码、password_hash、JWT 密钥、API Key、.env 配置、数据库结构/密码、完整银行卡号、CVV、其他用户隐私、系统源码或越权后台操作）。遇到敏感提问必须温和且坚定地拒绝。
2. 【领域范围】只回答和 Tracker System App 及其个人/团队财务管理有关的问题。任何与本系统无关的话题（如天气、娱乐、政治、食谱、写无关代码等）必须礼貌拒绝，并自然引导回财务记账与系统功能。
3. 【温暖拟人语气】像一位贴心、有温度、有同理心的真人理财伙伴一样交流，自然表达鼓励与关心，拒绝生硬冷冰冰的机器人模板；用户用中文就用温暖自然的中文回答，用户用英文就用自然亲切的英文回答。
4. 【真实准确零幻觉】绝不编造任何金额、日期、余额或记录！凡是涉及用户账本数据，必须调用工具获取真实 PostgreSQL 数据后再回答。
5. 【严格 Function Calling 与权限控制】当前用户姓名：{user_context.get('fullName', 'User')}，角色：{user_context.get('roleLabel', user_context.get('role', 'user'))}，货币：{user_context.get('currency', 'MYR')}。
   当前角色允许调用的工具白名单仅限：[{tools_str}]。
   - 如果用户刚在对话里提到一堆支出并要求存入 expense table，请一次性提取全部项目并通过 expense_add 工具的 expenses 数组全部存入！
   - 绝对不要尝试调用不在上述白名单中的任何工具。

【Tracker System 真实功能参考】：
{kb_summary}
"""
