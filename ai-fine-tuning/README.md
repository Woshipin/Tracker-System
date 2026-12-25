# Tracker System — Python AI Fine-Tuning & Function Calling Service

本目录是专为 **Tracker System App** 打造的独立 Python AI 微调数据集、安全护栏与 Function Calling 微服务（默认端口 `8001`），由 `backend` 自动调用。

## 核心能力
1. **安全红线护栏 (`app/guardrails.py`)**：严格禁止回答任何敏感数据（密码、`password_hash`、JWT 密钥、API Key、`.env`、数据库凭证、完整卡号/CVV、他人隐私、越狱注入或后台敏感操作），并对输出二次脱敏。
2. **领域范围护栏**：仅回答与 Tracker System 财务系统相关的问题，无关话题温和拒绝并引导回系统功能。
3. **温暖拟人化互动 (`app/prompts.py`)**：角色为「小追 (Aria)」，每次打开 Chatbot 都会热情自我介绍并询问“今天能为你做什么？”，回答自然有温度。
4. **严格白名单 Function Calling + 双重 RBAC 角色权限校验 (`app/tools_schema.py`)**：
   - Expense: `expense_add`（支持从对话中批量写入多条支出）、`expense_edit`、`expense_delete`、`expense_view`
   - Income: `income_add`、`income_edit`、`income_delete`、`income_view`
   - Dashboard: `dashboard_analysis`
   - Friend Splits: `tag_friend`
   - Friend Records: `friend_add`、`friend_edit`、`friend_delete`
   - Payment Cards: `payment_card_add`、`payment_card_edit`、`payment_card_delete`
   - Plans: `subscription_plans_analysis`
   - Notifications: `notification_review_message`
   - Profile: `profile_edit_update`
   - Transactions: `transaction_review`

## 运行与评测命令
```powershell
# 1. 导出微调数据集（Gemini SFT & OpenAI/LoRA JSONL）并运行自动评测
.\.venv\Scripts\python.exe scripts\prepare_finetune.py

# 2. 运行 Python 单元测试
.\.venv\Scripts\pytest.exe -v

# 3. 启动 FastAPI 微服务（端口 8001；根目录 node dev.js 也会自动联动启动）
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```
