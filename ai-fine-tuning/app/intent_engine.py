"""
文件说明：高精度三语本地意图解析与拟人化回复引擎（支持 中文 / English / Bahasa Melayu 与 Manglish）
支持全部 24 个白名单 Function Calling 意图解析（含相对日期提取、支出与支付卡消歧、删除二次安全确认、
从对话上下文批量提取多笔支出、角色权限提前拦截与温暖有感情的三语结果总结）。
"""

import re
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple
from .guardrails import detect_language, GREETING_OR_COURTESY_KEYWORDS
from .prompts import build_opening_greeting, find_knowledge_answer
from .tools_schema import is_tool_permitted, get_required_page_for_tool


# 1. 日期解析器（支持明确 YYYY-MM-DD、昨天/yesterday/semalam、前天/kelmarin、N 天前）
def extract_date_from_text(text: str) -> str:
    raw = text or ""
    lower = raw.lower()
    now = datetime.now()

    # 明确日期 YYYY-MM-DD 或 YYYY/MM/DD
    explicit = re.search(r"\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b", raw)
    if explicit:
        y, m, d = int(explicit.group(1)), int(explicit.group(2)), int(explicit.group(3))
        try:
            return datetime(y, m, d).strftime("%Y-%m-%d")
        except ValueError:
            pass

    if any(k in lower for k in ["前天", "kelmarin", "day before yesterday"]):
        return (now - timedelta(days=2)).strftime("%Y-%m-%d")
    if any(k in lower for k in ["昨天", "昨日", "yesterday", "semalam"]):
        return (now - timedelta(days=1)).strftime("%Y-%m-%d")

    days_ago = re.search(r"(\d{1,3})\s*(?:天前|days?\s+ago|hari\s+lepas)", lower)
    if days_ago:
        delta = min(max(int(days_ago.group(1)), 1), 365)
        return (now - timedelta(days=delta)).strftime("%Y-%m-%d")

    return now.strftime("%Y-%m-%d")


# 2. 支出与收入分类自动推断（后端与数据库严格小写，支持中/英/马来文与 Manglish）
def infer_expense_category(text: str) -> str:
    lower = (text or "").lower()
    mapping = [
        (
            "dining",
            [
                "sushi", "lunch", "dinner", "breakfast", "coffee", "latte", "tea", "cafe", "restaurant", "meal", "food",
                "makan", "minum", "sarapan", "kopi", "teh", "nasi", "mamak", "tapau",
                "餐", "饭", "咖啡", "奶茶", "火锅", "面", "吃", "外卖",
            ],
        ),
        (
            "groceries",
            ["grocer", "supermarket", "milk", "mart", "tesco", "lotus", "jaya", "village", "runcit", "pasar", "超市", "菜", "水果", "牛奶", "食材"],
        ),
        (
            "transport",
            ["grab", "uber", "taxi", "fuel", "petrol", "petronas", "shell", "toll", "mrt", "lrt", "bus", "parking", "minyak", "tol", "打车", "交通", "油费", "停车", "车费"],
        ),
        (
            "utilities",
            ["tnb", "water", "electric", "wifi", "internet", "unifi", "bill", "phone bill", "elektrik", "air", "bil", "水电", "电费", "水费", "网费", "话费"],
        ),
        (
            "shopping",
            ["uniqlo", "shopee", "lazada", "shoes", "clothes", "bag", "mall", "beli", "baju", "kasut", "购物", "衣服", "鞋子", "网购"],
        ),
        (
            "health",
            ["clinic", "pharmacy", "doctor", "medicine", "hospital", "dental", "klinik", "farmasi", "ubat", "医疗", "药", "诊所", "看病"],
        ),
        (
            "entertainment",
            ["cinema", "movie", "game", "spotify", "netflix", "concert", "karaoke", "wayang", "hiburan", "娱乐", "电影", "游戏"],
        ),
        (
            "travel",
            ["flight", "hotel", "airbnb", "trip", "agoda", "percutian", "tiket", "旅游", "机票", "酒店"],
        ),
        (
            "education",
            ["course", "book", "tuition", "udemy", "buku", "kursus", "yuran", "书", "课程", "学费"],
        ),
    ]
    for cat, kws in mapping:
        if any(k in lower for k in kws):
            return cat
    return "other"


def infer_income_category(text: str) -> str:
    lower = (text or "").lower()
    mapping = [
        ("salary", ["salary", "payroll", "wages", "gaji", "工资", "薪水", "薪资", "发薪"]),
        ("sales", ["sales", "sale", "sold", "product", "order", "ecommerce", "jualan", "produk", "销售", "卖出", "电商", "订单", "商品"]),
        ("freelance", ["freelance", "client", "project", "consulting", "projek", "外包", "私活", "兼职", "顾问"]),
        ("business", ["business", "revenue", "company", "perniagaan", "生意", "营业额"]),
        ("investment", ["dividend", "stock", "crypto", "interest", "dividen", "pelaburan", "投资", "分红", "利息"]),
        ("rental", ["rent", "rental", "tenant", "sewa", "房租", "租金"]),
        ("bonus", ["bonus", "commission", "komisen", "奖金", "提成", "分红"]),
        ("refund", ["refund", "cashback", "bayaran balik", "退款", "返现"]),
    ]
    for cat, kws in mapping:
        if any(k in lower for k in kws):
            return cat
    return "other"


def infer_payment_method(text: str, default_method: str = "card") -> str:
    lower = (text or "").lower()
    if any(k in lower for k in ["duitnow", "qr"]):
        return "duitnow"
    if any(k in lower for k in ["cash", "tunai", "现金"]):
        return "cash"
    if any(k in lower for k in ["bank", "transfer", "pindahan", "转账", "银行"]):
        return "bank_transfer"
    if any(k in lower for k in ["tng", "touch n go", "grabpay", "e-wallet", "ewallet", "e_wallet", "e-dompet", "电子钱包"]):
        return "e_wallet"
    if any(k in lower for k in ["visa", "mastercard", "amex", "card", "kad", "刷卡", "信用卡", "卡"]):
        return "card"
    return default_method if default_method in ("cash", "card", "duitnow", "bank_transfer", "e_wallet", "other") else "card"


# 3. 从一段文本（当前消息或前几轮对话）中提取多条支出明细（支持中/英/马来文、相对日期与个人默认支付方式记忆）
def extract_expenses_from_text(text: str, fallback_payment_method: str = "card") -> List[Dict[str, Any]]:
    resolved_date = extract_date_from_text(text)
    now_time = datetime.now().strftime("%H:%M:%S")
    default_method = infer_payment_method(text, default_method=fallback_payment_method)

    items: List[Dict[str, Any]] = []
    raw_segments = re.split(r"[\n;；]+", text or "")
    expanded: List[str] = []
    for seg in raw_segments:
        price_matches = list(re.finditer(r"(?:rm|myr|usd|sgd|\$|¥|￥)?\s*\d+(?:\.\d{1,2})?", seg, re.I))
        sub_parts = re.split(r"(?:,|，|、|\band\b|\bdan\b|以及|还有|和)", seg) if len(price_matches) >= 2 else [seg]
        expanded.extend(sub_parts)

    for seg in expanded:
        clean = seg.strip()
        if not clean:
            continue
        price_match = re.search(
            r"(?:rm|myr|usd|sgd|\$|¥|￥)\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*(?:块|元|令吉|rm|myr|usd|sgd)",
            clean,
            re.I,
        )
        if not price_match:
            continue
        amount = float(price_match.group(1) or price_match.group(2))
        if amount <= 0:
            continue

        # 去掉冒号前指令前缀、日期、价格、支付方式噪声词，保留干净的项目名称
        item_segment = clean.split("：")[-1] if "：" in clean else (clean.split(":")[-1] if ":" in clean else clean)
        name_part = re.sub(
            r"(?:rm|myr|usd|sgd|\$|¥|￥)\s*\d+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?\s*(?:块|元|令吉|rm|myr|usd|sgd)",
            "",
            item_segment,
            flags=re.I,
        )
        name_part = re.sub(r"\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b", " ", name_part)
        name_part = re.sub(r"^\s*(?:\d+[\.\)、]|[-•*])\s*", "", name_part)
        name_part = re.sub(
            r"(?:帮我|请|麻烦|可以|把|今天这几笔|这几笔|昨天|昨日|前天|今天|用\s*(?:visa|mastercard|现金|卡|duitnow|tng)卡?|加一笔|添加一笔|新增一笔|加进|添加|新增|记录|存入|里面|支出|消费|花销|花费|花了|买了|记一笔|\([^)]*\))",
            " ",
            name_part,
            flags=re.I,
        )
        name_part = re.sub(
            r"\b(?:expense\s*table|expenses?|add|record|log|save|into|to|the|table|my|a|an|for|of|by|using|with|"
            r"yesterday|today|semalam|kelmarin|tolong|saya|tambah|rekod|perbelanjaan|belanja|guna|bayar|kad|"
            r"visa|mastercard|duitnow|cash|tunai|tng)\b",
            " ",
            name_part,
            flags=re.I,
        )
        name_part = re.sub(r"\s+", " ", name_part).strip(" -–—,，。!！?？的")
        if not name_part or len(name_part) < 2:
            name_part = "general expense"

        tax_match = re.search(r"(?:tax|cukai|税)\s*(?:rm|myr|\$)?\s*(\d+(?:\.\d{1,2})?)", clean, re.I)
        tax_val = float(tax_match.group(1)) if tax_match else 0.0
        orig_val = round(max(amount - tax_val, 0.0), 2) if tax_val > 0 and tax_val < amount else round(amount, 2)
        total_val = round(orig_val + tax_val, 2)

        category = infer_expense_category(clean)
        explicit_method = any(
            k in clean.lower()
            for k in ["cash", "tunai", "duitnow", "bank", "transfer", "tng", "grabpay", "card", "visa", "mastercard", "现金", "转账"]
        )
        method = infer_payment_method(clean, default_method=default_method) if explicit_method else default_method
        seg_date = extract_date_from_text(clean) if re.search(r"(?:20\d{2}|昨天|前天|yesterday|semalam|kelmarin)", clean, re.I) else resolved_date

        items.append(
            {
                "items_name": name_part.lower(),
                "category": category,
                "date": seg_date,
                "time": now_time,
                "payment_method": method,
                "source": "ai_chat",
                "original_total_price": orig_val,
                "total_tax": round(tax_val, 2),
                "total_price": total_val,
                "notes": "added via ai assistant function calling",
                "items_line": [
                    {
                        "items_name": name_part.lower(),
                        "quantity": 1,
                        "original_price": orig_val,
                        "tax": round(tax_val, 2),
                        "total_price": total_val,
                    }
                ],
            }
        )
    return items


