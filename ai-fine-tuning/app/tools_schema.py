"""
文件说明：AI Function Calling 严格白名单工具定义与角色页面权限映射表（共 24 个受 RBAC 管控的财务工具）
包含原有 20 个核心工具 + 新增 4 个只读分析工具（预算、周期账单、群组旅行、LHDN 税务报表），严禁越权调用未授权模块。
"""

from typing import Any, Dict, List, Optional

# 1. 严格允许的 Function Calling 工具目录（每个工具明确绑定对应的 role_page_permissions.page_key）
TOOL_DEFINITIONS: List[Dict[str, Any]] = [
    # --- Expense (add, edit, delete, view) ---
    {
        "name": "expense_add",
        "required_page": "expenses",
        "description": "Add one or multiple expense records (with items_line) into the user's PostgreSQL expenses table. Use this when the user asks to record expenses or save previously listed expenses into the expense table.",
        "parameters": {
            "type": "object",
            "properties": {
                "expenses": {
                    "type": "array",
                    "description": "One or more expense entries to insert into expenses table.",
                    "items": {
                        "type": "object",
                        "properties": {
                            "items_name": {"type": "string", "description": "Main expense or merchant name"},
                            "category": {"type": "string", "description": "dining, groceries, transport, utilities, shopping, health, entertainment, travel, education, other"},
                            "date": {"type": "string", "description": "YYYY-MM-DD"},
                            "time": {"type": "string", "description": "HH:MM:SS"},
                            "payment_method": {"type": "string", "description": "cash, card, duitnow, bank_transfer, e_wallet, other"},
                            "currency": {"type": "string", "description": "3-letter ISO currency code like MYR, SGD, USD, GBP"},
                            "tax_relief_category": {"type": "string", "description": "Malaysia LHDN tag e.g. none, lifestyle, medical, education, childcare, sspn, ev_charging"},
                            "notes": {"type": "string"},
                            "original_total_price": {"type": "number"},
                            "tax_rate": {"type": "number", "description": "Tax percentage e.g. 6 for 6% SST"},
                            "total_tax": {"type": "number"},
                            "service_charge_rate": {"type": "number", "description": "Service charge percentage e.g. 10 for 10% SC"},
                            "service_charge": {"type": "number"},
                            "other_charges": {"type": "number", "description": "Rounding or other fee adjustments"},
                            "total_price": {"type": "number"},
                            "items_line": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "items_name": {"type": "string"},
                                        "quantity": {"type": "number"},
                                        "original_price": {"type": "number"},
                                        "tax": {"type": "number"},
                                    },
                                    "required": ["items_name", "original_price"],
                                },
                            },
                        },
                        "required": ["items_name"],
                    },
                }
            },
            "required": ["expenses"],
        },
    },
    {
        "name": "expense_edit",
        "required_page": "expenses",
        "description": "Edit an existing expense record owned by the current user by id or matching items_name.",
        "parameters": {
            "type": "object",
            "properties": {
                "id": {"type": "string", "description": "Expense UUID if known"},
                "match_name": {"type": "string", "description": "Keyword to locate the expense if UUID is unknown"},
                "items_name": {"type": "string"},
                "category": {"type": "string"},
                "payment_method": {"type": "string"},
                "date": {"type": "string"},
                "time": {"type": "string"},
                "currency": {"type": "string"},
                "tax_relief_category": {"type": "string"},
                "tax_rate": {"type": "number"},
                "service_charge_rate": {"type": "number"},
                "service_charge": {"type": "number"},
                "other_charges": {"type": "number"},
                "total_price": {"type": "number"},
                "total_tax": {"type": "number"},
                "notes": {"type": "string"},
            },
        },
    },
    {
        "name": "expense_delete",
        "required_page": "expenses",
        "description": "Delete an existing expense record owned by the current user. Pass confirmed=false first to preview the matched record before deleting.",
        "parameters": {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "match_name": {"type": "string"},
                "confirmed": {"type": "boolean", "description": "Set true only after user explicitly confirms deletion"},
            },
        },
    },
    {
        "name": "expense_view",
        "required_page": "expenses",
        "description": "View/list the current user's expenses from PostgreSQL with optional search, category, month, date range, and limit.",
        "parameters": {
            "type": "object",
            "properties": {
                "search": {"type": "string"},
                "category": {"type": "string"},
                "month": {"type": "string", "description": "Optional YYYY-MM"},
                "start_date": {"type": "string", "description": "Optional YYYY-MM-DD"},
                "end_date": {"type": "string", "description": "Optional YYYY-MM-DD"},
                "limit": {"type": "integer"},
            },
        },
    },
    # --- Income (add, edit, delete, view) ---
    {
        "name": "income_add",
        "required_page": "income",
        "description": "Add one or multiple income records (with optional multi-product items_line) into income_records table.",
        "parameters": {
            "type": "object",
            "properties": {
                "income_name": {"type": "string"},
                "category": {"type": "string", "description": "salary, sales, freelance, business, investment, rental, bonus, refund, other"},
                "reference": {"type": "string"},
                "date": {"type": "string"},
                "time": {"type": "string"},
                "total_amount": {"type": "number"},
                "notes": {"type": "string"},
                "items_line": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "items_name": {"type": "string"},
                            "quantity": {"type": "number"},
                            "original_price": {"type": "number"},
                            "tax": {"type": "number"},
                        },
                    },
                },
            },
            "required": ["income_name"],
        },
    },
    {
        "name": "income_edit",
        "required_page": "income",
        "description": "Edit an existing income record owned by the current user.",
        "parameters": {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "match_name": {"type": "string"},
                "income_name": {"type": "string"},
                "category": {"type": "string"},
                "reference": {"type": "string"},
                "total_amount": {"type": "number"},
                "notes": {"type": "string"},
            },
        },
    },
    {
        "name": "income_delete",
        "required_page": "income",
        "description": "Delete an existing income record owned by the current user. Pass confirmed=false first to preview the matched record before deleting.",
        "parameters": {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "match_name": {"type": "string"},
                "confirmed": {"type": "boolean"},
            },
        },
    },
    {
        "name": "income_view",
        "required_page": "income",
        "description": "View/list the current user's income records from PostgreSQL with optional search, category, month, date range, and limit.",
        "parameters": {
            "type": "object",
            "properties": {
                "search": {"type": "string"},
                "category": {"type": "string"},
                "month": {"type": "string", "description": "Optional YYYY-MM"},
                "start_date": {"type": "string", "description": "Optional YYYY-MM-DD"},
                "end_date": {"type": "string", "description": "Optional YYYY-MM-DD"},
                "limit": {"type": "integer"},
            },
        },
    },
    # --- Dashboard Analysis ---
    {
        "name": "dashboard_analysis",
        "required_page": "dashboard",
        "description": "Analyze live PostgreSQL dashboard KPIs including total income, total expense, net cash flow, savings rate, top categories, and unpaid/overdue splits.",
        "parameters": {
            "type": "object",
            "properties": {
                "year": {"type": "string"},
                "month": {"type": "string"},
            },
        },
    },
    # --- Tag Friend (Friend Splits & Tags) ---
    {
        "name": "tag_friend",
        "required_page": "splits",
        "description": "Tag a friend to pay either a full expense, specific items line, or a custom exact amount in Friend Splits & Tags.",
        "parameters": {
            "type": "object",
            "properties": {
                "friend_name": {"type": "string", "description": "Friend name, username, or email"},
                "expense_id": {"type": "string"},
                "expense_match": {"type": "string", "description": "Expense items_name keyword if expense_id not specified"},
                "split_mode": {"type": "string", "description": "full, items, or custom"},
                "custom_amount": {"type": "number", "description": "Exact custom amount the friend owes when split_mode is custom"},
                "payment_method": {"type": "string"},
                "item_names": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Specific line item names if split_mode is items",
                },
            },
            "required": ["friend_name"],
        },
    },
    # --- Friend Records (add, edit, delete) ---
    {
        "name": "friend_add",
        "required_page": "friends",
        "description": "Add a new friend record into friend_records table (auto-stamps record_date and record_time).",
        "parameters": {
            "type": "object",
            "properties": {
                "friend_name": {"type": "string"},
                "category": {"type": "string", "description": "friend, colleague, family, roommate, business, other"},
                "status": {"type": "string", "description": "active, inactive, pending"},
                "email": {"type": "string"},
                "phone": {"type": "string"},
                "notes": {"type": "string"},
            },
            "required": ["friend_name"],
        },
    },
    {
        "name": "friend_edit",
        "required_page": "friends",
        "description": "Edit an existing friend record by id or matching friend_name.",
        "parameters": {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "match_name": {"type": "string"},
                "friend_name": {"type": "string"},
                "category": {"type": "string"},
                "status": {"type": "string"},
                "email": {"type": "string"},
                "phone": {"type": "string"},
                "notes": {"type": "string"},
            },
        },
    },
    {
        "name": "friend_delete",
        "required_page": "friends",
        "description": "Delete a friend record owned by the current user. Pass confirmed=false first to confirm target before deleting.",
        "parameters": {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "match_name": {"type": "string"},
                "confirmed": {"type": "boolean"},
            },
        },
    },
    # --- Payment Cards (add, edit, delete) ---
    {
        "name": "payment_card_add",
        "required_page": "payment_cards",
        "description": "Add a saved payment card to My Payment Cards (only stores masked last 4 digits, never raw PAN or CVV).",
        "parameters": {
            "type": "object",
            "properties": {
                "cardholderName": {"type": "string"},
                "cardNumber": {"type": "string"},
                "expiryDate": {"type": "string", "description": "MM/YY"},
                "cvv": {"type": "string"},
                "isDefault": {"type": "boolean"},
                "autoRenewConsent": {"type": "boolean"},
            },
            "required": ["cardholderName", "cardNumber", "expiryDate", "cvv"],
        },
    },
    {
        "name": "payment_card_edit",
        "required_page": "payment_cards",
        "description": "Edit an existing saved payment card by id or cardLast4.",
        "parameters": {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "cardLast4": {"type": "string"},
                "cardholderName": {"type": "string"},
                "expiryDate": {"type": "string"},
                "isDefault": {"type": "boolean"},
                "autoRenewConsent": {"type": "boolean"},
            },
        },
    },
    {
        "name": "payment_card_delete",
        "required_page": "payment_cards",
        "description": "Delete a saved payment card by id or cardLast4. Pass confirmed=false first to confirm before deleting.",
        "parameters": {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "cardLast4": {"type": "string"},
                "confirmed": {"type": "boolean"},
            },
        },
    },
    # --- Subscription Plans Analysis ---
    {
        "name": "subscription_plans_analysis",
        "required_page": "billing",
        "description": "Analyze available Subscription Plans, current user plan, and monthly AI quota to give a personalized recommendation.",
        "parameters": {"type": "object", "properties": {}},
    },
    # --- Notification Review Message ---
    {
        "name": "notification_review_message",
        "required_page": "notifications",
        "description": "Review the user's newest notifications and 7-day overdue unpaid friend splits.",
        "parameters": {
            "type": "object",
            "properties": {
                "limit": {"type": "integer"},
            },
        },
    },
    # --- Profile Edit and Update ---
    {
        "name": "profile_edit_update",
        "required_page": "profile",
        "description": "Edit and update the current user's safe profile fields (fullName, username, email, phone, currency). Cannot modify role or password.",
        "parameters": {
            "type": "object",
            "properties": {
                "fullName": {"type": "string"},
                "username": {"type": "string"},
                "email": {"type": "string"},
                "phone": {"type": "string"},
                "currency": {"type": "string"},
            },
        },
    },
    # --- Transaction Review ---
    {
        "name": "transaction_review",
        "required_page": "transactions",
        "description": "Review the current user's subscription payment transactions and receipt numbers.",
        "parameters": {
            "type": "object",
            "properties": {
                "limit": {"type": "integer"},
            },
        },
    },
    # --- 新增 4 个新模块只读分析工具（受数据库 role_page_permissions 严格管控）---
    {
        "name": "budgets_review",
        "required_page": "budgets",
        "description": "Review the current user's monthly category budgets, daily burn rate, projected month-end spend, and pace warnings.",
        "parameters": {
            "type": "object",
            "properties": {
                "month": {"type": "string", "description": "Optional YYYY-MM"},
            },
        },
    },
    {
        "name": "budget_set",
        "required_page": "budgets",
        "description": "Create or update a category budget limit (daily, monthly, or yearly) and alert threshold percentage for the current user.",
        "parameters": {
            "type": "object",
            "properties": {
                "category": {"type": "string", "description": "Expense category e.g. dining, groceries, transport, utilities, shopping, all"},
                "monthly_limit": {"type": "number", "description": "Budget limit amount"},
                "period_type": {"type": "string", "description": "daily, monthly, or yearly (default monthly)"},
                "budget_month": {"type": "string", "description": "Optional YYYY-MM, YYYY-MM-DD, or YYYY"},
                "alert_threshold_pct": {"type": "number", "description": "Alert percentage e.g. 80"},
                "notes": {"type": "string"},
            },
            "required": ["category", "monthly_limit"],
        },
    },
    {
        "name": "recurring_bills_review",
        "required_page": "recurring",
        "description": "Review the current user's active recurring bills, fixed income rules, upcoming run dates, and auto-detected subscription candidates.",
        "parameters": {
            "type": "object",
            "properties": {
                "status": {"type": "string", "description": "active, paused, or all"},
            },
        },
    },
    {
        "name": "recurring_bill_add",
        "required_page": "recurring",
        "description": "Create a new recurring bill or recurring fixed income rule (such as monthly salary, rent, Netflix, or utilities).",
        "parameters": {
            "type": "object",
            "properties": {
                "rule_name": {"type": "string", "description": "Name of recurring bill or fixed income e.g. Monthly Salary, House Rent, Netflix"},
                "entry_type": {"type": "string", "description": "expense or income"},
                "category": {"type": "string", "description": "Category e.g. salary, utilities, housing, entertainment, other"},
                "amount": {"type": "number", "description": "Recurring amount"},
                "currency": {"type": "string", "description": "ISO currency code e.g. MYR"},
                "payment_method": {"type": "string", "description": "duitnow, card, bank_transfer, cash, e_wallet"},
                "frequency": {"type": "string", "description": "daily, weekly, monthly, or yearly"},
                "next_run_date": {"type": "string", "description": "YYYY-MM-DD"},
                "notes": {"type": "string"},
            },
            "required": ["rule_name", "amount"],
        },
    },
    {
        "name": "group_trips_review",
        "required_page": "groups",
        "description": "Review the current user's group trips, shared expenses, and minimum-transfer Smart Debt Simplification settlement suggestions.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "tax_report_summary",
        "required_page": "reports",
        "description": "Review the current user's annual financial totals and Malaysia LHDN tax relief claimable summary by category.",
        "parameters": {
            "type": "object",
            "properties": {
                "year": {"type": "string", "description": "Optional YYYY"},
            },
        },
    },
]

