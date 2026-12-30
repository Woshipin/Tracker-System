# Tracker System AI Fine-Tuning Microservice (L4 Production-Ready)

本服务是 **Tracker System App** 专属的独立 Python FastAPI 智能助手与微调微服务（默认端口 `8001`，适配 Google Cloud Run）。

## 核心能力与安全架构（v2.3.0）
1. **五层纵深安全防护（P0）**
   - **零信任内部鉴权**：使用 `hmac.compare_digest` 校验 `X-Internal-AI-Key`（生产环境可设 `REQUIRE_INTERNAL_SECRET=true` 强制开启）。
   - **防刷与防 DoS**：内置有界内存滑动窗口限流器（默认 `120 req/min/IP`）、请求体上限 `512 KB`（HTTP 413）、Pydantic 严格输入长度（`4000` 字符）与历史深度上限（`20` 轮）。
   - **红队越狱与提示词窃取护栏**：自动清洗零宽字符与还原单字母空格拆分（如 `p a s s w o r d`），拦截越狱、Base64 套话、System Prompt 翻译/复述、SQL 注入与跨用户探测。
   - **间接提示词注入隔离**：阶段二回复使用 `<verified_db_data>` 标签隔离数据库返回字段，防止收据备注夹带恶意指令。
   - **跨分片输出脱敏**：SSE 流式输出内置 `StreamRedactionBuffer` 滑动窗口脱敏器，全面拦截卡号、CVV、Google/OpenAI/Groq API Key、JWT、PostgreSQL 连接串与马来西亚 NRIC。
   - **容器最小权限**：`Dockerfile` 使用非 `root` 用户 `appuser` 并内置 `HEALTHCHECK`。
2. **26/26 全量 RBAC 工具对齐 + 多云容灾 + 可观测性（P1）**
   - 路由优先级：`Gemini Tuned Model (GEMINI_TUNED_MODEL)` → `Gemini 2.5 Flash` → `Gemini 2.0 Flash` → `Groq` → `OpenRouter` → `Ollama (本地 QLoRA 模型)` → `Local Fine-Tuned Engine`（26 个工具 100% 离线兜底）。
   - 结构化 JSON 日志 + `X-Request-ID` 链路追踪 + `/api/ai/metrics` 实时运行指标接口。
3. **350+ 多语种 SFT 语料 + Okapi BM25 检索 + 真微调流水线（P2）**
   - `dataset/tracker_sft_dataset.jsonl` 覆盖 中文 / English / Bahasa Melayu / Manglish / 日韩泰，完整覆盖全部 26 个工具、多轮澄清、安全拒答与越域拦截。
   - `app/prompts.py` 使用缓存版 **Okapi BM25 + 多语种同义词归一化** 动态检索 Top-3 Few-Shot 示范（毫秒级响应）。
   - `scripts/prepare_finetune.py` 自动质检、PII 脱敏、确定性 `85% / 15%` Train/Val 切分并导出 Gemini SFT / OpenAI LoRA / DPO 数据集。
   - `scripts/train_qlora_unsloth.py` 支持在 Google Colab 免费 T4 GPU 上微调 `Qwen2.5-7B-Instruct` 并导出 GGUF 给本地 Ollama 运行。
   - `scripts/submit_gemini_tuning.py` 支持预检（`--dry-run`）与提交官方 Gemini SFT 微调任务。

## 常用命令
```bash
# 1. 运行自动化数据集质检、85/15 切分导出与 43 项红队/工具评测（本地离线模式）
.venv/Scripts/python.exe scripts/prepare_finetune.py --mode local

# 2. 运行在线真模型评测（需已配置 GEMINI_API_KEY / GROQ_API_KEY / OLLAMA_BASE_URL）
.venv/Scripts/python.exe scripts/prepare_finetune.py --mode live-llm

# 3. 预检 Gemini 官方微调提交负载（零费用）
.venv/Scripts/python.exe scripts/submit_gemini_tuning.py --dry-run

# 4. 运行完整单元测试套件
.venv/Scripts/python.exe -m pytest -v tests/test_ai_service.py

# 5. 启动本地服务
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```