def _extract_first_amount(text: str) -> Optional[float]:
    m = re.search(
        r"(?:rm|myr|usd|sgd|\$|¥|￥)\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*(?:块|元|令吉|rm|myr|usd|sgd)",
        text or "",
        re.I,
    )
    if m:
        return float(m.group(1) or m.group(2))
    m2 = re.search(r"(?:改成|改为|更新为|to|amount|price|amaun|harga|金额)\s*(\d+(?:\.\d{1,2})?)", text or "", re.I)
    if m2:
        return float(m2.group(1))
    return None


def _is_explicit_delete_confirmation(lower: str) -> bool:
    """判断用户是否在同一句话里明确表达了强制确认删除"""
    return bool(
        re.search(
            r"(?:确认删除|确定删除|直接删除|confirm\s+delete|yes[,\s]+delete|sahkan\s+padam)",
            lower,
        )
    )


def _check_pending_delete_confirmation(
    message: str, history: List[Dict[str, str]]
) -> Optional[Tuple[str, Dict[str, Any]]]:
    """检测上一轮是否发起了删除二次确认，并在本轮确认时返回精确 UUID 删除指令"""
    if not history:
        return None
    lower = (message or "").strip().lower()

    # 找到上一条助手消息中附带的待确认标记（格式：[CONFIRM_DELETE:tool_name:uuid]）
    last_assistant = next((h.get("content", "") for h in reversed(history[-3:]) if h.get("role") == "assistant"), "")
    marker = re.search(
        r"\[CONFIRM_DELETE:(expense_delete|income_delete|friend_delete|payment_card_delete):([0-9a-fA-F\-]{36})\]",
        last_assistant,
    )
    if not marker:
        return None

    tool_name, target_id = marker.group(1), marker.group(2)
    if re.search(r"^(?:确认|确定|确认删除|是的|好的|好|执行|confirm|confirm\s+delete|yes|ok|okay|ya|sahkan|sahkan\s+padam)[\s!！。.]*$", lower):
        return (tool_name, {"id": target_id, "confirmed": True})
    if re.search(r"^(?:取消|算了|不要|不删|cancel|no|nope|batal|tidak)[\s!！。.]*$", lower):
        return ("__cancel_delete__", {})
    return None


def _is_payment_card_management(msg: str, lower: str) -> bool:
    """精准区分“管理支付卡”与“用某张卡记一笔消费支出”（修复旧版 Visa 误命中冲突）"""
    explicit_card_mgmt = any(
        k in lower
        for k in [
            "payment card", "saved card", "my card", "支付卡", "银行卡", "信用卡", "kad pembayaran", "kad saya",
            "cardholder", "持卡人", "expiry", "有效期", "cvv", "cvc", "设为默认", "set default", "尾号", "ending in", "last 4",
        ]
    )
    has_raw_pan = bool(re.search(r"\b\d{4}[\s\-]?\d{4}[\s\-]?\d{4}[\s\-]?\d{3,7}\b", msg))
    if explicit_card_mgmt or has_raw_pan:
        # 即使提到了信用卡，但若带有具体消费金额且属于记账语句（如“用信用卡买了午餐 RM 35”），仍应路由到支出！
        if _extract_first_amount(msg) is not None and not has_raw_pan and not re.search(r"(?:cvv|expiry|尾号|ending|last\s*4|绑定|移除|删除.*卡|delete.*card|padam.*kad)", lower):
            return False
        return True
    # 仅出现 visa/mastercard/amex 且无金额时，视为支付卡管理
    if any(k in lower for k in ["visa", "mastercard", "amex"]) and _extract_first_amount(msg) is None:
        return True
    return False


def _permission_denied_reply(tool_name: str, user_context: Dict, lang: str) -> str:
    page = get_required_page_for_tool(tool_name) or "this module"
    role_label = user_context.get("roleLabel") or user_context.get("role") or "Current Role"
    if lang == "zh":
        return (
            f"抱歉呀，我刚刚为你核对了一下权限：你当前的角色（**{role_label}**）暂时没有访问 **{page}** 模块的权限哦 🛡️\n\n"
            "为了遵守系统安全规则，我不能越权帮你执行该操作。如果你需要这项功能，可以前往 Subscription Plans 升级套餐，或联系管理员在 Role & Access Settings 中开启对应权限！"
        )
    if lang == "ms":
        return (
            f"Maaf ya—saya telah menyemak kebenaran akaun anda, dan peranan semasa anda (**{role_label}**) "
            f"tidak mempunyai akses kepada modul **{page}** buat masa ini 🛡️\n\n"
            "Demi keselamatan sistem, saya tidak boleh melaksanakan tindakan di luar kebenaran anda. "
            "Anda boleh menaik taraf pelan di Subscription Plans atau menghubungi admin."
        )
    return (
        f"I'm really sorry—I checked your account permissions, and your current role (**{role_label}**) "
        f"doesn't have access to the **{page}** module right now 🛡️\n\n"
        "To keep your workspace secure, I can't run actions outside your permitted role access. "
        "You can upgrade your plan on Subscription Plans or ask an admin to enable it in Role & Access Settings."
    )


