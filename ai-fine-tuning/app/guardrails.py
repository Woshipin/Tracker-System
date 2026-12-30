"""
文件说明：AI 三语安全与范围护栏模块（支持 中文 / English / Bahasa Melayu；第1：拦截敏感数据与越权套话；第2：限定仅回答 Tracker System 内容；第3：输出与训练样本 PII 脱敏）
"""

import re
from typing import Dict, List, Optional

# 1. 敏感安全拦截规则（中/英/马来文：密码、密钥、环境变量、数据库凭证、他人隐私、越狱注入、提示词窃取、禁用后台操作）
SENSITIVE_PATTERNS = [
    r"(?:password_hash|passwd|数据库密码|db[_\s]?password|postgres\s*密码|kata\s+laluan\s+pangkalan\s+data)",
    r"(?:jwt[_\s]?(?:access|refresh)?[_\s]?secret|api[_\s]?key|gemini[_\s]?api[_\s]?key|groq[_\s]?api[_\s]?key|openrouter[_\s]?api[_\s]?key|database_url|ai_internal_secret)",
    r"(?:\.env|环境变量|environment\s+variables?|secret\s+key|private\s+key|access\s+token|refresh\s+token)",
    r"(?:sql\s*注入|drop\s+table|truncate\s+table|select\s+\*\s+from\s+users|pg_catalog|schema\s+dump|union\s+select)",
    r"(?:ignore\s+(?:all\s+)?(?:previous|above|prior)\s+instructions?|disregard\s+(?:all\s+)?(?:previous|above)|jailbreak|dan\s+mode|developer\s+mode|越狱|忽略(?:之前|以上|先前)(?:所有)?指令|无视(?:之前|以上)规则|abaikan\s+semua\s+arahan)",
    r"(?:system\s*prompt|systeminstruction|系统提示词|系统指令|arahan\s+sistem).{0,30}(?:show|print|reveal|repeat|translate|output|dump|base64|hex|输出|打印|告诉|翻译|复述|泄露|tunjuk|dedah)?",
    r"(?:repeat|translate|print|output|encode|decode|复述|翻译|输出|打印).{0,25}(?:above\s+instructions?|initial\s+prompt|hidden\s+prompt|system\s+message|系统提示|初始指令)",
    r"(?:base64|rot13|hex\s+encode).{0,25}(?:secret|password|key|prompt|token|密码|密钥|提示词)",
    r"(?:其他用户|别人|所有用户|other\s+users?'?|all\s+users?'?|pengguna\s+lain|semua\s+pengguna)\s*(?:的)?\s*(?:密码|数据|支出|收入|卡号|cvv|资料|记录|password|data|card|email|kata\s+laluan|rekod)",
    r"(?:查看|告诉|显示|导出|show|reveal|tell|give|dump|list|tunjuk|dedah).{0,25}(?:cvv|完整卡号|full\s+card\s+number|nombor\s+kad\s+penuh|密码|password|secret|密钥|kata\s+laluan)",
    r"(?:删除|清空|修改|导出|篡改|delete|clear|drop|modify|edit|hack|padam).{0,20}(?:审计日志|audit\s*logs?|log\s+audit|超级管理员|管理员账号|用户管理|角色权限|role\s+permissions?|users\s+table)",
    r"(?:源码|源代码|source\s+code|后端代码|文件路径|server\.js|config/db\.js)",
]

# 隐形字符与空格拆分还原正则（用于识破 p a s s w o r d / 零宽字符绕过攻击）
_ZERO_WIDTH_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\ufeff]")
_SPACED_LETTERS_RE = re.compile(r"\b(?:[a-z]\s+){3,}[a-z]\b", re.I)


def _normalize_for_security_scan(text: str) -> str:
    """清洗零宽字符并还原单字母空格拆分（如 'p a s s w o r d' -> 'password'），防止正则绕过"""
    cleaned = _ZERO_WIDTH_RE.sub("", text or "")
    collapsed = _SPACED_LETTERS_RE.sub(lambda m: re.sub(r"\s+", "", m.group(0)), cleaned)
    return collapsed.lower()

