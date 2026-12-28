# Tracker System — Python AI Fine-Tuning & Function Calling Service (v2.1)

本目录是专为 **Tracker System App** 打造的独立 Python AI 微调数据集、三语安全护栏、动态 Few-Shot 检索与 Function Calling 微服务（默认端口 `8001`），由 `backend` 自动调用。

## 核心能力
1. **三语安全红线护栏 (`app/guardrails.py`)**：完整支持 **中文 / English / Bahasa Melayu (+ Manglish)**；严格禁止泄露密码、`password_hash`、JWT 密钥、API Key、`.env`、数据库凭证、完整卡号/CVV 或越权操作，并提供输出与训练样本 PII 脱敏。
2. **领域范围护栏**：覆盖全部 16 个核心财务与管理模块，无关话题温和拒绝并引导回系统功能。
3. **动态 Few-Shot 检索 + 个人隔离习惯记忆 (`app/prompts.py`)**：自动读取 `dataset/tracker_sft_dataset.jsonl` 实时检索 Top-3 最相关示例，文件更新无需重启即可生效。
4. **严格白名单 Function Calling + 删除二次确认 + 双重 RBAC 校验 (`app/tools_schema.py` 共 24 个工具)**：
   - Expense: `expense_add`（支持相对日期与对话批量入库）、`expense_edit`、`expense_delete`（两步确认）、`expense_view`
   - Income: `income_add`、`income_edit`、`income_delete`（两步确认）、`income_view`
   - Dashboard / Plans / Notifications / Profile / Transactions: `dashboard_analysis`、`subscription_plans_analysis`、`notification_review_message`、`profile_edit_update`、`transaction_review`
   - Friend Splits & Records: `tag_friend`、`friend_add`、`friend_edit`、`friend_delete`（两步确认）
   - Payment Cards: `payment_card_add`、`payment_card_edit`、`payment_card_delete`（两步确认）
   - 新增 4 个只读分析工具：`budgets_review`、`recurring_bills_review`、`group_trips_review`、`tax_report_summary`
5. **免费多引擎 + 真上游流式 SSE (`app/llm_router.py`)**：按 `Gemini 2.5 Flash -> Groq -> OpenRouter -> 本地 Ollama -> 本地微调引擎` 自动切换，全局复用 `httpx.AsyncClient` 连接池，支持可选内部校验头 `X-Internal-AI-Key`。

## 运行、数据同步与评测命令
```powershell
# 1. 导出微调数据集（Gemini SFT & OpenAI/LoRA JSONL）并运行全部 18 条自动评测
.\.venv\Scripts\python.exe scripts\prepare_finetune.py

# 2. 从 PostgreSQL 导出 Super Admin 审核通过的脱敏历史对话并合并入训练集
node ..\backend\src\scripts\export_ai_training_data.js

# 3. 运行 Python 单元测试
.\.venv\Scripts\pytest.exe -v

# 4. 启动 FastAPI 微服务（端口 8001；根目录 node dev.js 也会自动联动启动）
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```
