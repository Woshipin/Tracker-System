"""
文件说明：AI 微调服务配置管理（自动读取 ai-fine-tuning/.env 与 backend/.env 中的免费 AI API Key、微调模型 ID、本地 Ollama、安全限流与端口配置）
"""

import os
from pathlib import Path
from dotenv import load_dotenv

# 1. 解析目录路径并优先加载后端与本服务的环境变量
BASE_DIR = Path(__file__).resolve().parent.parent
BACKEND_ENV_PATH = BASE_DIR.parent / "backend" / ".env"
LOCAL_ENV_PATH = BASE_DIR / ".env"

if BACKEND_ENV_PATH.exists():
    load_dotenv(dotenv_path=BACKEND_ENV_PATH, override=False)
if LOCAL_ENV_PATH.exists():
    load_dotenv(dotenv_path=LOCAL_ENV_PATH, override=True)

# 2. 服务版本号、运行端口与内部安全鉴权配置
AI_APP_VERSION = "2.3.0"
AI_SERVICE_HOST = os.getenv("AI_SERVICE_HOST", "127.0.0.1")
AI_SERVICE_PORT = int(os.getenv("AI_SERVICE_PORT", "8001"))
AI_INTERNAL_SECRET = os.getenv("AI_INTERNAL_SECRET", "").strip()
# 生产环境设为 true 时，若未配置 AI_INTERNAL_SECRET 将拒绝所有非 /health 请求（默认 false，确保本地开发零障碍）
REQUIRE_INTERNAL_SECRET = os.getenv("REQUIRE_INTERNAL_SECRET", "false").strip().lower() in ("1", "true", "yes")
IS_CLOUD_RUN = bool(os.getenv("K_SERVICE", "").strip())

# 3. 安全防护与性能稳定性阈值（防 DoS、防 Token 爆炸、防内存溢出）
AI_RATE_LIMIT_PER_MIN = max(10, int(os.getenv("AI_RATE_LIMIT_PER_MIN", "120")))
AI_MAX_BODY_BYTES = max(16384, int(os.getenv("AI_MAX_BODY_BYTES", "524288")))  # 默认上限 512 KB
AI_MAX_MESSAGE_CHARS = max(256, int(os.getenv("AI_MAX_MESSAGE_CHARS", "4000")))
AI_MAX_HISTORY_TURNS = max(4, int(os.getenv("AI_MAX_HISTORY_TURNS", "20")))

# 4. 免费云端与本地大模型配置（全部支持零成本运行，支持接入真微调模型）
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
# 若已在 Google AI Studio / Vertex AI 完成 SFT 微调，可填写 tunedModels/xxx，路由将自动最优先调用
GEMINI_TUNED_MODEL = os.getenv("GEMINI_TUNED_MODEL", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile").strip()

OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "").strip()
OPENROUTER_MODEL = os.getenv("OPENROUTER_MODEL", "google/gemini-2.0-flash-exp:free").strip()

# 本地免费 Ollama（可挂载 Colab QLoRA 微调导出的专属 GGUF 模型，例如 tracker-aria-qwen2.5）
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "").strip().rstrip("/")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen2.5:7b").strip()

# 5. 数据集、知识库与评测集文件路径
DATASET_DIR = BASE_DIR / "dataset"
KNOWLEDGE_PATH = DATASET_DIR / "system_knowledge.json"
SFT_DATASET_PATH = DATASET_DIR / "tracker_sft_dataset.jsonl"
EVAL_CASES_PATH = DATASET_DIR / "eval_cases.json"