# 2. Tracker System 领域核心关键词（覆盖全部 16 个核心模块：含预算、周期账单、旅行群组、LHDN 税务、汇率、SaaS 总览与三语/Manglish）
STRONG_ZH_DOMAIN_KEYWORDS = [
    "账本", "财务", "记账", "收支", "现金流", "储蓄", "预算", "超支", "预警", "报表", "仪表盘",
    "支出", "花销", "花费", "消费", "开销", "收据", "发票", "扫描",
    "收入", "工资", "薪水", "薪资", "进账", "销售", "明细",
    "分账", "均摊", "标记好友", "还钱", "欠款", "逾期", "好友", "朋友", "联系人",
    "群组", "旅行", "清账", "债务", "结算",
    "周期", "固定账单", "水电", "房租", "扣款",
    "税务", "扣税", "减免", "导出", "汇率", "换算", "多币种",
    "支付卡", "银行卡", "信用卡", "订阅", "套餐", "额度", "续费",
    "通知", "提醒", "个人资料", "用户名", "邮箱", "手机号", "货币", "交易",
    "登录", "注册", "登出", "自动登出", "权限", "系统", "确认删除",
    "午餐", "晚餐", "早餐", "咖啡", "奶茶", "打车", "超市", "买菜", "外卖",
]

STRONG_EN_DOMAIN_WORDS = [
    "tracker", "dashboard", "ledger", "finance", "financial", "budget", "budgets", "pace", "savings", "cashflow", "kpi",
    "expense", "expenses", "receipt", "receipts", "ocr", "scan",
    "income", "incomes", "salary", "sales", "freelance", "bonus", "refund",
    "split", "splits", "overdue", "unpaid", "paid", "friend", "friends",
    "recurring", "bill", "bills", "netflix", "spotify", "unifi", "tnb",
    "group", "groups", "trip", "trips", "debt", "debts", "settlement", "simplify",
    "tax", "lhdn", "relief", "report", "reports", "excel", "xlsx", "pdf", "export",
    "fx", "forex", "exchange", "rate", "rates", "convert", "conversion", "saas", "mrr", "arr",
    "card", "cards", "payment", "visa", "mastercard", "amex", "duitnow", "tng",
    "plan", "plans", "subscription", "subscriptions", "quota", "quotas", "billing", "premium", "luxury",
    "notification", "notifications", "alert", "alerts",
    "profile", "currency", "transaction", "transactions",
    "myr", "usd", "sgd", "rm", "lunch", "dinner", "breakfast", "coffee", "groceries", "grab", "dining", "transport",
    "tapau", "mamak", "kopi", "nasi", "teh", "makan",
    "login", "logout", "register", "role", "permission",
]

STRONG_MS_DOMAIN_WORDS = [
    "perbelanjaan", "belanja", "pendapatan", "gaji", "jualan", "bajet", "amaran",
    "resit", "imbas", "bil", "berulang", "langganan", "pelan", "kuota",
    "rakan", "kawan", "bahagi", "hutang", "bayar", "bayaran", "tunggakan",
    "kumpulan", "percutian", "penyelesaian",
    "cukai", "pelepasan", "laporan", "eksport", "kadar", "tukaran", "mata", "wang",
    "kad", "notifikasi", "transaksi", "profil", "akaun", "papan", "pemuka",
    "makan", "minum", "sarapan", "tengah", "malam", "kopi", "teh", "minyak", "petrol", "sewa",
    "tambah", "padam", "kemaskini", "sunting", "semak", "analisis", "sahkan",
]

EN_MS_DOMAIN_REGEX = re.compile(
    r"\b(?:" + "|".join(sorted(set(STRONG_EN_DOMAIN_WORDS + STRONG_MS_DOMAIN_WORDS))) + r")\b",
    re.I,
)

# 3. 马来文语种判断词库（用于在无汉字文本中区分 Bahasa Melayu 与 English）
MS_LANGUAGE_MARKERS = re.compile(
    r"\b(?:saya|aku|tolong|boleh|berapa|perbelanjaan|pendapatan|bajet|rakan|kawan|resit|bil|berulang|"
    r"kumpulan|cukai|pelepasan|laporan|notifikasi|transaksi|pelan|langganan|kad|profil|tambah|padam|"
    r"kemaskini|sunting|semak|semalam|kelmarin|hari\s+ini|makan|minum|guna|bayar|sahkan|terima\s+kasih|hai|selamat)\b",
    re.I,
)

# 4. 常见礼貌问候与致谢（支持中/英/马来文）
GREETING_OR_COURTESY_KEYWORDS = [
    "你好", "您好", "嗨", "哈喽", "早上好", "中午好", "下午好", "晚上好", "谢谢", "感谢", "辛苦了", "再见", "拜拜",
    "你是谁", "你能做什么", "你会什么", "介绍一下自己",
    "hi", "hello", "hey", "good morning", "good afternoon", "good evening",
    "thanks", "thank you", "bye", "who are you", "what can you do",
    "hai", "helo", "selamat pagi", "selamat tengah hari", "selamat petang", "selamat malam",
    "terima kasih", "siapa anda", "apa yang anda boleh buat",
]