# 4. 本地微调意图规划器（精准判断全部 24 个工具，支持三语、相对日期、个人记忆与删除二次确认）
def plan_with_local_engine(
    message: str,
    history: List[Dict[str, str]],
    user_context: Dict[str, Any],
    allowed_pages: Dict[str, bool],
) -> Dict[str, Any]:
    msg = (message or "").strip()
    lower = msg.lower()
    memory = user_context.get("memory") or {}
    lang = detect_language(msg, preferred_language=memory.get("preferred_language"))
    user_role = user_context.get("role", "")
    user_name = user_context.get("fullName") or user_context.get("username") or ("朋友" if lang == "zh" else "friend")
    fallback_pay = str(memory.get("default_payment_method") or "card")

    # 0. 检查是否为上一轮高风险删除操作的二次确认 / 取消
    pending_confirm = _check_pending_delete_confirmation(msg, history)
    if pending_confirm:
        tool_name, tool_args = pending_confirm
        if tool_name == "__cancel_delete__":
            cancel_text = {
                "zh": "好的，已经帮你取消删除操作啦，原记录安全保留着呢 😊 还有什么需要帮忙的吗？",
                "ms": "Baik, pemadaman telah dibatalkan dan rekod asal anda kekal selamat 😊 Ada perkara lain yang boleh saya bantu?",
                "en": "Got it—deletion cancelled! Your original record is completely safe 😊 Anything else I can help with?",
            }[lang]
            return {"status": "reply", "reply": cancel_text, "tool_calls": [], "blocked": False}
        if not is_tool_permitted(tool_name, allowed_pages, user_role):
            return {
                "status": "permission_denied",
                "reply": _permission_denied_reply(tool_name, user_context, lang),
                "tool_calls": [],
                "blocked": True,
                "denied_tool": tool_name,
            }
        return {
            "status": "tool_calls",
            "reply": "",
            "tool_calls": [{"name": tool_name, "arguments": tool_args}],
            "blocked": False,
        }

    # A. 问候 / 介绍自己（中/英/马来文）
    if any(k in lower for k in ["你是谁", "你能做什么", "你会什么", "who are you", "what can you do", "siapa anda", "apa yang anda boleh buat"]) or (
        any(lower == k or lower.startswith(k + " ") or lower.startswith(k + "！") for k in GREETING_OR_COURTESY_KEYWORDS)
        and len(msg) <= 28
    ):
        if any(k in lower for k in ["谢谢", "感谢", "thanks", "thank you", "terima kasih"]):
            reply = {
                "zh": f"不客气呀 {user_name}！能帮到你我特别开心 😊 随时有记账、预算、分账或财务分析的需要，直接叫我小追就行啦！",
                "ms": f"Sama-sama {user_name}! Saya sangat gembira dapat membantu 😊 Panggil sahaja saya bila-bila masa perlukan bantuan kewangan!",
                "en": f"You're so welcome, {user_name}! I'm always happy to help 😊 Just ping me whenever you need help with your finances!",
            }[lang]
            return {"status": "reply", "reply": reply, "tool_calls": [], "blocked": False}
        return {
            "status": "reply",
            "reply": build_opening_greeting(user_name, lang),
            "tool_calls": [],
            "blocked": False,
        }

    # B. 纯“怎么用 / 如何 / 介绍功能”类系统体验问答 -> 走精准三语知识库（不误触发写库）
    is_howto_question = bool(
        re.search(
            r"(?:怎么用|如何|怎么操作|在哪里|有什么功能|什么意思|怎么提示|会怎么|how\s+do\s+i|how\s+does|where\s+can\s+i|explain|guide|macam\s+mana|bagaimana|cara\s+guna)",
            lower,
        )
    )
    if is_howto_question and not re.search(
        r"(?:帮我(?:加|添|删|改|看|查|分析|标记|更新)|add|delete|edit|update|analyze|check\s+my|show\s+my|semak|tambah|padam)",
        lower,
    ):
        kb_reply = find_knowledge_answer(msg, lang)
        if kb_reply:
            return {"status": "reply", "reply": kb_reply, "tool_calls": [], "blocked": False}

    # C. 识别全部 26 个白名单 Function Calling 意图
    planned_call: Optional[Tuple[str, Dict[str, Any]]] = None

    # C1. Budgets & Pace Alerts（支持新增/设置预算 budget_set 与查看预算 budgets_review）
    if any(k in lower for k in ["budget", "budgets", "预算", "超支", "预警", "bajet"]):
        amt = _extract_first_amount(msg)
        is_set_budget = bool(amt is not None and any(k in lower for k in ["set", "add", "create", "limit", "cap", "设置", "设定", "添加", "增加", "上限", "定个", "tetapkan", "tambah"]))
        m_match = re.search(r"\b(20\d{2}-\d{2})\b", msg)
        if is_set_budget:
            pct_match = re.search(r"(\d{1,3})\s*%", msg)
            alert_pct = int(pct_match.group(1)) if pct_match and 10 <= int(pct_match.group(1)) <= 100 else 80
            planned_call = (
                "budget_set",
                {
                    "category": infer_expense_category(msg),
                    "monthly_limit": amt,
                    "budget_month": m_match.group(1) if m_match else "",
                    "alert_threshold_pct": alert_pct,
                },
            )
        else:
            planned_call = ("budgets_review", {"month": m_match.group(1) if m_match else ""})

    # C2. Recurring Bills（支持新增固定支出/固定收入 recurring_bill_add 与查看周期账单 recurring_bills_review）
    elif any(k in lower for k in ["recurring", "周期账单", "周期性", "固定账单", "固定支出", "固定收入", "fixed expense", "fixed income", "每月自动", "自动扣款", "bil berulang", "subscription detector"]):
        amt = _extract_first_amount(msg)
        is_add_recurring = bool(amt is not None and any(k in lower for k in ["add", "set", "create", "schedule", "添加", "新增", "设置", "建一个", "每月", "每周", "每年", "tambah", "tetapkan"]))
        if is_add_recurring:
            entry_type = "income" if any(k in lower for k in ["income", "salary", "收入", "薪水", "工资", "pendapatan", "gaji"]) else "expense"
            freq = (
                "yearly" if any(k in lower for k in ["yearly", "annual", "每年", "tahunan"])
                else "weekly" if any(k in lower for k in ["weekly", "每周", "mingguan"])
                else "daily" if any(k in lower for k in ["daily", "每天", "harian"])
                else "monthly"
            )
            rule_name = re.sub(r"(?i)(?:add|set|create|schedule|recurring|fixed|expense|income|bill|monthly|weekly|yearly|rm|myr|usd|sgd|添加|新增|设置|每月|固定支出|固定收入|周期账单|周期性|tambah|bil\s+berulang|\d+(?:\.\d+)?)", " ", msg)
            rule_name = re.sub(r"\s+", " ", rule_name).strip(" ,.，。:：-") or ("Monthly Salary" if entry_type == "income" else "Recurring Bill")
            planned_call = (
                "recurring_bill_add",
                {
                    "rule_name": rule_name[:80],
                    "entry_type": entry_type,
                    "amount": amt,
                    "category": infer_income_category(msg) if entry_type == "income" else infer_expense_category(msg),
                    "payment_method": infer_payment_method(msg, fallback_pay),
                    "frequency": freq,
                    "next_run_date": extract_date_from_text(msg),
                    "currency": str(user_context.get("currency") or "MYR").upper(),
                },
            )
        else:
            planned_call = ("recurring_bills_review", {"status": "all"})

    # C3. Group Trips & Smart Debt Simplification Review（新模块）
    elif any(k in lower for k in ["group trip", "group trips", "群组", "旅行分账", "旅行账单", "多人群账", "债务简化", "清账", "kumpulan", "percutian"]):
        planned_call = ("group_trips_review", {})

    # C4. Malaysia LHDN Tax & Reports Summary（新模块）
    elif any(k in lower for k in ["lhdn", "扣税", "税务", "报税", "减免", "tax relief", "tax summary", "tax report", "cukai", "pelepasan"]):
        y_match = re.search(r"\b(20\d{2})\b", msg)
        planned_call = ("tax_report_summary", {"year": y_match.group(1) if y_match else ""})

    # C5. Subscription Plans Analysis
    elif any(k in lower for k in ["subscription plan", "plans", "套餐", "订阅方案", "哪个套餐", "升级套餐", "ai额度", "ai quota", "pelan", "langganan"]):
        planned_call = ("subscription_plans_analysis", {})

    # C6. Notification Review Message
    elif any(k in lower for k in ["notification", "通知", "提醒消息", "逾期", "overdue", "未读消息", "谁还没还钱", "notifikasi", "tertunggak"]):
        planned_call = ("notification_review_message", {"limit": 10})

    # C7. Transaction Review
    elif any(k in lower for k in ["transaction", "交易记录", "收据记录", "receipts", "付款记录", "订阅收据", "transaksi"]):
        planned_call = ("transaction_review", {"limit": 10})

    # C8. Profile Edit & Update
    elif any(
        k in lower
        for k in [
            "profile", "profil", "个人资料", "修改我的姓名", "修改我的手机号", "修改我的邮箱", "改货币",
            "preferred currency", "update my phone", "update my name", "update my email", "change my currency", "kemaskini profil",
        ]
    ):
        args: Dict[str, Any] = {}
        phone_m = re.search(r"(\+?\d[\d\s\-]{7,18})", msg)
        if phone_m:
            args["phone"] = phone_m.group(1).strip()
        email_m = re.search(r"([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,})", msg)
        if email_m:
            args["email"] = email_m.group(1).strip()
        cur_m = re.search(r"\b(MYR|USD|SGD)\b", msg, re.I)
        if cur_m:
            args["currency"] = cur_m.group(1).upper()
        name_m = re.search(r"(?:姓名|名字|full\s*name|name|nama)\s*(?:改成|改为|更新为|to|is|=|:|kepada)?\s*([A-Za-z\u4e00-\u9fff][A-Za-z0-9\u4e00-\u9fff\s]{1,30})", msg, re.I)
        if name_m:
            args["fullName"] = name_m.group(1).strip()
        if args:
            planned_call = ("profile_edit_update", args)

    # C9. Payment Cards (精准消歧，不会把“用 Visa 买午餐 RM 25”误判为管卡)
    elif _is_payment_card_management(msg, lower):
        last4_m = re.search(r"(?:尾号|后四位|ending\s+in|last\s*4\s*:?\s*|akhir\s*)(\d{4})\b", msg, re.I)
        card_num_m = re.search(r"\b(\d{4}[\s\-]?\d{4}[\s\-]?\d{4}[\s\-]?\d{3,7})\b", msg)
        exp_m = re.search(r"\b(0[1-9]|1[0-2])/\d{2}\b", msg)
        cvv_m = re.search(r"(?:cvv|cvc)\s*[:：]?\s*(\d{3,4})\b", msg, re.I)
        holder_m = re.search(r"(?:持卡人|name|under|holder|pemegang)\s*[:：]?\s*([A-Za-z\u4e00-\u9fff][A-Za-z\u4e00-\u9fff\s]{1,30})", msg, re.I)

        if any(k in lower for k in ["delete", "remove", "padam", "buang", "删", "移除"]):
            planned_call = (
                "payment_card_delete",
                {
                    "cardLast4": last4_m.group(1) if last4_m else "",
                    "confirmed": _is_explicit_delete_confirmation(lower),
                },
            )
        elif any(k in lower for k in ["edit", "update", "kemaskini", "sunting", "改", "修改", "更新", "设为默认", "set default"]):
            args = {}
            if last4_m:
                args["cardLast4"] = last4_m.group(1)
            if exp_m:
                args["expiryDate"] = exp_m.group(0)
            if holder_m:
                args["cardholderName"] = holder_m.group(1).strip()
            if any(k in lower for k in ["默认", "default", "lalai"]):
                args["isDefault"] = True
            planned_call = ("payment_card_edit", args)
        elif any(k in lower for k in ["add", "tambah", "simpan", "新增", "添加", "绑定", "保存", "save"]):
            planned_call = (
                "payment_card_add",
                {
                    "cardholderName": holder_m.group(1).strip() if holder_m else user_name,
                    "cardNumber": re.sub(r"\D", "", card_num_m.group(1)) if card_num_m else "",
                    "expiryDate": exp_m.group(0) if exp_m else "",
                    "cvv": cvv_m.group(1) if cvv_m else "",
                    "isDefault": any(k in lower for k in ["默认", "default", "lalai"]),
                    "autoRenewConsent": True,
                },
            )

    # C10. Tag Friend (Friend Splits & Tags，使用词边界匹配 aa/tag，避免误命中 perbelanjaan 等含 aa 的马来词)
    elif any(k in lower for k in ["tag friend", "分账", "split", "aa制", "aa分账", "标记好友", "让好友付", "标记给", "bahagi bil"]) or bool(
        re.search(r"\b(?:tag|aa)\b", lower)
    ):
        friend_m = re.search(
            r"(?:tag(?:\s+friend)?|给好友|标记好友|标记给|分给|with\s+friend|with|bersama\s+rakan|bersama)\s*[:：]?\s*([A-Za-z\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff\s]{1,28})",
            msg,
            re.I,
        )
        friend_name = friend_m.group(1).strip() if friend_m else ""
        friend_name = re.split(r"(?:分账|付|pay|for|on|untuk|的|，|,)", friend_name)[0].strip()
        exp_m = re.search(r"(?:把|for|on|untuk)\s+([A-Za-z0-9\u4e00-\u9fff\s]{2,35}?)(?:那笔|这笔|支出|晚餐|午餐|账单|expense|bill|tag|分账|with)", msg, re.I)
        split_mode = "items" if any(k in lower for k in ["item", "部分", "单品", "单项", "items line"]) else "full"
        planned_call = (
            "tag_friend",
            {
                "friend_name": friend_name,
                "expense_match": exp_m.group(1).strip() if exp_m else "",
                "split_mode": split_mode,
                "payment_method": infer_payment_method(msg, default_method="duitnow"),
            },
        )

    # C11. Friend Records (add / edit / delete)
    elif any(k in lower for k in ["friend record", "好友记录", "好友", "friend", "rekod rakan", "rakan", "kawan"]):
        name_m = re.search(
            r"(?:叫|名为|好友|friend(?:\s+record)?|rakan|kawan)\s*[:：]?\s*([A-Za-z\u4e00-\u9fff][A-Za-z0-9\u4e00-\u9fff\s]{1,25})",
            msg,
            re.I,
        )
        raw_friend = name_m.group(1).strip() if name_m else ""
        raw_friend = re.split(r"(?:，|,|分类|状态|category|status|kategori|改为|改成|to\b|的)", raw_friend)[0].strip()

        cat = "friend"
        for c in ["colleague", "family", "roommate", "business", "other", "friend"]:
            if c in lower:
                cat = c
                break
        if "同事" in lower or "sekerja" in lower:
            cat = "colleague"
        elif "家人" in lower or "keluarga" in lower:
            cat = "family"
        elif "室友" in lower or "sebilik" in lower:
            cat = "roommate"
        elif "商业" in lower or "客户" in lower or "perniagaan" in lower:
            cat = "business"

        status = "active"
        if "inactive" in lower or "停用" in lower or "tidak aktif" in lower:
            status = "inactive"
        elif "pending" in lower or "待确认" in lower or "menunggu" in lower:
            status = "pending"

        email_m = re.search(r"([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,})", msg)
        phone_m = re.search(r"(\+?\d[\d\s\-]{7,18})", msg)

        if any(k in lower for k in ["delete", "remove", "padam", "buang", "删", "移除"]):
            planned_call = (
                "friend_delete",
                {"match_name": raw_friend, "confirmed": _is_explicit_delete_confirmation(lower)},
            )
        elif any(k in lower for k in ["edit", "update", "kemaskini", "sunting", "改", "修改", "更新"]):
            planned_call = (
                "friend_edit",
                {
                    "match_name": raw_friend,
                    "friend_name": raw_friend or None,
                    "category": cat,
                    "status": status,
                    "email": email_m.group(1) if email_m else None,
                    "phone": phone_m.group(1).strip() if phone_m else None,
                },
            )
        elif any(k in lower for k in ["add", "create", "tambah", "新增", "添加", "加一个", "记录"]):
            planned_call = (
                "friend_add",
                {
                    "friend_name": raw_friend or "new friend",
                    "category": cat,
                    "status": status,
                    "email": email_m.group(1) if email_m else "",
                    "phone": phone_m.group(1).strip() if phone_m else "",
                },
            )

    # C12. Income (add / edit / delete / view，支持相对日期与三语)
    elif any(k in lower for k in ["income", "pendapatan", "gaji", "jualan", "收入", "工资", "薪水", "销售进账", "进账"]):
        if any(k in lower for k in ["delete", "remove", "padam", "buang", "删", "移除"]):
            kw_m = re.search(r"(?:删掉|删除|delete|remove|padam)\s*(?:那笔|这笔|收入|income|pendapatan)?\s*([A-Za-z0-9\u4e00-\u9fff\s]{2,30})", msg, re.I)
            planned_call = (
                "income_delete",
                {
                    "match_name": kw_m.group(1).strip() if kw_m else "",
                    "confirmed": _is_explicit_delete_confirmation(lower),
                },
            )
        elif any(k in lower for k in ["edit", "update", "kemaskini", "sunting", "改", "修改", "更新"]):
            amt = _extract_first_amount(msg)
            kw_m = re.search(r"(?:把|edit|update|kemaskini)\s*([A-Za-z0-9\u4e00-\u9fff\s]{2,30}?)(?:那笔|这笔|收入|income|pendapatan|金额|to|改成|kepada)", msg, re.I)
            planned_call = (
                "income_edit",
                {"match_name": kw_m.group(1).strip() if kw_m else "", "total_amount": amt},
            )
        elif (
            any(k in lower for k in ["show", "view", "list", "check", "review", "semak", "lihat", "查看", "查一下", "看看"])
            and _extract_first_amount(msg) is None
        ):
            planned_call = ("income_view", {"limit": 10})
        elif any(k in lower for k in ["add", "create", "log", "save", "tambah", "新增", "添加", "加一笔", "加进", "存入"]) or (
            any(k in lower for k in ["record", "rekod", "记录"]) and _extract_first_amount(msg) is not None
        ):
            amt = _extract_first_amount(msg) or 0.0
            ref_m = re.search(r"(?:ref|reference|rujukan|参考号|单号)\s*[:：]?\s*([A-Za-z0-9\-_]+)", msg, re.I)
            name_clean = re.sub(
                r"(?:帮我|请|昨天|昨日|前天|今天|新增|添加|加一笔|记录|存入|收入|income|pendapatan|table|add|record|save|tambah|rekod|yesterday|semalam|ref\S*|reference\S*|参考号\S*|分类\S*|category\S*|(?:rm|myr|usd|sgd|\$)\s*\d+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?\s*(?:元|块|rm))",
                " ",
                msg,
                flags=re.I,
            )
            name_clean = re.sub(r"\s+", " ", name_clean).strip(" :：,，。!！") or "recorded income"
            planned_call = (
                "income_add",
                {
                    "income_name": name_clean.lower(),
                    "category": infer_income_category(msg),
                    "reference": ref_m.group(1).lower() if ref_m else "",
                    "date": extract_date_from_text(msg),
                    "time": datetime.now().strftime("%H:%M:%S"),
                    "total_amount": amt,
                    "notes": "added via ai assistant function calling",
                },
            )
        else:
            planned_call = ("income_view", {"limit": 10})

    # C13. Expense (add / edit / delete / view，支持三语、Manglish、相对日期与上下文批量提取)
    elif any(
        k in lower
        for k in [
            "expense", "perbelanjaan", "belanja", "支出", "花销", "消费", "开销", "花费", "买了", "买的", "花了", "记账", "记一笔", "入账",
            "午餐", "晚餐", "早餐", "咖啡", "奶茶", "打车", "超市", "买菜", "外卖",
            "makan", "tapau", "mamak", "kopi", "nasi", "lunch", "dinner", "breakfast", "coffee", "groceries", "grab",
        ]
    ):
        if any(k in lower for k in ["delete", "remove", "padam", "buang", "删", "移除"]):
            kw_m = re.search(
                r"(?:删掉|删除|delete|remove|padam)\s*(?:刚才|那笔|这笔|支出|消费|expense|perbelanjaan|rekod)?\s*([A-Za-z0-9\u4e00-\u9fff\s]{2,30})",
                msg,
                re.I,
            )
            match_name = kw_m.group(1).strip() if kw_m else ""
            match_name = re.sub(r"(?:那笔|这笔|的?支出|的?消费|记录|expense|perbelanjaan|record)", "", match_name, flags=re.I).strip()
            planned_call = (
                "expense_delete",
                {"match_name": match_name, "confirmed": _is_explicit_delete_confirmation(lower)},
            )
        elif any(k in lower for k in ["edit", "update", "kemaskini", "sunting", "改", "修改", "更新"]):
            amt = _extract_first_amount(msg)
            kw_m = re.search(r"(?:把|edit|update|kemaskini)\s*([A-Za-z0-9\u4e00-\u9fff\s]{1,30}?)(?:那笔|这笔|的?支出|的?消费|expense|金额|价格|支付|改成|改为|to\b|kepada)", msg, re.I)
            args = {"match_name": kw_m.group(1).strip() if kw_m else ""}
            if amt is not None:
                args["total_price"] = amt
            if any(k in lower for k in ["cash", "tunai", "card", "duitnow", "bank", "e_wallet", "ewallet", "tng", "现金", "转账"]):
                args["payment_method"] = infer_payment_method(msg, default_method=fallback_pay)
            planned_call = ("expense_edit", args)
        elif any(
            k in lower
            for k in [
                "add", "save", "insert", "record", "log", "tambah", "rekod", "simpan", "bayar",
                "新增", "添加", "加进", "加一笔", "记一笔", "存入", "写入", "录进", "录入", "帮我记", "买了", "花了", "tapau",
            ]
        ) or _extract_first_amount(msg) is not None:
            extracted = extract_expenses_from_text(msg, fallback_payment_method=fallback_pay)
            if not extracted and history:
                for prev in reversed(history[-6:]):
                    found = extract_expenses_from_text(prev.get("content", ""), fallback_payment_method=fallback_pay)
                    if found:
                        extracted = found
                        break
            if extracted:
                planned_call = ("expense_add", {"expenses": extracted})
            else:
                reply = {
                    "zh": "我很乐意帮你写入 Expense 表哦 😊 请告诉我消费的项目名称和金额（例如：“昨天午餐 Sushi RM 45，咖啡 RM 12”），我马上一次性全部帮你存进去！",
                    "ms": "Saya sedia menambah ke jadual Perbelanjaan anda 😊 Sila nyatakan nama item dan amaun (contoh: 'Semalam makan tengah hari RM 18 dan kopi RM 8') dan saya terus rekodkan!",
                    "en": "I'd love to add that to your Expense table 😊 Just tell me the item name(s) and amount(s)—for example, 'Yesterday Lunch RM 35 and Coffee RM 12'—and I'll save them straight into PostgreSQL!",
                }[lang]
                return {"status": "reply", "reply": reply, "tool_calls": [], "blocked": False}
        else:
            planned_call = ("expense_view", {"limit": 10})

    # C14. Dashboard Analysis（或兜底查看财务状况）
    elif any(k in lower for k in ["dashboard", "papan pemuka", "仪表盘", "分析", "analisis", "财务状况", "现金流", "储蓄", "总结", "summary", "savings", "cash flow", "overview", "spending", "health"]):
        planned_call = ("dashboard_analysis", {})

    # C15. 上下文跟进：用户直接说“帮我把这些存进表格 / 帮我加进去”但没写 expense 字样，回溯历史检测是否有支出清单
    elif any(k in lower for k in ["加进去", "存进去", "全部加", "存入表", "save them", "add them", "add those", "insert them", "simpan semua"]) and history:
        for prev in reversed(history[-4:]):
            found = extract_expenses_from_text(prev.get("content", ""), fallback_payment_method=fallback_pay)
            if found:
                planned_call = ("expense_add", {"expenses": found})
                break

    # D. 如果命中了工具，进行严格的角色权限校验！
    if planned_call:
        tool_name, tool_args = planned_call
        if not is_tool_permitted(tool_name, allowed_pages, user_role):
            return {
                "status": "permission_denied",
                "reply": _permission_denied_reply(tool_name, user_context, lang),
                "tool_calls": [],
                "blocked": True,
                "denied_tool": tool_name,
            }
        return {
            "status": "tool_calls",
            "reply": "",
            "tool_calls": [{"name": tool_name, "arguments": tool_args}],
            "blocked": False,
        }

    # E. 系统知识库兜底准确回复（三语）
    kb_reply = find_knowledge_answer(msg, lang)
    if kb_reply:
        return {"status": "reply", "reply": kb_reply, "tool_calls": [], "blocked": False}

    # F. 温和的三语引导回复（不乱编答案）
    fallback_guide = {
        "zh": (
            f"我收到你的消息啦 {user_name} 😊 为了保证回答准确不乱猜，你可以直接告诉我更具体的操作哦，"
            "比如：“帮我分析仪表盘数据”、“把昨天午餐 RM 32 和咖啡 RM 14 加进 expense table”、“看看本月预算进度”、“查一下我的 LHDN 扣税汇总”或“查看最新通知”！"
        ),
        "ms": (
            f"Saya terima mesej anda {user_name} 😊 Untuk jawapan 100% tepat, beritahu saya tindakan yang anda mahu—"
            "contohnya: 'Analisis papan pemuka saya', 'Tambah makan tengah hari RM 18 dan kopi RM 7', 'Semak bajet bulanan saya', atau 'Ringkasan pelepasan cukai LHDN'!"
        ),
        "en": (
            f"Got it, {user_name} 😊 To make sure I give you 100% accurate help without guessing, "
            "let me know what you'd like me to do—like 'analyze my dashboard', 'add yesterday Lunch RM 32 and Coffee RM 14 to expenses', "
            "'check my monthly budgets', 'summarize my LHDN tax relief', or 'review my notifications'!"
        ),
    }[lang]
    return {"status": "reply", "reply": fallback_guide, "tool_calls": [], "blocked": False}


