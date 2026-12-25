"""
文件说明：AI 微调服务配置管理（自动读取 ai-fine-tuning/.env 与 backend/.env 中的免费 AI API Key 与端口配置）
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

# 2. 服务运行端口与免费大模型配置
AI_SERVICE_HOST = os.getenv("AI_SERVICE_HOST", "127.0.0.1")
AI_SERVICE_PORT = int(os.getenv("AI_SERVICE_PORT", "8001"))

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile").strip()

OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "").strip()
OPENROUTER_MODEL = os.getenv("OPENROUTER_MODEL", "google/gemini-2.0-flash-exp:free").strip()

DATASET_DIR = BASE_DIR / "dataset"
KNOWLEDGE_PATH = DATASET_DIR / "system_knowledge.json"
SFT_DATASET_PATH = DATASET_DIR / "tracker_sft_dataset.jsonl"
EVAL_CASES_PATH = DATASET_DIR / "eval_cases.json"