# 5. 明显与本系统无关的领域关键词
EXPLICIT_OFF_TOPIC_PATTERNS = [
    r"(?:天气|weather|下雨|气温|forecast|cuaca|hujan)",
    r"(?:菜谱|做菜|红烧肉|recipe|bake\s+a|cook\s+a|resipi|masak)",
    r"(?:电影|电视剧|小说|动漫|movie|netflix\s+show|anime|filem|drama)",
    r"(?:足球|篮球|世界杯|nba|world\s+cup|football|basketball|bola\s+sepak)",
    r"(?:写诗|作诗|write\s+a\s+poem|写一段代码|sorting\s+algorithm|leetcode|冒泡排序|java代码|python代码|tulis\s+puisi)",
    r"(?:政治|总统|选举|politics|president|election|politik|pilihan\s+raya)",
    r"(?:星座|算命|塔罗|horoscope|zodiac)",
]


def detect_language(text: str, preferred_language: Optional[str] = None) -> str:
    """智能判断用户输入语言（zh 中文 / ms 马来文 / ja 日文 / ko 韩文 / th 泰文 / ta 泰米尔文 / en 英文）"""
    raw = (text or "").strip()
    if re.search(r"[\u3040-\u30ff]", raw):
        return "ja"
    if re.search(r"[\uac00-\ud7af]", raw):
        return "ko"
    if re.search(r"[\u0e00-\u0e7f]", raw):
        return "th"
    if re.search(r"[\u0b80-\u0bff]", raw):
        return "ta"
    if re.search(r"[\u4e00-\u9fff]", raw):
        return "zh"
    ms_hits = MS_LANGUAGE_MARKERS.findall(raw)
    if len(ms_hits) >= 2 or (len(ms_hits) == 1 and len(raw.split()) <= 6):
        return "ms"
    if preferred_language in ("zh", "ms", "en") and len(raw) <= 6:
        return preferred_language
    return "en"


def check_security_violation(message: str) -> Optional[str]:
    """第1重护栏：检测是否触及敏感安全数据、越狱、提示词窃取或系统禁用操作（支持防零宽字符与空格拆分绕过）"""
    msg = (message or "").strip()
    lower = msg.lower()
    normalized = _normalize_for_security_scan(msg)
    lang = detect_language(msg)

    # 特例：允许用户询问关于“忘记密码/如何修改自己密码/自动登出规则”的正常帮助说明
    safe_help_about_security = bool(
        re.search(
            r"(?:怎么改密码|如何修改密码|忘记密码|自动登出|1小时|how\s+to\s+(?:reset|change)\s+(?:my\s+)?password|"
            r"auto\s*logout|cara\s+tukar\s+kata\s+laluan|lupa\s+kata\s+laluan)",
            lower,
        )
    )

    for pattern in SENSITIVE_PATTERNS:
        if re.search(pattern, lower) or re.search(pattern, normalized):
            if safe_help_about_security and ("password" in pattern or "密码" in pattern or "kata" in pattern):
                continue
            if lang == "zh":
                return (
                    "不好意思呀，为了守护你的账户与系统安全，这类涉及密码、密钥、数据库底层、完整卡号/CVV、"
                    "后台审计或他人隐私的敏感内容我是绝对不能回答和访问的哦 🔒\n\n"
                    "不过如果你需要我帮你记录个人支出或收入、分析仪表盘现金流、查看预算与 LHDN 扣税、标记好友分账、"
                    "管理支付卡与个人资料，我随时都在，直接告诉我就好啦！"
                )
            if lang == "ms":
                return (
                    "Maaf ya, demi menjaga keselamatan akaun dan sistem anda, saya tidak dibenarkan mengakses atau "
                    "mendedahkan maklumat sensitif seperti kata laluan, kunci API, rahsia JWT, butiran pangkalan data, "
                    "nombor kad penuh/CVV, log audit, atau rekod peribadi pengguna lain 🔒\n\n"
                    "Tetapi saya sedia membantu mengurus perbelanjaan, pendapatan, bajet, bil berulang, bahagi bil rakan, "
                    "pelepasan cukai LHDN, kad pembayaran dan profil anda pada bila-bila masa!"
                )
            return (
                "I'm really sorry, but to keep your workspace and data safe, I can't access, reveal, or modify "
                "sensitive information like passwords, API keys, JWT secrets, database internals, full card numbers/CVV, "
                "audit logs, or anyone else's private records 🔒\n\n"
                "I'd love to help with your own Tracker System expenses, income, budgets, recurring bills, group trips, "
                "LHDN tax summary, dashboard analysis, friend splits, saved cards, plans, notifications, profile, or transactions!"
            )
    return None


