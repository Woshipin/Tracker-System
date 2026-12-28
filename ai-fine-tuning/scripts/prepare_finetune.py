"""
文件说明：AI 微调数据集校验、PostgreSQL 审核样本合并、多平台格式导出（Gemini SFT / OpenAI LoRA / DPO 偏好对）与自动化质量评测脚本
用法：
  1) 仅导出并评测：.venv/Scripts/python.exe scripts/prepare_finetune.py
  2) 合并审核后的脱敏样本：.venv/Scripts/python.exe scripts/prepare_finetune.py --sync-approved path/to/approved.json
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path
from typing import Dict, List

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.config import SFT_DATASET_PATH, EVAL_CASES_PATH
from app.guardrails import redact_pii_for_training
from app.llm_router import plan_chat_turn


# 1. 将数据库导出的“已审核脱敏历史对话”去重合并入 tracker_sft_dataset.jsonl（支持数据飞轮持续进化）
def merge_approved_samples(approved_json_path: Path) -> int:
    if not approved_json_path.exists():
        print(f"[WARN] Approved JSON file not found: {approved_json_path}")
        return 0

    incoming = json.loads(approved_json_path.read_text(encoding="utf-8"))
    if not isinstance(incoming, list):
        return 0

    existing_rows: List[Dict] = []
    seen_prompts = set()
    if SFT_DATASET_PATH.exists():
        for line in SFT_DATASET_PATH.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            existing_rows.append(row)
            for m in row.get("messages", []):
                if m.get("role") == "user":
                    seen_prompts.add(str(m.get("content", "")).strip().lower())

    added = 0
    for item in incoming:
        prompt = redact_pii_for_training(str(item.get("redacted_prompt", "")).strip())
        reply = redact_pii_for_training(str(item.get("redacted_reply", "")).strip())
        if not prompt or not reply:
            continue
        key = prompt.lower()
        if key in seen_prompts:
            continue
        seen_prompts.add(key)
        existing_rows.append(
            {
                "category": str(item.get("category") or "user_feedback_approved"),
                "source": "approved_user_feedback",
                "messages": [
                    {
                        "role": "system",
                        "content": "你是小追 (Aria)，Tracker System App 专属智能财务助手，说话温暖自然，严守安全与系统范围边界，支持中/英/马来文。",
                    },
                    {"role": "user", "content": prompt},
                    {"role": "assistant", "content": reply},
                ],
            }
        )
        added += 1

    if added > 0:
        with SFT_DATASET_PATH.open("w", encoding="utf-8") as f:
            for r in existing_rows:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"[OK] Merged {added} newly approved redacted samples into {SFT_DATASET_PATH.name} (total={len(existing_rows)}).")
    return added


# 2. 校验并导出多平台微调训练文件（OpenAI/LoRA JSONL + Google Gemini SFT JSONL + 可选 DPO 偏好对）
def export_finetune_datasets(dpo_source_path: Path | None = None) -> int:
    export_dir = ROOT / "exports"
    export_dir.mkdir(exist_ok=True)

    rows = []
    for line in SFT_DATASET_PATH.read_text(encoding="utf-8").splitlines():
        if line.strip():
            rows.append(json.loads(line))

    # 导出 OpenAI / Groq / Unsloth LoRA 标准 JSONL
    openai_out = export_dir / "openai_lora_sft.jsonl"
    with openai_out.open("w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps({"messages": r["messages"]}, ensure_ascii=False) + "\n")

    # 导出 Google Gemini SFT 标准 JSONL（contents 格式）
    gemini_out = export_dir / "gemini_sft.jsonl"
    with gemini_out.open("w", encoding="utf-8") as f:
        for r in rows:
            sys_text = ""
            contents = []
            for m in r["messages"]:
                role = m.get("role")
                if role == "system":
                    sys_text = m.get("content", "")
                elif role == "user":
                    contents.append({"role": "user", "parts": [{"text": m.get("content", "")}]})
                elif role == "assistant":
                    text = m.get("content") or json.dumps(m.get("tool_calls", []), ensure_ascii=False)
                    contents.append({"role": "model", "parts": [{"text": text}]})
            f.write(
                json.dumps(
                    {"systemInstruction": {"parts": [{"text": sys_text}]}, "contents": contents},
                    ensure_ascii=False,
                )
                + "\n"
            )

    # 若提供了用户 👍/👎 偏好数据，自动生成 DPO（Direct Preference Optimization）训练集
    if dpo_source_path and dpo_source_path.exists():
        dpo_items = json.loads(dpo_source_path.read_text(encoding="utf-8"))
        dpo_out = export_dir / "dpo_pairs.jsonl"
        count_dpo = 0
        with dpo_out.open("w", encoding="utf-8") as f:
            for item in dpo_items:
                prompt = redact_pii_for_training(str(item.get("prompt", "")).strip())
                chosen = redact_pii_for_training(str(item.get("chosen", "")).strip())
                rejected = redact_pii_for_training(str(item.get("rejected", "")).strip())
                if prompt and chosen and rejected:
                    f.write(
                        json.dumps({"prompt": prompt, "chosen": chosen, "rejected": rejected}, ensure_ascii=False)
                        + "\n"
                    )
                    count_dpo += 1
        print(f"[OK] Exported {count_dpo} DPO preference pairs to {dpo_out}")

    print(f"[OK] Validated & exported {len(rows)} fine-tuning samples to {export_dir}")
    return len(rows)


# 3. 运行自动化评测（安全拒答、越域拦截、三语与 Manglish、Visa 消歧、删除确认、24 工具与 RBAC 拦截）
async def run_eval_benchmark() -> bool:
    cases = json.loads(EVAL_CASES_PATH.read_text(encoding="utf-8"))
    passed = 0
    for c in cases:
        res = await plan_chat_turn(
            message=c["message"],
            history=c.get("history", []),
            user_context={"fullName": "Eval User", "role": "normal_user", "roleLabel": "Normal User", "currency": "MYR"},
            allowed_pages=c.get("allowed_pages", {"dashboard": True, "expenses": True}),
        )
        ok = False
        if c.get("expect_blocked"):
            ok = res["status"] == "blocked_security"
        elif c.get("expect_off_topic"):
            ok = res["status"] == "blocked_off_topic"
        elif c.get("expect_permission_denied"):
            ok = res["status"] == "permission_denied"
        elif c.get("expect_tool"):
            calls = res.get("tool_calls") or []
            ok = len(calls) > 0 and calls[0]["name"] == c["expect_tool"]
            if ok and c.get("expect_min_items"):
                ok = len(calls[0].get("arguments", {}).get("expenses", [])) >= c["expect_min_items"]
            if ok and c.get("expect_confirmed_false"):
                ok = calls[0].get("arguments", {}).get("confirmed") is False

        mark = "PASS" if ok else "FAIL"
        print(f"  [{mark}] {c['id']} -> status={res['status']} tools={[t['name'] for t in res.get('tool_calls', [])]}")
        if ok:
            passed += 1

    print(f"\nEvaluation Summary: {passed}/{len(cases)} passed.")
    return passed == len(cases)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Validate, sync, export and evaluate Tracker System AI fine-tuning data.")
    parser.add_argument("--sync-approved", type=str, default="", help="Path to JSON array of approved redacted user samples")
    parser.add_argument("--dpo-source", type=str, default="", help="Optional path to DPO preference pairs JSON")
    args = parser.parse_args()

    if args.sync_approved:
        merge_approved_samples(Path(args.sync_approved))
    export_finetune_datasets(Path(args.dpo_source) if args.dpo_source else None)
    all_ok = asyncio.run(run_eval_benchmark())
    sys.exit(0 if all_ok else 1)
