"""
文件说明：Google Gemini 官方 SFT 微调任务提交脚本（支持预检 dry-run 与真实提交）
用法：
  1) 仅预检转换格式与样本数（不联网、零费用）：
     .venv/Scripts/python.exe scripts/submit_gemini_tuning.py --dry-run
  2) 使用环境变量 GEMINI_API_KEY 提交微调任务：
     .venv/Scripts/python.exe scripts/submit_gemini_tuning.py --display-name tracker-aria-v1
  微调完成后，将返回的 tunedModels/xxx 写入 .env 的 GEMINI_TUNED_MODEL，llm_router.py 将自动最优先路由到你的专属微调模型！
"""

import argparse
import json
import sys
from pathlib import Path
import httpx

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.config import GEMINI_API_KEY


def build_tuning_examples(train_jsonl: Path, max_examples: int = 500) -> list:
    """将 gemini_sft_train.jsonl 转为 Gemini Tuning API 所需的 text_input / output 样本对"""
    examples = []
    for line in train_jsonl.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        sys_txt = row.get("systemInstruction", {}).get("parts", [{}])[0].get("text", "")
        contents = row.get("contents") or []
        user_txt = ""
        model_txt = ""
        for c in contents:
            role = c.get("role")
            parts = c.get("parts") or []
            joined = []
            for p in parts:
                if "text" in p:
                    joined.append(str(p["text"]))
                elif "functionCall" in p:
                    joined.append(json.dumps(p["functionCall"], ensure_ascii=False))
            if role == "user":
                user_txt = "\n".join(joined).strip()
            elif role == "model":
                model_txt = "\n".join(joined).strip()
        if user_txt and model_txt:
            examples.append({"text_input": f"[SYSTEM] {sys_txt}\n[USER] {user_txt}", "output": model_txt})
        if len(examples) >= max_examples:
            break
    return examples


def main() -> None:
    parser = argparse.ArgumentParser(description="Submit or dry-run a Google Gemini SFT tuning job.")
    parser.add_argument("--train", type=Path, default=ROOT / "exports" / "gemini_sft_train.jsonl")
    parser.add_argument("--base-model", type=str, default="models/gemini-1.5-flash-001-tuning")
    parser.add_argument("--display-name", type=str, default="tracker-system-aria-sft")
    parser.add_argument("--epochs", type=int, default=5)
    parser.add_argument("--dry-run", action="store_true", help="仅校验并预览负载，不发起网络请求")
    args = parser.parse_args()

    if not args.train.exists():
        raise SystemExit(f"[ERROR] 找不到训练文件：{args.train}，请先运行 scripts/prepare_finetune.py")

    examples = build_tuning_examples(args.train)
    payload = {
        "display_name": args.display_name,
        "base_model": args.base_model,
        "tuning_task": {
            "hyperparameters": {"batch_size": 4, "learning_rate": 0.001, "epoch_count": args.epochs},
            "training_data": {"examples": {"examples": examples}},
        },
    }

    if args.dry_run:
        print(f"[DRY-RUN OK] 已准备 {len(examples)} 条 Gemini SFT 训练样本，base_model={args.base_model}，epochs={args.epochs}")
        print(f"Sample[0] input : {examples[0]['text_input'][:120]}...")
        print(f"Sample[0] output: {examples[0]['output'][:120]}...")
        return

    if not GEMINI_API_KEY:
        raise SystemExit("[ERROR] 未配置 GEMINI_API_KEY，无法提交云端微调任务。")

    url = f"https://generativelanguage.googleapis.com/v1beta/tunedModels?key={GEMINI_API_KEY}"
    res = httpx.post(url, json=payload, timeout=60.0)
    if res.status_code >= 300:
        raise SystemExit(f"[ERROR] Gemini Tuning API 返回 HTTP {res.status_code}: {res.text[:400]}")

    data = res.json()
    print("[OK] Gemini 微调任务已提交：", json.dumps(data, ensure_ascii=False, indent=2))
    print("\n训练完成后，请将返回的 tunedModels/xxx 填入 .env 的 GEMINI_TUNED_MODEL 即可自动生效。")


if __name__ == "__main__":
    main()