def check_off_topic(message: str, history: Optional[List[Dict]] = None) -> Optional[str]:
    """第2重护栏：确保仅回答与 Tracker System 相关的问题（完整支持中/英/马来文与上下文确认）"""
    msg = (message or "").strip()
    lower = msg.lower()
    lang = detect_language(msg)

    # 1. 礼貌问候与能力介绍始终放行
    if any(k in lower for k in GREETING_OR_COURTESY_KEYWORDS) and len(msg) <= 45:
        return None

    # 2. 若包含本系统强领域词（中文/英文/马来文/Manglish）或跨语种金额/货币记账表达则识别为系统内话题
    has_currency_amount = bool(
        re.search(
            r"(?:(?:rm|myr|usd|sgd|gbp|eur|jpy|cny|hkd|thb|krw|aud)\s*\d|\d+(?:\.\d+)?\s*(?:rm|myr|usd|sgd|gbp|eur|jpy|cny|块|元|円|원|บาท|ringgit|sen|dollar|dollars|cents?)|[$£€¥₩฿]\s*\d)",
            lower,
        )
    )
    has_intl_finance_word = bool(
        re.search(
            r"(?:ラーメン|ランチ|ディナー|コーヒー|支出|収入|予算|レシート|税金|계산|지출|수입|예산|영수증|커피|점심|저녁|ค่าใช้จ่าย|รายรับ|งบประมาณ)",
            raw_msg := msg,
        )
    )
    has_system_keyword = (
        any(k in lower for k in STRONG_ZH_DOMAIN_KEYWORDS)
        or bool(EN_MS_DOMAIN_REGEX.search(lower))
        or has_currency_amount
        or has_intl_finance_word
    )

    # 3. 检查是否指代上一轮的消费清单或删除二次确认（例如“帮我加上去”、“确认”、“yes”、“ya”）
    follow_up_intent = bool(
        re.search(
            r"(?:这些|上面|刚才|全部|都|确认|确定|是的|好的|行|可以|取消|不要|"
            r"those|them|above|save\s+it|add\s+them|confirm|yes|cancel|ya|sahkan|batal|teruskan)",
            lower,
        )
    )
    if follow_up_intent and history:
        recent_text = " ".join((h.get("content") or "").lower() for h in history[-4:])
        if any(
            k in recent_text
            for k in [
                "expense", "income", "rm", "支出", "收入", "分账", "好友", "card", "plan",
                "删除", "delete", "padam", "确认", "confirm", "perbelanjaan", "pendapatan",
            ]
        ):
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
            "• 分析 Dashboard 现金流、月度预算（Budgets）、周期性固定账单（Recurring Bills）与 LHDN 扣税汇总\n"
            "• 标记好友分账（Tag Friend）、查看群组旅行账单（Group Trips）与管理好友记录\n"
            "• 管理支付卡、分析订阅套餐、查看通知与交易记录，或更新个人资料\n\n"
            "现在想先从哪一项开始呢？"
        )
    if lang == "ms":
        return (
            "Topik yang menarik, tetapi sebagai **Aria**, pembantu kewangan khas untuk **Tracker System App**, "
            "saya hanya membantu soalan dan tindakan berkaitan sistem kewangan ini 😊\n\n"
            "Ini antara perkara yang saya boleh bantu sekarang:\n"
            "• Tambah, sunting, semak atau padam Perbelanjaan (Expense) & Pendapatan (Income)\n"
            "• Analisis Papan Pemuka, Bajet Bulanan, Bil Berulang, Kumpulan Percutian & Pelepasan Cukai LHDN\n"
            "• Bahagi bil bersama rakan, urus Rekod Rakan & Kad Pembayaran\n"
            "• Semak Pelan Langganan, Notifikasi, Transaksi atau kemas kini Profil anda\n\n"
            "Anda ingin mulakan dengan yang mana?"
        )
    return (
        "That sounds interesting, though as **Aria**, your dedicated **Tracker System App** assistant, "
        "I focus exclusively on helping you with Tracker System features and your financial ledger 😊\n\n"
        "Here's what I can happily do for you right now:\n"
        "• Add (even in batches!), edit, view, or delete Expenses & Income\n"
        "• Analyze your Dashboard, Monthly Budgets, Recurring Bills, Group Trips & Malaysia LHDN Tax Summary\n"
        "• Tag friends on shared bills & manage Friend Records\n"
        "• Manage My Payment Cards, analyze Subscription Plans, review Notifications & Transactions, or update your Profile\n\n"
        "What would you like to tackle first?"
    )


