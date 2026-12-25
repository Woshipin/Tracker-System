"""
文件说明：高精度本地意图解析与拟人化回复引擎
支持全部 18 个白名单 Function Calling 意图解析（含从聊天上下文中批量提取多笔支出存入 expense table）、
角色权限提前拦截、系统操作准确问答以及温暖有感情的结果总结。
"""

import re
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
from .guardrails import detect_language, GREETING_OR_COURTESY_KEYWORDS
from .prompts import build_opening_greeting, find_knowledge_answer
from .tools_schema import is_tool_permitted, get_required_page_for_tool


# 1. 支出分类关键词自动推断（后端与数据库严格小写）
def infer_expense_category(text: str) -> str:
    lower = (text or "").lower()
    mapping = [
        ("dining", ["sushi", "lunch", "dinner", "breakfast", "coffee", "latte", "tea", "cafe", "restaurant", "meal", "food", "餐", "饭", "咖啡", "奶茶", "火锅", "面", "吃"]),
        ("groceries", ["grocer", "supermarket", "milk", "mart", "tesco", "lotus", "jaya", "village", "超市", "菜", "水果", "牛奶", "食材"]),
        ("transport", ["grab", "uber", "taxi", "fuel", "petrol", "petronas", "shell", "toll", "mrt", "lrt", "bus", "parking", "打车", "交通", "油费", "停车", "车费"]),
        ("utilities", ["tnb", "water", "electric", "wifi", "internet", "unifi", "bill", "phone bill", "水电", "电费", "水费", "网费", "话费"]),
        ("shopping", ["uniqlo", "shopee", "lazada", "shoes", "clothes", "bag", "mall", "购物", "衣服", "鞋子", "网购"]),
        ("health", ["clinic", "pharmacy", "doctor", "medicine", "hospital", "dental", "医疗", "药", "诊所", "看病"]),
        ("entertainment", ["cinema", "movie", "game", "spotify", "concert", "karaoke", "娱乐", "电影", "游戏"]),
        ("travel", ["flight", "hotel", "airbnb", "trip", "agoda", "旅游", "机票", "酒店"]),
        ("education", ["course", "book", "tuition", "udemy", "书", "课程", "学费"]),
    ]
    for cat, kws in mapping:
        if any(k in lower for k in kws):
            return cat
    return "other"


def infer_income_category(text: str) -> str:
    lower = (text or "").lower()
    mapping = [
        ("salary", ["salary", "payroll", "wages", "工资", "薪水", "薪资", "发薪"]),
        ("sales", ["sales", "sale", "sold", "product", "order", "ecommerce", "销售", "卖出", "电商", "订单", "商品"]),
        ("freelance", ["freelance", "client", "project", "consulting", "外包", "私活", "兼职", "顾问"]),
        ("business", ["business", "revenue", "company", "生意", "营业额"]),
        ("investment", ["dividend", "stock", "crypto", "interest", "投资", "分红", "利息"]),
        ("rental", ["rent", "rental", "tenant", "房租", "租金"]),
        ("bonus", ["bonus", "commission", "奖金", "提成", "分红"]),
        ("refund", ["refund", "cashback", "退款", "返现"]),
    ]
    for cat, kws in mapping:
        if any(k in lower for k in kws):
            return cat
    return "other"


def infer_payment_method(text: str) -> str:
    lower = (text or "").lower()
    if any(k in lower for k in ["duitnow", "qr"]):
        return "duitnow"
    if any(k in lower for k in ["cash", "现金"]):
        return "cash"
    if any(k in lower for k in ["bank", "transfer", "转账", "银行"]):
        return "bank_transfer"
    if any(k in lower for k in ["tng", "grabpay", "e-wallet", "ewallet", "e_wallet", "电子钱包"]):
        return "e_wallet"
    return "card"