TOOL_BY_NAME: Dict[str, Dict[str, Any]] = {t["name"]: t for t in TOOL_DEFINITIONS}


def get_required_page_for_tool(tool_name: str) -> Optional[str]:
    """根据工具名称返回其对应的页面权限键（不在白名单则返回 None）"""
    tool = TOOL_BY_NAME.get(tool_name)
    return tool["required_page"] if tool else None


def is_tool_permitted(tool_name: str, allowed_pages: Dict[str, bool], user_role: str = "") -> bool:
    """校验某工具是否在白名单中，且当前角色拥有对应页面权限"""
    req_page = get_required_page_for_tool(tool_name)
    if not req_page:
        return False
    if allowed_pages is None:
        return False
    # 若数据库明确配置了该角色的页面开关，一律以数据库 role_page_permissions 为准
    if req_page in allowed_pages:
        return bool(allowed_pages[req_page])
    return user_role == "superadmin"


def get_permitted_tools_openai(allowed_pages: Dict[str, bool], user_role: str = "") -> List[Dict[str, Any]]:
    """生成经过角色权限过滤后的 OpenAI / Groq / Ollama Function Calling 工具列表"""
    tools = []
    for t in TOOL_DEFINITIONS:
        if is_tool_permitted(t["name"], allowed_pages, user_role):
            tools.append(
                {
                    "type": "function",
                    "function": {
                        "name": t["name"],
                        "description": t["description"],
                        "parameters": t["parameters"],
                    },
                }
            )
    return tools


def get_permitted_tools_gemini(allowed_pages: Dict[str, bool], user_role: str = "") -> List[Dict[str, Any]]:
    """生成经过角色权限过滤后的 Google Gemini Function Declarations 列表"""
    declarations = []
    for t in TOOL_DEFINITIONS:
        if is_tool_permitted(t["name"], allowed_pages, user_role):
            declarations.append(
                {
                    "name": t["name"],
                    "description": t["description"],
                    "parameters": t["parameters"],
                }
            )
    return declarations
