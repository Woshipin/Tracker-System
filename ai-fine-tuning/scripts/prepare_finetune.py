"""
文件说明：AI 微调数据集校验、格式导出（Gemini SFT / OpenAI LoRA）与自动化质量评测脚本
用法：.venv/Scripts/python.exe scripts/prepare_finetune.py
"""

import asyncio
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.config import SFT_DATASET_PATH, EVAL_CASES_PATH
from app.llm_router import plan_chat_turn


# 1. 校验并导出多平台微调训练文件
def export_finetune_datasets() -> int:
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

    print(f"[OK] Validated & exported {len(rows)} fine-tuning samples to {export_dir}")
    return len(rows)


# 2. 运行自动化评测（安全拒答、越域拦截、多笔支出提取、RBAC 越权拦截）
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

        mark = "PASS" if ok else "FAIL"
        print(f"  [{mark}] {c['id']} -> status={res['status']} tools={[t['name'] for t in res.get('tool_calls', [])]}")
        if ok:
            passed += 1

    print(f"\nEvaluation Summary: {passed}/{len(cases)} passed.")
    return passed == len(cases)


if __name__ == "__main__":
    export_finetune_datasets()
    all_ok = asyncio.run(run_eval_benchmark())
    sys.exit(0 if all_ok else 1)