# 2. 从一段文本（当前消息或前几轮对话）中提取多条支出明细（支持列表、逗号或单条描述）
def extract_expenses_from_text(text: str) -> List[Dict[str, Any]]:
    today = datetime.now().strftime("%Y-%m-%d")
    now_time = datetime.now().strftime("%H:%M:%S")
    default_method = infer_payment_method(text)

    items: List[Dict[str, Any]] = []
    # 先按换行、分号或中英文顿号拆分，支持如 "1. Sushi RM 45\n2. Coffee RM 12" 或 "午餐 RM 25 和 咖啡 RM 12"
    raw_segments = re.split(r"[\n;；]+", text or "")
    expanded: List[str] = []
    for seg in raw_segments:
        # 如果一行里包含多个金额（如“午餐 RM 25，咖啡 RM 12”或“Lunch RM 20 and Grab RM 15”）则继续拆分
        price_matches = list(re.finditer(r"(?:rm|myr|usd|sgd|\$|¥|￥)?\s*\d+(?:\.\d{1,2})?", seg, re.I))
        sub_parts = re.split(r"(?:,|，|、|\band\b|以及|还有|和)", seg) if len(price_matches) >= 2 else [seg]
        expanded.extend(sub_parts)

    for seg in expanded:
        clean = seg.strip()
        if not clean:
            continue
        # 跳过纯引导语或总结行（不包含数字金额）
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

        # 提取消费项目名称（先去掉冒号前的指令前缀，再去除序号、价格词与整词动词）
        item_segment = clean.split("：")[-1] if "：" in clean else (clean.split(":")[-1] if ":" in clean else clean)
        name_part = re.sub(
            r"(?:rm|myr|usd|sgd|\$|¥|￥)\s*\d+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?\s*(?:块|元|令吉|rm|myr|usd|sgd)",
            "",
            item_segment,
            flags=re.I,
        )
        name_part = re.sub(r"^\s*(?:\d+[\.\)、]|[-•*])\s*", "", name_part)
        name_part = re.sub(
            r"(?:帮我|请|麻烦|可以|把|今天这几笔|这几笔|加一笔|添加一笔|新增一笔|加进|添加|新增|记录|存入|里面|支出|消费|花销|花费|花了|买了|\([^)]*\))",
            " ",
            name_part,
            flags=re.I,
        )
        name_part = re.sub(
            r"\b(?:expense\s*table|expenses?|add|record|log|save|into|to|the|table|my|a|an|for|of)\b",
            " ",
            name_part,
            flags=re.I,
        )
        name_part = re.sub(r"\s+", " ", name_part).strip(" -–—,，。!！?？")
        if not name_part or len(name_part) < 2:
            name_part = "general expense"

        # 解析可能自带的税额
        tax_match = re.search(r"(?:tax|税)\s*(?:rm|myr|\$)?\s*(\d+(?:\.\d{1,2})?)", clean, re.I)
        tax_val = float(tax_match.group(1)) if tax_match else 0.0
        orig_val = round(max(amount - tax_val, 0.0), 2) if tax_val > 0 and tax_val < amount else round(amount, 2)
        total_val = round(orig_val + tax_val, 2)

        category = infer_expense_category(clean)
        method = infer_payment_method(clean) if any(
            k in clean.lower() for k in ["cash", "duitnow", "bank", "transfer", "tng", "grabpay", "card", "现金", "转账"]
        ) else default_method

        items.append(
            {
                "items_name": name_part.lower(),
                "category": category,
                "date": today,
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
    m2 = re.search(r"(?:改成|改为|更新为|to|amount|price|金额)\s*(\d+(?:\.\d{1,2})?)", text or "", re.I)
    if m2:
        return float(m2.group(1))
    return None


def _permission_denied_reply(tool_name: str, user_context: Dict, lang: str) -> str:
    page = get_required_page_for_tool(tool_name) or "this module"
    role_label = user_context.get("roleLabel") or user_context.get("role") or "Current Role"
    if lang == "zh":
        return (
            f"抱歉呀，我刚刚为你核对了一下权限：你当前的角色（**{role_label}**）暂时没有访问 **{page}** 模块的权限哦 🛡️\n\n"
            "为了遵守系统安全规则，我不能越权帮你执行该操作。如果你需要这项功能，可以前往 Subscription Plans 升级套餐，或联系管理员在 Role & Access Settings 中开启对应权限！"
        )
    return (
        f"I'm really sorry—I checked your account permissions, and your current role (**{role_label}**) "
        f"doesn't have access to the **{page}** module right now 🛡️\n\n"
        "To keep your workspace secure, I can't run actions outside your permitted role access. "
        "You can upgrade your plan on Subscription Plans or ask an admin to enable it in Role & Access Settings."
    )


# 3. 本地微调意图规划器（精准判断应调用哪个工具，或直接准确回答系统问题）
def plan_with_local_engine(
    message: str,
    history: List[Dict[str, str]],
    user_context: Dict[str, Any],
    allowed_pages: Dict[str, bool],
) -> Dict[str, Any]:
    msg = (message or "").strip()
    lower = msg.lower()
    lang = detect_language(msg)
    user_role = user_context.get("role", "")
    user_name = user_context.get("fullName") or user_context.get("username") or "朋友"

    # A. 问候 / 介绍自己
    if any(k in lower for k in ["你是谁", "你能做什么", "你会什么", "who are you", "what can you do"]) or (
        any(lower == k or lower.startswith(k + " ") or lower.startswith(k + "！") for k in GREETING_OR_COURTESY_KEYWORDS)
        and len(msg) <= 25
    ):
        if any(k in lower for k in ["谢谢", "感谢", "thanks", "thank you"]):
            reply = (
                f"不客气呀 {user_name}！能帮到你我特别开心 😊 随时有记账、分账或者财务分析的需要，直接叫我小追就行啦！"
                if lang == "zh"
                else f"You're so welcome, {user_name}! I'm always happy to help 😊 Just ping me whenever you need help with your finances!"
            )
            return {"status": "reply", "reply": reply, "tool_calls": [], "blocked": False}
        return {
            "status": "reply",
            "reply": build_opening_greeting(user_name, lang),
            "tool_calls": [],
            "blocked": False,
        }

    # B. 纯“怎么用 / 如何 / 介绍功能”类系统体验问答 -> 走精准知识库（不误触发写库）
    is_howto_question = bool(
        re.search(r"(?:怎么用|如何|怎么操作|在哪里|有什么功能|什么意思|怎么提示|会怎么|how\s+do\s+i|how\s+does|where\s+can\s+i|explain|guide)", lower)
    )
    if is_howto_question and not re.search(r"(?:帮我(?:加|添|删|改|看|查|分析|标记|更新)|add|delete|edit|update|analyze|check\s+my|show\s+my)", lower):
        kb_reply = find_knowledge_answer(msg, lang)
        if kb_reply:
            return {"status": "reply", "reply": kb_reply, "tool_calls": [], "blocked": False}

    # C. 识别全部 18 个白名单 Function Calling 意图
    planned_call: Optional[Tuple[str, Dict[str, Any]]] = None

    # C1. Subscription Plans Analysis
    if any(k in lower for k in ["subscription plan", "plans", "套餐", "订阅方案", "哪个套餐", "升级套餐", "ai额度", "ai quota"]):
        planned_call = ("subscription_plans_analysis", {})

    # C2. Notification Review Message
    elif any(k in lower for k in ["notification", "通知", "提醒消息", "逾期", "overdue", "未读消息", "谁还没还钱"]):
        planned_call = ("notification_review_message", {"limit": 10})

    # C3. Transaction Review
    elif any(k in lower for k in ["transaction", "交易记录", "收据记录", "receipts", "付款记录", "订阅收据"]):
        planned_call = ("transaction_review", {"limit": 10})

    # C4. Profile Edit & Update
    elif any(k in lower for k in ["profile", "个人资料", "修改我的姓名", "修改我的手机号", "修改我的邮箱", "改货币", "preferred currency", "update my phone", "update my name", "update my email", "change my currency"]):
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
        name_m = re.search(r"(?:姓名|名字|full\s*name|name)\s*(?:改成|改为|更新为|to|is|=|:)?\s*([A-Za-z\u4e00-\u9fff][A-Za-z0-9\u4e00-\u9fff\s]{1,30})", msg, re.I)
        if name_m:
            args["fullName"] = name_m.group(1).strip()
        if args:
            planned_call = ("profile_edit_update", args)

    # C5. Payment Cards (add / edit / delete)
    elif any(k in lower for k in ["payment card", "支付卡", "银行卡", "信用卡", "my card", "saved card", "visa", "mastercard", "amex"]):
        last4_m = re.search(r"(?:尾号|后四位|ending\s+in|last\s*4\s*:?\s*)(\d{4})\b", msg, re.I)
        card_num_m = re.search(r"\b(\d{4}[\s\-]?\d{4}[\s\-]?\d{4}[\s\-]?\d{3,7})\b", msg)
        exp_m = re.search(r"\b(0[1-9]|1[0-2])/\d{2}\b", msg)
        cvv_m = re.search(r"(?:cvv|cvc)\s*[:：]?\s*(\d{3,4})\b", msg, re.I)
        holder_m = re.search(r"(?:持卡人|name|under|holder)\s*[:：]?\s*([A-Za-z\u4e00-\u9fff][A-Za-z\u4e00-\u9fff\s]{1,30})", msg, re.I)

        if any(k in lower for k in ["delete", "remove", "删", "移除"]):
            planned_call = ("payment_card_delete", {"cardLast4": last4_m.group(1) if last4_m else ""})
        elif any(k in lower for k in ["edit", "update", "改", "修改", "更新", "设为默认", "set default"]):
            args = {}
            if last4_m:
                args["cardLast4"] = last4_m.group(1)
            if exp_m:
                args["expiryDate"] = exp_m.group(0)
            if holder_m:
                args["cardholderName"] = holder_m.group(1).strip()
            if any(k in lower for k in ["默认", "default"]):
                args["isDefault"] = True
            planned_call = ("payment_card_edit", args)
        elif any(k in lower for k in ["add", "新增", "添加", "绑定", "保存", "save"]):
            planned_call = (
                "payment_card_add",
                {
                    "cardholderName": holder_m.group(1).strip() if holder_m else user_name,
                    "cardNumber": re.sub(r"\D", "", card_num_m.group(1)) if card_num_m else "",
                    "expiryDate": exp_m.group(0) if exp_m else "",
                    "cvv": cvv_m.group(1) if cvv_m else "",
                    "isDefault": any(k in lower for k in ["默认", "default"]),
                    "autoRenewConsent": True,
                },
            )

    # C6. Tag Friend (Friend Splits & Tags)
    elif any(k in lower for k in ["tag friend", "tag ", "分账", "split", "aa", "标记好友", "让好友付", "标记给"]):
        friend_m = re.search(
            r"(?:tag(?:\s+friend)?|给好友|标记好友|标记给|分给|with\s+friend|with)\s*[:：]?\s*([A-Za-z\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff\s]{1,28})",
            msg,
            re.I,
        )
        friend_name = friend_m.group(1).strip() if friend_m else ""
        friend_name = re.split(r"(?:分账|付|pay|for|on|的|，|,)", friend_name)[0].strip()
        exp_m = re.search(r"(?:把|for|on)\s+([A-Za-z0-9\u4e00-\u9fff\s]{2,35}?)(?:那笔|这笔|支出|晚餐|午餐|账单|expense|bill|tag|分账|with)", msg, re.I)
        split_mode = "items" if any(k in lower for k in ["item", "部分", "单品", "单项", "items line"]) else "full"
        planned_call = (
            "tag_friend",
            {
                "friend_name": friend_name,
                "expense_match": exp_m.group(1).strip() if exp_m else "",
                "split_mode": split_mode,
                "payment_method": infer_payment_method(msg),
            },
        )

    # C7. Friend Records (add / edit / delete)
    elif any(k in lower for k in ["friend record", "好友记录", "好友", "friend"]):
        name_m = re.search(
            r"(?:叫|名为|好友|friend(?:\s+record)?)\s*[:：]?\s*([A-Za-z\u4e00-\u9fff][A-Za-z0-9\u4e00-\u9fff\s]{1,25})",
            msg,
            re.I,
        )
        raw_friend = name_m.group(1).strip() if name_m else ""
        raw_friend = re.split(r"(?:，|,|分类|状态|category|status|改为|改成|to\b|的)", raw_friend)[0].strip()

        cat = "friend"
        for c in ["colleague", "family", "roommate", "business", "other", "friend"]:
            if c in lower:
                cat = c
                break
        if "同事" in lower:
            cat = "colleague"
        elif "家人" in lower:
            cat = "family"
        elif "室友" in lower:
            cat = "roommate"
        elif "商业" in lower or "客户" in lower:
            cat = "business"

        status = "active"
        if "inactive" in lower or "停用" in lower:
            status = "inactive"
        elif "pending" in lower or "待确认" in lower:
            status = "pending"

        email_m = re.search(r"([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,})", msg)
        phone_m = re.search(r"(\+?\d[\d\s\-]{7,18})", msg)

        if any(k in lower for k in ["delete", "remove", "删", "移除"]):
            planned_call = ("friend_delete", {"match_name": raw_friend})
        elif any(k in lower for k in ["edit", "update", "改", "修改", "更新"]):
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
        elif any(k in lower for k in ["add", "create", "新增", "添加", "加一个", "记录"]):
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

    # C8. Income (add / edit / delete / view)
    elif any(k in lower for k in ["income", "收入", "工资", "薪水", "销售进账", "进账"]):
        if any(k in lower for k in ["delete", "remove", "删", "移除"]):
            kw_m = re.search(r"(?:删掉|删除|delete|remove)\s*(?:那笔|这笔|收入|income)?\s*([A-Za-z0-9\u4e00-\u9fff\s]{2,30})", msg, re.I)
            planned_call = ("income_delete", {"match_name": kw_m.group(1).strip() if kw_m else ""})
        elif any(k in lower for k in ["edit", "update", "改", "修改", "更新"]):
            amt = _extract_first_amount(msg)
            kw_m = re.search(r"(?:把|edit|update)\s*([A-Za-z0-9\u4e00-\u9fff\s]{2,30}?)(?:那笔|这笔|收入|income|金额|to|改成)", msg, re.I)
            planned_call = (
                "income_edit",
                {
                    "match_name": kw_m.group(1).strip() if kw_m else "",
                    "total_amount": amt,
                },
            )
        elif any(k in lower for k in ["add", "create", "record", "save", "新增", "添加", "加一笔", "记录", "加进", "存入"]):
            amt = _extract_first_amount(msg) or 0.0
            ref_m = re.search(r"(?:ref|reference|参考号|单号)\s*[:：]?\s*([A-Za-z0-9\-_]+)", msg, re.I)
            name_clean = re.sub(
                r"(?:帮我|请|新增|添加|加一笔|记录|存入|收入|income|table|add|record|save|ref\S*|reference\S*|参考号\S*|分类\S*|category\S*|(?:rm|myr|usd|sgd|\$)\s*\d+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?\s*(?:元|块|rm))",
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
                    "date": datetime.now().strftime("%Y-%m-%d"),
                    "time": datetime.now().strftime("%H:%M:%S"),
                    "total_amount": amt,
                    "notes": "added via ai assistant function calling",
                },
            )
        else:
            planned_call = ("income_view", {"limit": 10})

    # C9. Expense (add / edit / delete / view) —— 重点支持将对话里列出的一堆 expense 一次性存入 expense table!
    elif any(k in lower for k in ["expense", "支出", "花销", "消费", "开销", "花费", "买了", "花了", "记账", "入账"]):
        if any(k in lower for k in ["delete", "remove", "删", "移除"]):
            kw_m = re.search(r"(?:删掉|删除|delete|remove)\s*(?:刚才|那笔|这笔|支出|消费|expense)?\s*([A-Za-z0-9\u4e00-\u9fff\s]{2,30})", msg, re.I)
            match_name = kw_m.group(1).strip() if kw_m else ""
            match_name = re.sub(r"(?:那笔|这笔|的?支出|的?消费|记录|expense|record)", "", match_name, flags=re.I).strip()
            planned_call = ("expense_delete", {"match_name": match_name})
        elif any(k in lower for k in ["edit", "update", "改", "修改", "更新"]):
            amt = _extract_first_amount(msg)
            kw_m = re.search(r"(?:把|edit|update)\s*([A-Za-z0-9\u4e00-\u9fff\s]{1,30}?)(?:那笔|这笔|的?支出|的?消费|expense|金额|价格|支付|改成|改为|to\b)", msg, re.I)
            args = {"match_name": kw_m.group(1).strip() if kw_m else ""}
            if amt is not None:
                args["total_price"] = amt
            if any(k in lower for k in ["cash", "card", "duitnow", "bank", "e_wallet", "ewallet", "现金", "转账"]):
                args["payment_method"] = infer_payment_method(msg)
            planned_call = ("expense_edit", args)
        elif any(k in lower for k in ["add", "save", "insert", "record", "log", "新增", "添加", "加进", "加一笔", "存入", "写入", "录进", "录入", "帮我记"]):
            # 1) 先尝试从当前消息提取多笔支出
            extracted = extract_expenses_from_text(msg)
            # 2) 如果当前消息是“帮我把上面/刚才那些加进 expense table”，则回溯最近对话历史批量提取！
            if not extracted and history:
                for prev in reversed(history[-6:]):
                    found = extract_expenses_from_text(prev.get("content", ""))
                    if found:
                        extracted = found
                        break
            if extracted:
                planned_call = ("expense_add", {"expenses": extracted})
            else:
                reply = (
                    "我很乐意帮你写入 Expense 表哦 😊 请告诉我消费的项目名称和金额（例如：“午餐 Sushi RM 45，咖啡 RM 12”），或者直接把消费清单发给我，我马上一次性全部帮你存进去！"
                    if lang == "zh"
                    else "I'd love to add that to your Expense table 😊 Just tell me the item name(s) and amount(s)—for example, 'Lunch RM 35 and Coffee RM 12'—and I'll save them straight into PostgreSQL for you!"
                )
                return {"status": "reply", "reply": reply, "tool_calls": [], "blocked": False}
        else:
            planned_call = ("expense_view", {"limit": 10})

    # C10. Dashboard Analysis（或兜底查看财务状况）
    elif any(k in lower for k in ["dashboard", "仪表盘", "分析", "财务状况", "现金流", "储蓄", "总结", "summary", "savings", "cash flow", "overview", "spending", "health"]):
        planned_call = ("dashboard_analysis", {})

    # C11. 上下文跟进：用户直接说“帮我把这些存进表格 / 帮我加进去”但没写 expense 字样，回溯历史检测是否有支出清单
    elif any(k in lower for k in ["加进去", "存进去", "全部加", "存入表", "save them", "add them", "add those", "insert them"]) and history:
        for prev in reversed(history[-4:]):
            found = extract_expenses_from_text(prev.get("content", ""))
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

    # E. 系统知识库兜底准确回复
    kb_reply = find_knowledge_answer(msg, lang)
    if kb_reply:
        return {"status": "reply", "reply": kb_reply, "tool_calls": [], "blocked": False}

    # F. 温和的引导回复（不乱编答案）
    if lang == "zh":
        return {
            "status": "reply",
            "reply": (
                f"我收到你的消息啦 {user_name} 😊 为了保证回答准确不乱猜，你可以直接告诉我更具体的操作哦，"
                "比如：“帮我分析仪表盘数据”、“把午餐 RM 32 和咖啡 RM 14 加进 expense table”、“查看我的最新通知”，或者“帮我看看哪个订阅套餐更划算”！"
            ),
            "tool_calls": [],
            "blocked": False,
        }
    return {
        "status": "reply",
        "reply": (
            f"Got it, {user_name} 😊 To make sure I give you 100% accurate help without guessing, "
            "let me know what you'd like me to do—like 'analyze my dashboard', 'add Lunch RM 32 and Coffee RM 14 to expenses', "
            "'review my notifications', or 'compare subscription plans'!"
        ),
        "tool_calls": [],
        "blocked": False,
    }


# 4. 根据 Node 后端执行真实 PostgreSQL 工具后的结果，生成温暖有感情且 100% 准确的最终回复
def compose_empathetic_tool_reply(
    user_message: str,
    tool_results: List[Dict[str, Any]],
    user_context: Dict[str, Any],
) -> str:
    lang = detect_language(user_message)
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
                    f"哎呀，刚才执行 `{name}` 时遇到一点小问题：{err}。你可以补充一点信息，我马上再帮你试一次 😊"
                    if lang == "zh"
                    else f"Oops, I ran into a small snag running `{name}`: {err}. Share a bit more detail and I'll happily try again 😊"
                )
            continue

        # 按每个工具的真实数据库返回结果，生成精准且有人情味的回复
        if name == "expense_add":
            created = data.get("expenses") or ([data["expense"]] if data.get("expense") else [])
            total_sum = sum(float(x.get("total_price", 0)) for x in created)
            lines = [
                f"• {str(x.get('items_name', '')).title()} ({str(x.get('category', 'other')).title()}) — {cur} {float(x.get('total_price', 0)):.2f}"
                for x in created
            ]
            if lang == "zh":
                parts.append(
                    f"搞定啦！已经乖乖帮你把这 **{len(created)} 笔支出** 全部存入 PostgreSQL 的 Expense 表格里了 ✨（合计 **{cur} {total_sum:.2f}**）：\n"
                    + "\n".join(lines)
                    + "\n\n记账及时真是个超棒的习惯！如果需要把其中哪一笔标记给朋友分账，随时告诉我哦～"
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
                    "我帮你查过 Expense 表格啦，目前还没有符合条件的支出记录哦～需要我直接帮你记第一笔吗？"
                    if lang == "zh"
                    else "I checked your Expense table and there aren't any matching records yet—want me to log one for you?"
                )
            else:
                lines = [
                    f"• {x.get('date', '')} | {str(x.get('items_name', '')).title()} ({str(x.get('category', '')).title()}) — **{cur} {float(x.get('total_price', 0)):.2f}** [{str(x.get('payment_method', '')).title()}]"
                    for x in rows[:8]
                ]
                total_shown = sum(float(x.get("total_price", 0)) for x in rows)
                parts.append(
                    (f"帮你从数据库里查到 **{total_count} 笔支出**，最近 {len(rows[:8])} 笔明细如下（当前列表合计 **{cur} {total_shown:.2f}**）：\n" if lang == "zh"
                     else f"Here are your latest expenses from PostgreSQL (**{total_count}** total, showing **{len(rows[:8])}** totaling **{cur} {total_shown:.2f}**):\n")
                    + "\n".join(lines)
                )

        elif name == "expense_edit":
            exp = data.get("expense") or {}
            parts.append(
                f"修改完成啦！支出 **{str(exp.get('items_name', '')).title()}** 已更新为 **{cur} {float(exp.get('total_price', 0)):.2f}**（支付方式：{str(exp.get('payment_method', '')).title()}），数据库已经实时同步 ✅"
                if lang == "zh"
                else f"Updated smoothly! **{str(exp.get('items_name', '')).title()}** is now **{cur} {float(exp.get('total_price', 0)):.2f}** ({str(exp.get('payment_method', '')).title()}) in PostgreSQL ✅"
            )

        elif name == "expense_delete":
            parts.append(
                f"已经帮你从 Expense 表格中安全删除支出记录：**{str(data.get('deletedName', '')).title()}** 🗑️ 报表统计也会随之自动刷新哦。"
                if lang == "zh"
                else f"Done—I've removed **{str(data.get('deletedName', '')).title()}** from your Expense table 🗑️ Your dashboard totals will reflect this right away."
            )

        elif name == "income_add":
            inc = data.get("income") or {}
            parts.append(
                f"太棒了，恭喜进账！🎉 已经把收入 **{str(inc.get('income_name', '')).title()}**（分类：{str(inc.get('category', '')).title()}，金额：**{cur} {float(inc.get('total_amount', 0)):.2f}**）存入 Income Records 表格啦！"
                if lang == "zh"
                else f"Awesome news—congrats on the inflow! 🎉 I've recorded **{str(inc.get('income_name', '')).title()}** ({str(inc.get('category', '')).title()}) for **{cur} {float(inc.get('total_amount', 0)):.2f}** in Income Records!"
            )

        elif name == "income_view":
            rows = data.get("incomes") or []
            if not rows:
                parts.append("目前数据库里还没有符合条件的收入记录哦，要我现在帮你录一笔吗？" if lang == "zh" else "No matching income records found yet—would you like me to add one?")
            else:
                lines = [
                    f"• {x.get('date', '')} | {str(x.get('income_name', '')).title()} ({str(x.get('category', '')).title()}) — **{cur} {float(x.get('total_amount', 0)):.2f}**"
                    for x in rows[:8]
                ]
                parts.append(
                    ("这是你最新的收入记录（实时读取自数据库）：\n" if lang == "zh" else "Here are your latest income records from PostgreSQL:\n")
                    + "\n".join(lines)
                )

        elif name == "income_edit":
            inc = data.get("income") or {}
            parts.append(
                f"收入记录 **{str(inc.get('income_name', '')).title()}** 已更新为 **{cur} {float(inc.get('total_amount', 0)):.2f}** ✅"
                if lang == "zh"
                else f"Income record **{str(inc.get('income_name', '')).title()}** has been updated to **{cur} {float(inc.get('total_amount', 0)):.2f}** ✅"
            )

        elif name == "income_delete":
            parts.append(
                f"已经帮你删除收入记录：**{str(data.get('deletedName', '')).title()}** 🗑️"
                if lang == "zh"
                else f"Deleted income record **{str(data.get('deletedName', '')).title()}** 🗑️"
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

        elif name == "tag_friend":
            sp = data.get("split") or {}
            parts.append(
                f"分账标记成功啦！🤝 已经把 **{str(sp.get('items_name', '')).title()}**（金额 **{cur} {float(sp.get('total_price', 0)):.2f}**，模式：{sp.get('split_mode', 'full')}）标记给好友 **{str(sp.get('friend_name', '')).title()}**，系统也同步发送通知提醒对方了哦！"
                if lang == "zh"
                else f"Tagged and saved! 🤝 **{str(sp.get('items_name', '')).title()}** (**{cur} {float(sp.get('total_price', 0)):.2f}**, mode: {sp.get('split_mode', 'full')}) is now assigned to **{str(sp.get('friend_name', '')).title()}**, and their notification has been sent!"
            )

        elif name in ("friend_add", "friend_edit", "friend_delete"):
            fr = data.get("friend") or {}
            if name == "friend_add":
                parts.append(
                    f"已把好友 **{str(fr.get('friend_name', '')).title()}**（分类：{str(fr.get('category', '')).title()}，状态：{str(fr.get('status', '')).title()}）加入 Friend Records，并自动记录了日期时间 ✅"
                    if lang == "zh"
                    else f"Added **{str(fr.get('friend_name', '')).title()}** ({str(fr.get('category', '')).title()} · {str(fr.get('status', '')).title()}) to Friend Records with timestamp ✅"
                )
            elif name == "friend_edit":
                parts.append(
                    f"好友记录 **{str(fr.get('friend_name', '')).title()}** 更新成功（分类：{str(fr.get('category', '')).title()}，状态：{str(fr.get('status', '')).title()}）✅"
                    if lang == "zh"
                    else f"Updated friend **{str(fr.get('friend_name', '')).title()}** ({str(fr.get('category', '')).title()} · {str(fr.get('status', '')).title()}) ✅"
                )
            else:
                parts.append(
                    f"已为你删除好友记录：**{str(data.get('deletedName', '')).title()}** 🗑️"
                    if lang == "zh"
                    else f"Removed friend record **{str(data.get('deletedName', '')).title()}** 🗑️"
                )

        elif name in ("payment_card_add", "payment_card_edit", "payment_card_delete"):
            card = data.get("card") or {}
            if name == "payment_card_add":
                parts.append(
                    f"支付卡添加成功啦！💳 **{card.get('brand', 'Card')} {card.get('cardMasked', '')}**（持卡人：{card.get('cardholderName', '')}，有效期：{card.get('expiryDate', '')}）已脱敏存入 My Payment Cards（安全起见绝不保存完整卡号与 CVV）。"
                    if lang == "zh"
                    else f"Saved securely! 💳 **{card.get('brand', 'Card')} {card.get('cardMasked', '')}** ({card.get('cardholderName', '')}, exp {card.get('expiryDate', '')}) is now in My Payment Cards with full card number & CVV never stored."
                )
            elif name == "payment_card_edit":
                parts.append(
                    f"支付卡 **{card.get('brand', '')} {card.get('cardMasked', '')}** 的信息已经更新完成 ✅"
                    if lang == "zh"
                    else f"Updated **{card.get('brand', '')} {card.get('cardMasked', '')}** successfully ✅"
                )
            else:
                parts.append(
                    f"已经帮你移除了支付卡 **{data.get('deletedCard', '')}**，关联的自动续费也已安全暂停 🗑️"
                    if lang == "zh"
                    else f"Removed payment card **{data.get('deletedCard', '')}** and safely paused any linked auto-renewal 🗑️"
                )

        elif name == "subscription_plans_analysis":
            plans = data.get("plans") or []
            quota = data.get("aiQuota") or {}
            plan_lines = [
                f"• **{p.get('name')}** — {cur} {float(p.get('monthlyPrice', 0)):.2f}/月（年付 {cur} {float(p.get('annualPrice', 0)):.2f}）| AI 额度：{'无限次' if int(p.get('aiMonthlyLimit', 0)) < 0 else str(p.get('aiMonthlyLimit')) + ' 次/月'}"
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
                f"🔴 {str(s.get('friend_name', '')).title()} — {str(s.get('items_name', '')).title()} ({cur} {float(s.get('total_price', 0)):.2f}, 已逾期 {s.get('days_overdue', 7)} 天)"
                for s in overdue[:5]
            ]
            if lang == "zh":
                body = f"帮你把最新通知都看了一遍 🔔（共有 **{unread} 条未读**）：\n"
                if overdue_lines:
                    body += "\n⚠️ **超过 7 天未还钱（红框置顶提醒）**：\n" + "\n".join(overdue_lines) + "\n"
                body += ("\n最新消息：\n" + "\n".join(lines)) if lines else "\n目前暂无新消息，一切都很顺畅！"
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
                f"你的个人资料已经更新好啦 ✅ 当前信息：{u.get('fullName', '')}（@{u.get('username', '')} · {u.get('email', '')} · 货币：{u.get('currency', 'MYR')}）"
                if lang == "zh"
                else f"Your profile has been updated ✅ Current details: {u.get('fullName', '')} (@{u.get('username', '')} · {u.get('email', '')} · {u.get('currency', 'MYR')})"
            )

        elif name == "transaction_review":
            txs = data.get("transactions") or []
            if not txs:
                parts.append(
                    "我查看了你的 Transactions 记录，目前还没有订阅支付收据哦～"
                    if lang == "zh"
                    else "I checked your Transactions history and you don't have any subscription receipts yet."
                )
            else:
                lines = [
                    f"• **{t.get('receiptNo', '')}** | {t.get('planName', '')} ({t.get('billingCycle', '')}) — **{cur} {float(t.get('grandTotal', 0)):.2f}** [{t.get('status', 'Paid')}]"
                    for t in txs[:8]
                ]
                parts.append(
                    ("这是你的订阅交易与收据记录（实时同步自数据库）：\n" if lang == "zh" else "Here are your personal subscription transactions and receipts:\n")
                    + "\n".join(lines)
                )

    return "\n\n".join(parts) if parts else ("已经帮你处理完成啦！" if lang == "zh" else "All done for you!")