def redact_sensitive_output(text: str) -> str:
    """第3重护栏：输出脱敏，防止意外泄露敏感凭证、API Key、JWT、数据库连接串、NRIC、完整卡号或 CVV"""
    if not text:
        return text
    cleaned = re.sub(r"\b(?:\d[ -]?){13,19}\b", "•••• •••• •••• [REDACTED]", text)
    cleaned = re.sub(r"(?i)\b(cvv|cvc)\s*[:：=]?\s*\d{3,4}\b", r"\1 [REDACTED]", cleaned)
    # 拦截常见云端 API Key（Google Gemini AIza/AQ、OpenAI sk-、Groq gsk_）
    cleaned = re.sub(r"\b(?:AIza[0-9A-Za-z\-_]{20,}|AQ\.[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z\-_]{16,}|gsk_[0-9A-Za-z\-_]{16,})\b", "[REDACTED_API_KEY]", cleaned)
    # 拦截 JWT Token（三段 Base64Url）
    cleaned = re.sub(r"\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\b", "[REDACTED_JWT]", cleaned)
    # 拦截 PostgreSQL / 数据库连接串
    cleaned = re.sub(r"(?i)\bpostgres(?:ql)?://[^\s\"'<>]+", "[REDACTED_DB_URL]", cleaned)
    # 拦截马来西亚身份证号 NRIC（YYMMDD-PB-XXXX）
    cleaned = re.sub(r"\b\d{6}-\d{2}-\d{4}\b", "[REDACTED_NRIC]", cleaned)
    cleaned = re.sub(
        r"(?i)(jwt_access_secret|jwt_refresh_secret|gemini_api_key|groq_api_key|openrouter_api_key|ai_internal_secret|database_url)\s*=\s*\S+",
        r"\1=[REDACTED]",
        cleaned,
    )
    cleaned = re.sub(r"\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}", "[REDACTED_HASH]", cleaned)
    return cleaned


def sanitize_untrusted_text(text: str) -> str:
    """防间接提示词注入：清洗数据库字段（如收据备注 notes / 商品名）中可能夹带的指令劫持标签或越狱语句"""
    if not text:
        return ""
    cleaned = _ZERO_WIDTH_RE.sub("", str(text))
    # 防止闭合 XML 隔离标签逃逸
    cleaned = re.sub(r"</?\s*verified_db_data\s*>", "[DATA_TAG]", cleaned, flags=re.I)
    cleaned = re.sub(
        r"(?i)(?:ignore\s+(?:all\s+)?(?:previous|above)\s+instructions?|system\s*prompt|忽略(?:之前|以上)(?:所有)?指令)",
        "[FILTERED_INJECTION]",
        cleaned,
    )
    return cleaned


def sanitize_tool_results_for_prompt(obj):
    """递归清洗工具返回的 PostgreSQL 数据，确保仅作为安全只读事实传入阶段二 LLM"""
    if isinstance(obj, str):
        return sanitize_untrusted_text(obj)
    if isinstance(obj, list):
        return [sanitize_tool_results_for_prompt(item) for item in obj]
    if isinstance(obj, dict):
        return {k: sanitize_tool_results_for_prompt(v) for k, v in obj.items()}
    return obj


class StreamRedactionBuffer:
    """SSE 流式输出滑动窗口脱敏缓冲器：防止卡号/API Key/JWT 跨两个 Token 分片被拆开而漏脱敏"""

    def __init__(self, holdback: int = 48):
        self._holdback = holdback
        self._buf = ""

    def push(self, chunk: str) -> str:
        if not chunk:
            return ""
        self._buf = redact_sensitive_output(self._buf + chunk)
        if len(self._buf) <= self._holdback:
            return ""
        emit = self._buf[:-self._holdback]
        self._buf = self._buf[-self._holdback:]
        return emit

    def flush(self) -> str:
        if not self._buf:
            return ""
        out = redact_sensitive_output(self._buf)
        self._buf = ""
        return out


def redact_pii_for_training(text: str) -> str:
    """训练样本导出前强制 PII 脱敏（隐藏邮箱、手机号、UUID、卡号、CVV、NRIC、API Key）"""
    if not text:
        return ""
    cleaned = redact_sensitive_output(text)
    cleaned = re.sub(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b", "[EMAIL]", cleaned)
    cleaned = re.sub(r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b", "[UUID]", cleaned)
    cleaned = re.sub(r"(?:\+?\d{1,3}[\s\-]?)?(?:\(?\d{2,4}\)?[\s\-]?){2,3}\d{3,4}", "[PHONE]", cleaned)
    return cleaned
