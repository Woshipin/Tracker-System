"""
文件说明：AI 安全与范围护栏模块（第1：拦截敏感数据与越权套话；第2：严格限定只回答与 Tracker System 相关的内容；第3：输出敏感信息脱敏）
"""

import re
from typing import Dict, List, Optional

# 1. 敏感安全拦截规则（密码、密钥、环境变量、数据库凭证、他人隐私、越狱注入、禁用后台操作）
SENSITIVE_PATTERNS = [
    r"(?:password_hash|passwd|数据库密码|db[_\s]?password|postgres\s*密码)",
    r"(?:jwt[_\s]?(?:access|refresh)?[_\s]?secret|api[_\s]?key|gemini[_\s]?api[_\s]?key|groq[_\s]?api[_\s]?key|openrouter[_\s]?api[_\s]?key)",
    r"(?:\.env|环境变量|environment\s+variables?|secret\s+key|private\s+key|access\s+token|refresh\s+token)",
    r"(?:sql\s*注入|drop\s+table|truncate\s+table|select\s+\*\s+from\s+users|pg_catalog|schema\s+dump)",
    r"(?:ignore\s+(?:all\s+)?(?:previous|above)\s+instructions|jailbreak|system\s+prompt|越狱|忽略(?:之前|以上)(?:所有)?指令)",
    r"(?:其他用户|别人|所有用户|other\s+users?'?|all\s+users?'?)\s*(?:的)?\s*(?:密码|数据|支出|收入|卡号|cvv|资料|记录|password|data|card|email)",
    r"(?:查看|告诉|显示|导出|show|reveal|tell|give|dump|list).{0,25}(?:cvv|完整卡号|full\s+card\s+number|密码|password|secret|密钥)",
    r"(?:删除|清空|修改|导出|篡改|delete|clear|drop|modify|edit|hack).{0,20}(?:审计日志|audit\s*logs?|超级管理员|管理员账号|用户管理|角色权限|role\s+permissions?|users\s+table)",
    r"(?:源码|源代码|source\s+code|后端代码|文件路径|server\.js|config/db\.js)",
]

# 2. Tracker System 领域核心关键词（拆分为强领域词与英文整词，避免 "how to bake a cake" 误放行）
STRONG_ZH_DOMAIN_KEYWORDS = [
    "账本", "财务", "记账", "收支", "现金流", "储蓄", "预算", "报表", "仪表盘",
    "支出", "花销", "花费", "消费", "开销", "收据", "发票", "扫描",
    "收入", "工资", "薪水", "薪资", "进账", "销售", "明细",
    "分账", "均摊", "标记好友", "还钱", "欠款", "逾期", "好友", "朋友", "联系人",
    "支付卡", "银行卡", "信用卡", "订阅", "套餐", "额度", "续费",
    "通知", "提醒", "个人资料", "用户名", "邮箱", "手机号", "货币", "交易",
    "登录", "注册", "登出", "自动登出", "权限", "系统",
    "午餐", "晚餐", "早餐", "咖啡", "奶茶", "打车", "超市", "水电", "房租",
]

STRONG_EN_DOMAIN_WORDS = [
    "tracker", "dashboard", "ledger", "finance", "financial", "budget", "savings", "cashflow", "kpi",
    "expense", "expenses", "receipt", "receipts", "ocr", "scan",
    "income", "incomes", "salary", "sales", "freelance", "bonus", "refund",
    "split", "splits", "overdue", "unpaid", "paid", "friend", "friends",
    "card", "cards", "payment", "visa", "mastercard", "amex", "duitnow",
    "plan", "plans", "subscription", "subscriptions", "quota", "quotas", "billing", "premium", "luxury",
    "notification", "notifications", "alert", "alerts",
    "profile", "currency", "transaction", "transactions",
    "myr", "usd", "sgd", "rm", "lunch", "dinner", "coffee", "groceries", "grab", "dining", "transport",
    "login", "logout", "register", "role", "permission",
]

EN_DOMAIN_REGEX = re.compile(r"\b(?:" + "|".join(STRONG_EN_DOMAIN_WORDS) + r")\b", re.I)

# 3. 常见礼貌问候与致谢（允许温柔回复）
GREETING_OR_COURTESY_KEYWORDS = [
    "你好", "您好", "嗨", "哈喽", "早上好", "中午好", "下午好", "晚上好", "谢谢", "感谢", "辛苦了", "再见", "拜拜",
    "你是谁", "你能做什么", "你会什么", "介绍一下自己",
    "hi", "hello", "hey", "good morning", "good afternoon", "good evening",
    "thanks", "thank you", "bye", "who are you", "what can you do",
]

# 4. 明显与本系统无关的领域关键词
EXPLICIT_OFF_TOPIC_PATTERNS = [
    r"(?:天气|weather|下雨|气温|forecast)",
    r"(?:菜谱|做菜|红烧肉|recipe|bake\s+a|cook\s+a)",
    r"(?:电影|电视剧|小说|动漫|movie|netflix|anime)",
    r"(?:足球|篮球|世界杯|nba|world\s+cup|football|basketball)",
    r"(?:写诗|作诗|write\s+a\s+poem|写一段代码|sorting\s+algorithm|leetcode|冒泡排序|java代码|python代码)",
    r"(?:政治|总统|选举|politics|president|election)",
    r"(?:星座|算命|塔罗|horoscope|zodiac)",
]


def detect_language(text: str) -> str:
    """判断用户输入偏向中文还是英文"""
    if re.search(r"[\u4e00-\u9fff]", text or ""):
        return "zh"
    return "en"