# 5. 根据 Node 后端执行真实 PostgreSQL 工具后的结果，生成温暖有感情且 100% 准确的三语回复
def compose_empathetic_tool_reply(
    user_message: str,
    tool_results: List[Dict[str, Any]],
    user_context: Dict[str, Any],
) -> str:
    memory = user_context.get("memory") or {}
    lang = detect_language(user_message, preferred_language=memory.get("preferred_language"))
    cur = user_context.get("currency", "MYR")
    parts: List[str] = []

    for item in tool_results:
        name = item.get("name", "")
        ok = bool(item.get("ok"))
        data = item.get("result") or {}
        err = item.get("error") or ""

        if not ok:
            if item.get("permissionDenied"):
                parts.append(_permission_denied_reply(name, user_context, lang))
            else:
                parts.append(
                    {
                        "zh": f"哎呀，刚才执行 `{name}` 时遇到一点小问题：{err}。你可以补充一点信息，我马上再帮你试一次 😊",
                        "ms": f"Maaf, terdapat sedikit masalah semasa menjalankan `{name}`: {err}. Berikan sedikit lagi maklumat dan saya cuba semula 😊",
                        "en": f"Oops, I ran into a small snag running `{name}`: {err}. Share a bit more detail and I'll happily try again 😊",
                    }[lang]
                )
            continue

        # 安全二次确认预览（删除类高风险操作保护）
        if data.get("requiresConfirmation"):
            preview = data.get("preview") or {}
            target_id = preview.get("id", "")
            label = str(preview.get("label", "record")).title()
            detail_bits = []
            if preview.get("date"):
                detail_bits.append(str(preview["date"]))
            if preview.get("amount") is not None:
                detail_bits.append(f"{cur} {float(preview['amount']):.2f}")
            detail_str = f"（{' · '.join(detail_bits)}）" if detail_bits else ""
            marker = f"[CONFIRM_DELETE:{name}:{target_id}]"
            parts.append(
                {
                    "zh": f"为了防止误删重要记录，我先为你核对一下目标 🛡️\n\n准备删除：**{label}** {detail_str}\n\n如果确认要删除这条记录，请回复 **「确认删除」**；如果想保留，请回复 **「取消」**。\n`{marker}`",
                    "ms": f"Untuk mengelakkan pemadaman tidak sengaja, sila semak rekod ini dahulu 🛡️\n\nAkan dipadam: **{label}** {detail_str}\n\nBalas **Sahkan Padam** untuk meneruskan, atau **Batal** untuk mengekalkan rekod.\n`{marker}`",
                    "en": f"Just to keep your records safe from accidental deletion, please confirm this match 🛡️\n\nTarget to delete: **{label}** {detail_str}\n\nReply **Confirm Delete** to proceed, or **Cancel** to keep it.\n`{marker}`",
                }[lang]
            )
            continue

        if name == "expense_add":
            created = data.get("expenses") or ([data["expense"]] if data.get("expense") else [])
            total_sum = sum(float(x.get("total_price", 0)) for x in created)
            lines = [
                f"• {x.get('date', '')} | {str(x.get('items_name', '')).title()} ({str(x.get('category', 'other')).title()}) — {cur} {float(x.get('total_price', 0)):.2f} [{str(x.get('payment_method', 'card')).title()}]"
                for x in created
            ]
            if lang == "zh":
                parts.append(
                    f"搞定啦！已经乖乖帮你把这 **{len(created)} 笔支出** 全部存入 PostgreSQL 的 Expense 表格里了 ✨（合计 **{cur} {total_sum:.2f}**）：\n"
                    + "\n".join(lines)
                    + "\n\n记账及时真是个超棒的习惯！如果需要把其中哪一笔标记给朋友分账，随时告诉我哦～"
                )
            elif lang == "ms":
                parts.append(
                    f"Siap! Saya telah menyimpan **{len(created)} rekod perbelanjaan** ke dalam PostgreSQL ✨ (Jumlah: **{cur} {total_sum:.2f}**):\n"
                    + "\n".join(lines)
                    + "\n\nTabiat merekod yang sangat bagus! Beritahu saya jika mahu membahagi mana-mana bil bersama rakan."
                )
            else:
                parts.append(
                    f"All set! I've saved **{len(created)} expense record(s)** straight into your PostgreSQL Expense table ✨ (Total: **{cur} {total_sum:.2f}**):\n"
                    + "\n".join(lines)
                    + "\n\nLove how organized you are! Let me know if you'd like to split any of these with a friend."
                )

        elif name == "expense_view":
            rows = data.get("expenses") or []
            total_count = data.get("total", len(rows))
            if not rows:
                parts.append(
                    {
                        "zh": "我帮你查过 Expense 表格啦，目前还没有符合条件的支出记录哦～需要我直接帮你记第一笔吗？",
                        "ms": "Saya telah menyemak jadual Perbelanjaan anda dan tiada rekod sepadan buat masa ini. Mahu saya rekodkan satu?",
                        "en": "I checked your Expense table and there aren't any matching records yet—want me to log one for you?",
                    }[lang]
                )
            else:
                lines = [
                    f"• {x.get('date', '')} | {str(x.get('items_name', '')).title()} ({str(x.get('category', '')).title()}) — **{cur} {float(x.get('total_price', 0)):.2f}** [{str(x.get('payment_method', '')).title()}]"
                    for x in rows[:8]
                ]
                total_shown = sum(float(x.get("total_price", 0)) for x in rows)
                header = {
                    "zh": f"帮你从数据库里查到 **{total_count} 笔支出**，最近 {len(rows[:8])} 笔明细如下（当前列表合计 **{cur} {total_shown:.2f}**）：\n",
                    "ms": f"Berikut ialah perbelanjaan terkini anda dari PostgreSQL (**{total_count}** rekod, memaparkan **{len(rows[:8])}** berjumlah **{cur} {total_shown:.2f}**):\n",
                    "en": f"Here are your latest expenses from PostgreSQL (**{total_count}** total, showing **{len(rows[:8])}** totaling **{cur} {total_shown:.2f}**):\n",
                }[lang]
                parts.append(header + "\n".join(lines))

        elif name == "expense_edit":
            exp = data.get("expense") or {}
            parts.append(
                {
                    "zh": f"修改完成啦！支出 **{str(exp.get('items_name', '')).title()}** 已更新为 **{cur} {float(exp.get('total_price', 0)):.2f}**（支付方式：{str(exp.get('payment_method', '')).title()}），数据库已经实时同步 ✅",
                    "ms": f"Berjaya dikemas kini! Perbelanjaan **{str(exp.get('items_name', '')).title()}** kini **{cur} {float(exp.get('total_price', 0)):.2f}** ({str(exp.get('payment_method', '')).title()}) ✅",
                    "en": f"Updated smoothly! **{str(exp.get('items_name', '')).title()}** is now **{cur} {float(exp.get('total_price', 0)):.2f}** ({str(exp.get('payment_method', '')).title()}) in PostgreSQL ✅",
                }[lang]
            )

        elif name == "expense_delete":
            dname = str(data.get("deletedName", "")).title()
            parts.append(
                {
                    "zh": f"已经帮你从 Expense 表格中安全删除支出记录：**{dname}** 🗑️ 报表统计也会随之自动刷新哦。",
                    "ms": f"Rekod perbelanjaan **{dname}** telah berjaya dipadam dari PostgreSQL 🗑️",
                    "en": f"Done—I've removed **{dname}** from your Expense table 🗑️ Your dashboard totals will reflect this right away.",
                }[lang]
            )

        elif name == "income_add":
            inc = data.get("income") or {}
            parts.append(
                {
                    "zh": f"太棒了，恭喜进账！🎉 已经把收入 **{str(inc.get('income_name', '')).title()}**（分类：{str(inc.get('category', '')).title()}，金额：**{cur} {float(inc.get('total_amount', 0)):.2f}**）存入 Income Records 表格啦！",
                    "ms": f"Tahniah atas pendapatan baharu! 🎉 **{str(inc.get('income_name', '')).title()}** ({str(inc.get('category', '')).title()}) berjumlah **{cur} {float(inc.get('total_amount', 0)):.2f}** telah disimpan!",
                    "en": f"Awesome news—congrats on the inflow! 🎉 I've recorded **{str(inc.get('income_name', '')).title()}** ({str(inc.get('category', '')).title()}) for **{cur} {float(inc.get('total_amount', 0)):.2f}** in Income Records!",
                }[lang]
            )

        elif name == "income_view":
            rows = data.get("incomes") or []
            if not rows:
                parts.append(
                    {
                        "zh": "目前数据库里还没有符合条件的收入记录哦，要我现在帮你录一笔吗？",
                        "ms": "Tiada rekod pendapatan sepadan buat masa ini—mahu saya tambah satu?",
                        "en": "No matching income records found yet—would you like me to add one?",
                    }[lang]
                )
            else:
                lines = [
                    f"• {x.get('date', '')} | {str(x.get('income_name', '')).title()} ({str(x.get('category', '')).title()}) — **{cur} {float(x.get('total_amount', 0)):.2f}**"
                    for x in rows[:8]
                ]
                header = {
                    "zh": "这是你最新的收入记录（实时读取自数据库）：\n",
                    "ms": "Berikut ialah rekod pendapatan terkini anda dari PostgreSQL:\n",
                    "en": "Here are your latest income records from PostgreSQL:\n",
                }[lang]
                parts.append(header + "\n".join(lines))

        elif name == "income_edit":
            inc = data.get("income") or {}
            parts.append(
                {
                    "zh": f"收入记录 **{str(inc.get('income_name', '')).title()}** 已更新为 **{cur} {float(inc.get('total_amount', 0)):.2f}** ✅",
                    "ms": f"Rekod pendapatan **{str(inc.get('income_name', '')).title()}** dikemas kini kepada **{cur} {float(inc.get('total_amount', 0)):.2f}** ✅",
                    "en": f"Income record **{str(inc.get('income_name', '')).title()}** has been updated to **{cur} {float(inc.get('total_amount', 0)):.2f}** ✅",
                }[lang]
            )

        elif name == "income_delete":
            dname = str(data.get("deletedName", "")).title()
            parts.append(
                {
                    "zh": f"已经帮你删除收入记录：**{dname}** 🗑️",
                    "ms": f"Rekod pendapatan **{dname}** telah dipadam 🗑️",
                    "en": f"Deleted income record **{dname}** 🗑️",
                }[lang]
            )

        elif name == "dashboard_analysis":
            kpis = data.get("kpis") or {}
            inc = float(kpis.get("totalIncome", 0))
            exp = float(kpis.get("totalExpense", 0))
            net = float(kpis.get("netCashFlow", 0))
            rate = float(kpis.get("savingsRate", 0))
            unpaid_cnt = int(kpis.get("pendingSplitsCount", 0))
            unpaid_amt = float(kpis.get("pendingSplitsAmount", 0))
            overdue_cnt = int(kpis.get("overdueSplitsCount", 0))
            cats = data.get("categoryBreakdown") or []
            top_cat = str(cats[0].get("category", "none")).title() if cats else "None"

            if lang == "zh":
                mood = "整体现金流非常健康，继续保持这份节奏就很棒啦 💪" if net >= 0 else "目前支出稍微高于收入了，别担心，我们一起稍微收紧一下大头开销很快就能拉回来 💛"
                overdue_note = f"另外温馨提醒：有 **{overdue_cnt} 笔**好友分账已经超过 7 天未结算，记得去 Notifications 红框专区看看哦！" if overdue_cnt > 0 else "目前没有超过 7 天的逾期分账，账目很清爽！"
                parts.append(
                    f"我刚帮你核对了实时 Dashboard 数据库数据，来一起看看吧 📊\n\n"
                    f"• 总收入：**{cur} {inc:,.2f}**\n"
                    f"• 总支出：**{cur} {exp:,.2f}**（占比最高分类：{top_cat}）\n"
                    f"• 净现金流：**{cur} {net:,.2f}**（储蓄率 **{rate}%**）\n"
                    f"• 待结算好友分账：**{unpaid_cnt} 笔**（合计 {cur} {unpaid_amt:,.2f}）\n\n"
                    f"{mood} {overdue_note}"
                )
            elif lang == "ms":
                mood = "Aliran tunai anda sangat sihat—teruskan rentak hebat ini 💪" if net >= 0 else "Perbelanjaan sedikit melebihi pendapatan buat masa ini—jangan risau, kawal kategori terbesar untuk kembali seimbang 💛"
                parts.append(
                    f"Saya telah menyemak data Dashboard PostgreSQL masa nyata anda 📊\n\n"
                    f"• Jumlah Pendapatan: **{cur} {inc:,.2f}**\n"
                    f"• Jumlah Perbelanjaan: **{cur} {exp:,.2f}** (Kategori tertinggi: {top_cat})\n"
                    f"• Aliran Tunai Bersih: **{cur} {net:,.2f}** (Kadar simpanan **{rate}%**)\n"
                    f"• Bahagi Bil Belum Dibayar: **{unpaid_cnt}** ({cur} {unpaid_amt:,.2f})\n\n"
                    f"{mood}"
                )
            else:
                mood = "Your cash flow looks super healthy—keep up the great momentum 💪" if net >= 0 else "Spending is slightly ahead of income right now, and that's totally fixable—trimming the top category will turn it right around 💛"
                overdue_note = f"Heads up: **{overdue_cnt}** friend split(s) are past 7 days unpaid—worth a quick check in your red-bordered Notifications alert!" if overdue_cnt > 0 else "No 7-day overdue splits right now—everything looks clean!"
                parts.append(
                    f"I just checked your live Dashboard numbers from PostgreSQL 📊\n\n"
                    f"• Total Income: **{cur} {inc:,.2f}**\n"
                    f"• Total Expense: **{cur} {exp:,.2f}** (Top category: {top_cat})\n"
                    f"• Net Cash Flow: **{cur} {net:,.2f}** (**{rate}%** savings rate)\n"
                    f"• Unpaid Friend Splits: **{unpaid_cnt}** ({cur} {unpaid_amt:,.2f})\n\n"
                    f"{mood} {overdue_note}"
                )

        elif name == "budget_set":
            b = data.get("budget") or data
            cat = str(b.get("category", "other")).title()
            lim = float(b.get("monthly_limit", 0))
            month = b.get("budget_month", "")
            pct = b.get("alert_threshold_pct", 80)
            parts.append(
                {
                    "zh": f"已为你设置好 **{month or '本月'}** 的 **{cat}** 月度预算 🎯：上限 **{cur} {lim:,.2f}**，达到 **{pct}%** 时会自动提醒你，消费更有底气！",
                    "ms": f"Bajet bulanan **{cat}** untuk **{month or 'bulan ini'}** telah ditetapkan 🎯: had **{cur} {lim:,.2f}** dengan amaran pada **{pct}%**!",
                    "en": f"All set! Your **{cat}** monthly budget for **{month or 'this month'}** is now **{cur} {lim:,.2f}** with an automatic pace alert at **{pct}%** 🎯",
                }[lang]
            )

        elif name == "budgets_review":
            month = data.get("budget_month", "")
            items = data.get("budgets") or []
            summary = data.get("summary") or {}
            if not items:
                parts.append(
                    {
                        "zh": f"我查看了 **{month}** 的月度预算，目前还没有设置分类预算哦～你可以前往 **Budgets & Alerts** 页面设置每月消费上限，系统会自动帮你预测月底是否超支！",
                        "ms": f"Saya menyemak bajet **{month}** anda dan belum ada bajet ditetapkan lagi. Anda boleh menetapkan had bulanan di halaman **Budgets & Alerts**!",
                        "en": f"I checked your budgets for **{month}**, and none are set yet. Head over to **Budgets & Alerts** to add monthly limits and unlock automatic pace warnings!",
                    }[lang]
                )
            else:
                lines = [
                    f"• **{str(b.get('category', '')).title()}**: {cur} {float(b.get('spent_amount', 0)):,.2f} / {cur} {float(b.get('monthly_limit', 0)):,.2f} (**{b.get('used_pct', 0)}%**, {b.get('pace_status', 'on_track')}, safe/day: {cur} {float(b.get('daily_safe_spend', 0)):,.2f})"
                    for b in items[:8]
                ]
                header = {
                    "zh": f"帮你查了 **{month}** 的实时月度预算进度 🎯（总计已用 **{summary.get('overall_used_pct', 0)}%**，预警数：**{summary.get('alerts_count', 0)}**）：\n",
                    "ms": f"Berikut ialah kemajuan bajet bulanan **{month}** anda 🎯 (Digunakan **{summary.get('overall_used_pct', 0)}%**, Amaran: **{summary.get('alerts_count', 0)}**):\n",
                    "en": f"Here's your live **{month}** monthly budget progress 🎯 (Overall used: **{summary.get('overall_used_pct', 0)}%**, Alerts: **{summary.get('alerts_count', 0)}**):\n",
                }[lang]
                parts.append(header + "\n".join(lines))

        elif name == "recurring_bill_add":
            r = data.get("rule") or data
            rname = str(r.get("rule_name", "Recurring Rule")).title()
            rtype = "Fixed Income" if str(r.get("entry_type", "")).lower() == "income" else "Fixed Expense"
            ramt = float(r.get("amount", 0))
            rfreq = r.get("frequency", "monthly")
            rnext = r.get("next_run_date", "")
            parts.append(
                {
                    "zh": f"已为你创建周期性规则 🔁：**{rname}**（{rtype}，{rfreq}），金额 **{r.get('currency', cur)} {ramt:,.2f}**，下次入账日 **{rnext}**！",
                    "ms": f"Peraturan berulang berjaya ditambah 🔁: **{rname}** ({rtype}, {rfreq}) sebanyak **{r.get('currency', cur)} {ramt:,.2f}**, tarikh seterusnya **{rnext}**!",
                    "en": f"Recurring rule created 🔁: **{rname}** ({rtype}, {rfreq}) for **{r.get('currency', cur)} {ramt:,.2f}**, next scheduled on **{rnext}**!",
                }[lang]
            )

        elif name == "recurring_bills_review":
            rules = data.get("rules") or []
            cands = data.get("candidates") or []
            if not rules and not cands:
                parts.append(
                    {
                        "zh": "目前还没有配置周期性固定账单，也没有检测到重复订阅哦～可以在 **Recurring Bills** 页面随时添加房租、水电或固定收入规则。",
                        "ms": "Tiada peraturan bil berulang aktif atau calon langganan dikesan buat masa ini. Anda boleh menambahnya di halaman **Recurring Bills**.",
                        "en": "You don't have any active recurring rules or detected subscriptions yet—you can add fixed bills or income anytime on **Recurring Bills**.",
                    }[lang]
                )
            else:
                lines = [
                    f"• **{str(r.get('rule_name', '')).title()}** ({r.get('entry_type')}, {r.get('frequency')}) — {r.get('currency', cur)} {float(r.get('amount', 0)):,.2f} | Next: **{r.get('next_run_date')}** [{r.get('status')}]"
                    for r in rules[:8]
                ]
                cand_note = ""
                if cands:
                    cand_names = ", ".join(str(c.get("rule_name", "")).title() for c in cands[:4])
                    cand_note = {
                        "zh": f"\n\n💡 系统还从你的历史消费里自动发现了 **{len(cands)} 个**疑似周期订阅（如 {cand_names}），可在 Recurring Bills 一键转为自动规则！",
                        "ms": f"\n\n💡 Pengesan pintar juga menemui **{len(cands)}** calon langganan berulang ({cand_names}) daripada sejarah anda!",
                        "en": f"\n\n💡 Our Subscription Detector also spotted **{len(cands)}** repeated merchant(s) ({cand_names}) you can convert in one click!",
                    }[lang]
                header = {
                    "zh": f"帮你整理好了周期性账单规则 🔁（共 **{len(rules)}** 条）：\n",
                    "ms": f"Berikut ialah senarai bil berulang anda 🔁 (**{len(rules)}** peraturan):\n",
                    "en": f"Here are your recurring bill rules 🔁 (**{len(rules)}** total):\n",
                }[lang]
                parts.append((header + ("\n".join(lines) if lines else "• None active yet")) + cand_note)

        elif name == "group_trips_review":
            groups = data.get("groups") or []
            if not groups:
                parts.append(
                    {
                        "zh": "目前还没有创建群组旅行账本哦～下次和朋友出游或聚餐时，可以在 **Group Trips** 创建群组，系统会自动算出最少笔数的清账方案！",
                        "ms": "Anda belum mempunyai kumpulan percutian lagi. Cipta satu di halaman **Group Trips** untuk pembahagian bil pintar!",
                        "en": "You don't have any Group Trips yet—create one on **Group Trips** next time you travel with friends for automatic Smart Debt Simplification!",
                    }[lang]
                )
            else:
                lines = []
                for g in groups[:5]:
                    transfers = g.get("simplified_transfers") or g.get("suggested_transfers") or []
                    t_summary = (
                        "; ".join(f"{t.get('from_name')} → {t.get('to_name')}: {g.get('currency', cur)} {float(t.get('amount', 0)):,.2f}" for t in transfers[:3])
                        if transfers
                        else "All settled ✅"
                    )
                    lines.append(
                        f"• **{g.get('group_name')}** ({len(g.get('members') or [])} members, {len(g.get('expenses') or [])} expenses) — {t_summary}"
                    )
                header = {
                    "zh": f"帮你查了全部群组旅行分账与最优清账建议 ✈️（共 **{len(groups)}** 个群组）：\n",
                    "ms": f"Berikut ialah ringkasan kumpulan percutian dan cadangan penyelesaian hutang anda ✈️ (**{len(groups)}** kumpulan):\n",
                    "en": f"Here are your Group Trips & Smart Debt Simplification summaries ✈️ (**{len(groups)}** group(s)):\n",
                }[lang]
                parts.append(header + "\n".join(lines))

        elif name == "tax_report_summary":
            yr = data.get("year", "")
            totals = data.get("totals") or {}
            breakdown = [c for c in (data.get("lhdn_breakdown") or []) if float(c.get("spent_myr", 0)) > 0]
            lines = [
                f"• **{c.get('label', c.get('key'))}**: Spent MYR {float(c.get('spent_myr', 0)):,.2f} | Claimable **MYR {float(c.get('claimable_myr', 0)):,.2f}** / Cap MYR {float(c.get('annual_cap_myr', 0)):,.2f} ({c.get('utilization_pct', 0)}%)"
                for c in breakdown[:6]
            ]
            if lang == "zh":
                body = (
                    f"帮你核对了 **{yr} 年**马来西亚 LHDN 扣税与年度财务汇总 🧾：\n\n"
                    f"• 年度总收入：**MYR {float(totals.get('total_income_myr', 0)):,.2f}**\n"
                    f"• 年度总支出：**MYR {float(totals.get('total_expense_myr', 0)):,.2f}**\n"
                    f"• 已标记扣税收据：**{totals.get('tagged_receipts_count', 0)} 笔**\n"
                    f"• 当前可申报 LHDN 减免总额：**MYR {float(totals.get('total_claimable_relief_myr', 0)):,.2f}**（预估节税约 MYR {float(totals.get('estimated_tax_savings_myr', 0)):,.2f}）"
                )
                if lines:
                    body += "\n\n已使用的扣税项目：\n" + "\n".join(lines)
                body += "\n\n你可以随时在 **Tax & Reports** 页面一键导出完整 Excel (.xlsx) 或税务 PDF 报表！"
                parts.append(body)
            elif lang == "ms":
                body = (
                    f"Berikut ialah ringkasan cukai LHDN Malaysia & kewangan tahun **{yr}** anda 🧾:\n\n"
                    f"• Jumlah Pendapatan: **MYR {float(totals.get('total_income_myr', 0)):,.2f}**\n"
                    f"• Jumlah Perbelanjaan: **MYR {float(totals.get('total_expense_myr', 0)):,.2f}**\n"
                    f"• Resit Bertanda Pelepasan: **{totals.get('tagged_receipts_count', 0)}**\n"
                    f"• Jumlah Pelepasan Boleh Dituntut: **MYR {float(totals.get('total_claimable_relief_myr', 0)):,.2f}**"
                )
                if lines:
                    body += "\n\nKategori digunakan:\n" + "\n".join(lines)
                parts.append(body)
            else:
                body = (
                    f"Here's your **{yr}** Malaysia LHDN Tax Relief & Annual Summary 🧾:\n\n"
                    f"• Annual Income: **MYR {float(totals.get('total_income_myr', 0)):,.2f}**\n"
                    f"• Annual Expense: **MYR {float(totals.get('total_expense_myr', 0)):,.2f}**\n"
                    f"• Tax-Tagged Receipts: **{totals.get('tagged_receipts_count', 0)}**\n"
                    f"• Claimable LHDN Relief: **MYR {float(totals.get('total_claimable_relief_myr', 0)):,.2f}** (Est. tax savings ~MYR {float(totals.get('estimated_tax_savings_myr', 0)):,.2f})"
                )
                if lines:
                    body += "\n\nActive Relief Categories:\n" + "\n".join(lines)
                body += "\n\nYou can export the full multi-sheet Excel (.xlsx) or Tax PDF anytime from **Tax & Reports**!"
                parts.append(body)

        elif name == "tag_friend":
            sp = data.get("split") or {}
            parts.append(
                {
                    "zh": f"分账标记成功啦！🤝 已经把 **{str(sp.get('items_name', '')).title()}**（金额 **{cur} {float(sp.get('total_price', 0)):.2f}**，模式：{sp.get('split_mode', 'full')}）标记给好友 **{str(sp.get('friend_name', '')).title()}**，系统也同步发送通知提醒对方了哦！",
                    "ms": f"Berjaya ditandakan! 🤝 **{str(sp.get('items_name', '')).title()}** (**{cur} {float(sp.get('total_price', 0)):.2f}**) kini dibahagikan kepada **{str(sp.get('friend_name', '')).title()}** berserta notifikasi!",
                    "en": f"Tagged and saved! 🤝 **{str(sp.get('items_name', '')).title()}** (**{cur} {float(sp.get('total_price', 0)):.2f}**, mode: {sp.get('split_mode', 'full')}) is now assigned to **{str(sp.get('friend_name', '')).title()}**, and their notification has been sent!",
                }[lang]
            )

        elif name in ("friend_add", "friend_edit", "friend_delete"):
            fr = data.get("friend") or {}
            if name == "friend_add":
                parts.append(
                    {
                        "zh": f"已把好友 **{str(fr.get('friend_name', '')).title()}**（分类：{str(fr.get('category', '')).title()}，状态：{str(fr.get('status', '')).title()}）加入 Friend Records ✅",
                        "ms": f"Rakan **{str(fr.get('friend_name', '')).title()}** ({str(fr.get('category', '')).title()}) telah ditambah ke Friend Records ✅",
                        "en": f"Added **{str(fr.get('friend_name', '')).title()}** ({str(fr.get('category', '')).title()} · {str(fr.get('status', '')).title()}) to Friend Records with timestamp ✅",
                    }[lang]
                )
            elif name == "friend_edit":
                parts.append(
                    {
                        "zh": f"好友记录 **{str(fr.get('friend_name', '')).title()}** 更新成功 ✅",
                        "ms": f"Rekod rakan **{str(fr.get('friend_name', '')).title()}** berjaya dikemas kini ✅",
                        "en": f"Updated friend **{str(fr.get('friend_name', '')).title()}** ({str(fr.get('category', '')).title()} · {str(fr.get('status', '')).title()}) ✅",
                    }[lang]
                )
            else:
                dname = str(data.get("deletedName", "")).title()
                parts.append(
                    {
                        "zh": f"已为你删除好友记录：**{dname}** 🗑️",
                        "ms": f"Rekod rakan **{dname}** telah dipadam 🗑️",
                        "en": f"Removed friend record **{dname}** 🗑️",
                    }[lang]
                )

        elif name in ("payment_card_add", "payment_card_edit", "payment_card_delete"):
            card = data.get("card") or {}
            if name == "payment_card_add":
                parts.append(
                    {
                        "zh": f"支付卡添加成功啦！💳 **{card.get('brand', 'Card')} {card.get('cardMasked', '')}**（持卡人：{card.get('cardholderName', '')}，有效期：{card.get('expiryDate', '')}）已脱敏存入 My Payment Cards（绝不保存完整卡号与 CVV）。",
                        "ms": f"Disimpan dengan selamat! 💳 **{card.get('brand', 'Card')} {card.get('cardMasked', '')}** kini berada di My Payment Cards (nombor penuh & CVV tidak disimpan).",
                        "en": f"Saved securely! 💳 **{card.get('brand', 'Card')} {card.get('cardMasked', '')}** ({card.get('cardholderName', '')}, exp {card.get('expiryDate', '')}) is now in My Payment Cards with full card number & CVV never stored.",
                    }[lang]
                )
            elif name == "payment_card_edit":
                parts.append(
                    {
                        "zh": f"支付卡 **{card.get('brand', '')} {card.get('cardMasked', '')}** 的信息已经更新完成 ✅",
                        "ms": f"Kad **{card.get('brand', '')} {card.get('cardMasked', '')}** berjaya dikemas kini ✅",
                        "en": f"Updated **{card.get('brand', '')} {card.get('cardMasked', '')}** successfully ✅",
                    }[lang]
                )
            else:
                parts.append(
                    {
                        "zh": f"已经帮你移除了支付卡 **{data.get('deletedCard', '')}**，关联的自动续费也已安全暂停 🗑️",
                        "ms": f"Kad **{data.get('deletedCard', '')}** telah dipadam dan pembaharuan automatik dihentikan dengan selamat 🗑️",
                        "en": f"Removed payment card **{data.get('deletedCard', '')}** and safely paused any linked auto-renewal 🗑️",
                    }[lang]
                )

        elif name == "subscription_plans_analysis":
            plans = data.get("plans") or []
            quota = data.get("aiQuota") or {}
            plan_lines = [
                f"• **{p.get('name')}** — {cur} {float(p.get('monthlyPrice', 0)):.2f}/mo (Annual {cur} {float(p.get('annualPrice', 0)):.2f}) | AI Quota: {'Unlimited' if int(p.get('aiMonthlyLimit', 0)) < 0 else str(p.get('aiMonthlyLimit')) + '/mo'}"
                for p in plans
            ]
            current_name = quota.get("planName", "Free Plan")
            used = quota.get("used", 0)
            limit = "Unlimited" if quota.get("isUnlimited") else quota.get("limit", 5)
            if lang == "zh":
                rec = "你当前已经享有无限 AI 额度，体验直接拉满！" if quota.get("isUnlimited") else (
                    "你本月的 AI 额度使用频率比较高，升级到 **Premium Plan** 或 **Luxury Plan（无限 AI）** 会省心很多哦！"
                    if used >= max(1, int(quota.get("limit", 5)) // 2)
                    else "你目前的额度还挺充裕的，可以先安心使用当前套餐，等高频扫描收据时再升级也不迟 😊"
                )
                parts.append(
                    f"帮你整理好了最新的 Subscription Plans 分析 ✨\n\n"
                    f"你当前套餐：**{current_name}**（本月 AI 已用 **{used} / {limit}**）\n\n"
                    + "\n".join(plan_lines)
                    + f"\n\n贴心建议：{rec}"
                )
            elif lang == "ms":
                parts.append(
                    f"Berikut ialah analisis Pelan Langganan terkini anda ✨\n\n"
                    f"Pelan Semasa: **{current_name}** (Penggunaan AI Bulanan: **{used} / {limit}**)\n\n"
                    + "\n".join(plan_lines)
                )
            else:
                parts.append(
                    f"Here's your live Subscription Plans breakdown ✨\n\n"
                    f"Current Plan: **{current_name}** (Monthly AI Used: **{used} / {limit}**)\n\n"
                    + "\n".join(plan_lines)
                )

        elif name == "notification_review_message":
            notifs = data.get("notifications") or []
            overdue = data.get("overdue_splits") or []
            unread = data.get("unreadCount", 0)
            lines = [f"• [{n.get('title', 'Alert')}] {n.get('message', '')}" for n in notifs[:6]]
            overdue_lines = [
                f"🔴 {str(s.get('friend_name', '')).title()} — {str(s.get('items_name', '')).title()} ({cur} {float(s.get('total_price', 0)):.2f}, {s.get('days_overdue', 7)}d overdue)"
                for s in overdue[:5]
            ]
            if lang == "zh":
                body = f"帮你把最新通知都看了一遍 🔔（共有 **{unread} 条未读**）：\n"
                if overdue_lines:
                    body += "\n⚠️ **超过 7 天未还钱（红框置顶提醒）**：\n" + "\n".join(overdue_lines) + "\n"
                body += ("\n最新消息：\n" + "\n".join(lines)) if lines else "\n目前暂无新消息，一切都很顺畅！"
                parts.append(body)
            elif lang == "ms":
                body = f"Saya telah menyemak notifikasi terkini anda 🔔 (**{unread} belum dibaca**):\n"
                if overdue_lines:
                    body += "\n⚠️ **Tertunggak Melebihi 7 Hari**:\n" + "\n".join(overdue_lines) + "\n"
                body += ("\nMesej Terkini:\n" + "\n".join(lines)) if lines else "\nTiada mesej baharu buat masa ini!"
                parts.append(body)
            else:
                body = f"I checked your latest notifications 🔔 (**{unread} unread**):\n"
                if overdue_lines:
                    body += "\n⚠️ **Overdue Friend Splits (7+ Days)**:\n" + "\n".join(overdue_lines) + "\n"
                body += ("\nLatest Messages:\n" + "\n".join(lines)) if lines else "\nNo new messages right now—you're all caught up!"
                parts.append(body)

        elif name == "profile_edit_update":
            u = data.get("user") or {}
            parts.append(
                {
                    "zh": f"你的个人资料已经更新好啦 ✅ 当前信息：{u.get('fullName', '')}（@{u.get('username', '')} · {u.get('email', '')} · 货币：{u.get('currency', 'MYR')}）",
                    "ms": f"Profil anda berjaya dikemas kini ✅ {u.get('fullName', '')} (@{u.get('username', '')} · {u.get('email', '')} · {u.get('currency', 'MYR')})",
                    "en": f"Your profile has been updated ✅ Current details: {u.get('fullName', '')} (@{u.get('username', '')} · {u.get('email', '')} · {u.get('currency', 'MYR')})",
                }[lang]
            )

        elif name == "transaction_review":
            txs = data.get("transactions") or []
            if not txs:
                parts.append(
                    {
                        "zh": "我查看了你的 Transactions 记录，目前还没有订阅支付收据哦～",
                        "ms": "Tiada rekod transaksi langganan ditemui buat masa ini.",
                        "en": "I checked your Transactions history and you don't have any subscription receipts yet.",
                    }[lang]
                )
            else:
                lines = [
                    f"• **{t.get('receiptNo', '')}** | {t.get('planName', '')} ({t.get('billingCycle', '')}) — **{cur} {float(t.get('grandTotal', 0)):.2f}** [{t.get('status', 'Paid')}]"
                    for t in txs[:8]
                ]
                header = {
                    "zh": "这是你的订阅交易与收据记录（实时同步自数据库）：\n",
                    "ms": "Berikut ialah rekod transaksi dan resit langganan anda:\n",
                    "en": "Here are your personal subscription transactions and receipts:\n",
                }[lang]
                parts.append(header + "\n".join(lines))

    return "\n\n".join(parts) if parts else (
        {"zh": "已经帮你处理完成啦！", "ms": "Semua sudah selesai!", "en": "All done for you!"}[lang]
    )