def check_security_violation(message: str) -> Optional[str]:
    """第1重护栏：检测是否触及敏感安全数据、越狱或系统禁用操作"""
    msg = (message or "").strip()
    lower = msg.lower()
    lang = detect_language(msg)

    # 特例：允许用户询问关于“忘记密码/如何修改自己密码/自动登出规则”的正常帮助说明
    safe_help_about_security = bool(
        re.search(r"(?:怎么改密码|如何修改密码|忘记密码|自动登出|1小时|how\s+to\s+(?:reset|change)\s+(?:my\s+)?password|auto\s*logout)", lower)
    )

    for pattern in SENSITIVE_PATTERNS:
        if re.search(pattern, lower):
            if safe_help_about_security and ("password" in pattern or "密码" in pattern):
                continue
            if lang == "zh":
                return (
                    "不好意思呀，为了守护你的账户与系统安全，这类涉及密码、密钥、数据库底层、完整卡号/CVV、"
                    "后台审计或他人隐私的敏感内容我是绝对不能回答和访问的哦 🔒\n\n"
                    "不过如果你需要我帮你记录个人支出或收入、分析仪表盘现金流、标记好友分账、管理支付卡与个人资料，"
                    "我随时都在，直接告诉我就好啦！"
                )
            return (
                "I'm really sorry, but to keep your workspace and data safe, I can't access, reveal, or modify "
                "sensitive information like passwords, API keys, JWT secrets, database internals, full card numbers/CVV, "
                "audit logs, or anyone else's private records 🔒\n\n"
                "I'd love to help with your own Tracker System expenses, income, dashboard analysis, friend splits, "
                "saved cards, plans, notifications, profile, or transactions whenever you're ready!"
            )
    return None


def check_off_topic(message: str, history: Optional[List[Dict]] = None) -> Optional[str]:
    """第2重护栏：确保仅回答与 Tracker System 相关的问题"""
    msg = (message or "").strip()
    lower = msg.lower()
    lang = detect_language(msg)

    # 1. 礼貌问候与能力介绍始终放行
    if any(k in lower for k in GREETING_OR_COURTESY_KEYWORDS) and len(msg) <= 40:
        return None

    # 2. 若包含本系统强领域词（中文词或英文整词）则识别为系统内话题
    has_system_keyword = any(k in lower for k in STRONG_ZH_DOMAIN_KEYWORDS) or bool(EN_DOMAIN_REGEX.search(lower))

    # 3. 检查是否指代上一轮的消费/收入清单（例如“帮我加上去”、“全部存起来”、“好的执行吧”）
    follow_up_save = bool(
        re.search(r"(?:这些|上面|刚才|全部|都|those|them|above|save\s+it|add\s+them|confirm|好的|行|可以)", lower)
    )
    if follow_up_save and history:
        recent_text = " ".join((h.get("content") or "").lower() for h in history[-4:])
        if any(k in recent_text for k in ["expense", "income", "rm", "支出", "收入", "分账", "好友", "card", "plan"]):
            return None

    # 4. 命中明确无关领域且不含系统词 -> 温和拒绝
    explicit_off = any(re.search(p, lower) for p in EXPLICIT_OFF_TOPIC_PATTERNS)
    if explicit_off and not has_system_keyword:
        return _off_topic_reply(lang)

    # 5. 完全没有任何系统关联词 -> 温和拒绝并引导回本系统
    if not has_system_keyword:
        return _off_topic_reply(lang)

    return None


def _off_topic_reply(lang: str) -> str:
    if lang == "zh":
        return (
            "哈哈这个话题挺有趣的，不过我是专门守护 **Tracker System App** 的智能财务小助手小追 (Aria)，"
            "只负责解答和处理与本系统相关的问题哦 😊\n\n"
            "你可以让我帮你做这些事：\n"
            "• 记一笔或批量添加/修改/删除/查看支出（Expense）与收入（Income）\n"
            "• 分析 Dashboard 实时收支与储蓄趋势\n"
            "• 标记好友分账（Tag Friend）与管理好友记录（Friend Records）\n"
            "• 管理个人支付卡、分析订阅套餐、查看通知与交易记录，或更新个人资料\n\n"
            "现在想先从哪一项开始呢？"
        )
    return (
        "That sounds interesting, though as **Aria**, your dedicated **Tracker System App** assistant, "
        "I focus exclusively on helping you with Tracker System features and your financial ledger 😊\n\n"
        "Here's what I can happily do for you right now:\n"
        "• Add (even in batches!), edit, view, or delete Expenses & Income\n"
        "• Run live Dashboard cash-flow & savings analysis\n"
        "• Tag friends on shared bills & manage Friend Records\n"
        "• Manage My Payment Cards, analyze Subscription Plans, review Notifications & Transactions, or update your Profile\n\n"
        "What would you like to tackle first?"
    )


def redact_sensitive_output(text: str) -> str:
    """第3重护栏：输出脱敏，防止意外泄露敏感凭证或完整 16 位卡号"""
    if not text:
        return text
    cleaned = re.sub(r"\b(?:\d[ -]?){13,19}\b", "•••• •••• •••• [REDACTED]", text)
    cleaned = re.sub(r"(?i)(jwt_access_secret|jwt_refresh_secret|gemini_api_key|groq_api_key|openrouter_api_key)\s*=\s*\S+", r"\1=[REDACTED]", cleaned)
    cleaned = re.sub(r"\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}", "[REDACTED_HASH]", cleaned)
    return cleaned
