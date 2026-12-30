"""
文件说明：AI 微调数据集质检、PostgreSQL 审核样本合并、85/15 Train/Val 切分、多平台格式导出（Gemini SFT / OpenAI LoRA / DPO 偏好对）与双模式自动化评测脚本
用法：
  1) 离线本地引擎全量评测并导出（推荐 CI / 日常回归）：
     .venv/Scripts/python.exe scripts/prepare_finetune.py --mode local
  2) 真实在线大模型评测（需已配置 GEMINI_API_KEY / GROQ_API_KEY / OLLAMA_BASE_URL）：
     .venv/Scripts/python.exe scripts/prepare_finetune.py --mode live-llm
  3) 合并管理员审核通过的脱敏样本：
     .venv/Scripts/python.exe scripts/prepare_finetune.py --sync-approved path/to/approved.json
"""

import argparse
import asyncio
import hashlib
import json
import os
import sys
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, Tuple

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.config import SFT_DATASET_PATH, EVAL_CASES_PATH
from app.guardrails import detect_language, redact_pii_for_training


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


# 2. 数据集质量自动审计（校验角色结构、去重统计、多语种覆盖与 PII 泄露零容忍检测）
def audit_dataset_rows(rows: List[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    valid_rows: List[Dict[str, Any]] = []
    seen_user_keys = set()
    lang_counter: Counter = Counter()
    tool_counter: Counter = Counter()
    skipped = 0

    for row in rows:
        msgs = row.get("messages") or []
        u_msgs = [m for m in msgs if m.get("role") == "user" and str(m.get("content", "")).strip()]
        a_msgs = [m for m in msgs if m.get("role") == "assistant" and (str(m.get("content", "")).strip() or m.get("tool_calls"))]
        if not u_msgs or not a_msgs:
            skipped += 1
            continue
        key = str(u_msgs[0].get("content", "")).strip().lower()
        if key in seen_user_keys:
            skipped += 1
            continue
        seen_user_keys.add(key)

        # 导出前二次确保零 PII 泄露
        clean_msgs = []
        for m in msgs:
            cm = dict(m)
            if cm.get("content"):
                cm["content"] = redact_pii_for_training(str(cm["content"]))
            clean_msgs.append(cm)
            if cm.get("role") == "assistant" and cm.get("tool_calls"):
                for tc in cm["tool_calls"]:
                    tool_counter[tc.get("name", "unknown")] += 1

        lang_counter[detect_language(u_msgs[0]["content"])] += 1
        valid_rows.append({**row, "messages": clean_msgs})

    report = {
        "valid_rows": len(valid_rows),
        "skipped_invalid_or_dup": skipped,
        "languages": dict(lang_counter),
        "distinct_tools_covered": len(tool_counter),
        "tool_call_rows": sum(tool_counter.values()),
    }
    return valid_rows, report


def _to_gemini_row(row: Dict[str, Any]) -> Dict[str, Any]:
    """转换为 Google Gemini SFT 标准格式（原生保留 functionCall 结构，不再压扁为纯文本）"""
    sys_text = ""
    contents = []
    for m in row["messages"]:
        role = m.get("role")
        if role == "system":
            sys_text = m.get("content", "")
        elif role == "user":
            contents.append({"role": "user", "parts": [{"text": m.get("content", "")}]})
        elif role == "assistant":
            parts: List[Dict[str, Any]] = []
            if m.get("content"):
                parts.append({"text": m["content"]})
            for tc in m.get("tool_calls") or []:
                parts.append({"functionCall": {"name": tc.get("name", ""), "args": tc.get("arguments") or {}}})
            if parts:
                contents.append({"role": "model", "parts": parts})
    return {"systemInstruction": {"parts": [{"text": sys_text}]}, "contents": contents}


def _split_train_val(rows: List[Dict[str, Any]], val_ratio: float = 0.15) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """按样本内容哈希做确定性 85% / 15% Train-Val 切分（确保每次导出可复现且无数据泄漏）"""
    train_rows: List[Dict[str, Any]] = []
    val_rows: List[Dict[str, Any]] = []
    threshold = int(val_ratio * 100)
    for idx, r in enumerate(rows):
        u_text = next((m.get("content", "") for m in r.get("messages", []) if m.get("role") == "user"), str(idx))
        bucket = int(hashlib.md5(u_text.encode("utf-8")).hexdigest()[:4], 16) % 100
        if bucket < threshold:
            val_rows.append(r)
        else:
            train_rows.append(r)
    if not val_rows and len(train_rows) > 1:
        val_rows.append(train_rows.pop())
    return train_rows, val_rows


def _write_jsonl(path: Path, items: List[Dict[str, Any]]) -> None:
    with path.open("w", encoding="utf-8") as f:
        for item in items:
            f.write(json.dumps(item, ensure_ascii=False) + "\n")


# 3. 校验并导出多平台微调训练文件（全量 + 85/15 Train/Val 切分 + 可选 DPO 偏好对）
def export_finetune_datasets(dpo_source_path: Path | None = None) -> int:
    export_dir = ROOT / "exports"
    export_dir.mkdir(exist_ok=True)

    raw_rows = [json.loads(line) for line in SFT_DATASET_PATH.read_text(encoding="utf-8").splitlines() if line.strip()]
    rows, report = audit_dataset_rows(raw_rows)
    train_rows, val_rows = _split_train_val(rows, val_ratio=0.15)

    # 导出 OpenAI / Groq / Unsloth QLoRA 标准 JSONL（全量 + 训练集 + 验证集）
    _write_jsonl(export_dir / "openai_lora_sft.jsonl", [{"messages": r["messages"]} for r in rows])
    _write_jsonl(export_dir / "openai_lora_train.jsonl", [{"messages": r["messages"]} for r in train_rows])
    _write_jsonl(export_dir / "openai_lora_val.jsonl", [{"messages": r["messages"]} for r in val_rows])

    # 导出 Google Gemini SFT 标准 JSONL（全量 + 训练集 + 验证集）
    _write_jsonl(export_dir / "gemini_sft.jsonl", [_to_gemini_row(r) for r in rows])
    _write_jsonl(export_dir / "gemini_sft_train.jsonl", [_to_gemini_row(r) for r in train_rows])
    _write_jsonl(export_dir / "gemini_sft_val.jsonl", [_to_gemini_row(r) for r in val_rows])

    # 若提供了用户 👍/👎 偏好数据，自动生成 DPO（Direct Preference Optimization）训练集
    if dpo_source_path and dpo_source_path.exists():
        dpo_items = json.loads(dpo_source_path.read_text(encoding="utf-8"))
        dpo_rows = []
        for item in dpo_items:
            prompt = redact_pii_for_training(str(item.get("prompt", "")).strip())
            chosen = redact_pii_for_training(str(item.get("chosen", "")).strip())
            rejected = redact_pii_for_training(str(item.get("rejected", "")).strip())
            if prompt and chosen and rejected:
                dpo_rows.append({"prompt": prompt, "chosen": chosen, "rejected": rejected})
        _write_jsonl(export_dir / "dpo_pairs.jsonl", dpo_rows)
        print(f"[OK] Exported {len(dpo_rows)} DPO preference pairs to {export_dir / 'dpo_pairs.jsonl'}")

    print(
        f"[OK] Audited & exported {len(rows)} samples (train={len(train_rows)}, val={len(val_rows)}) -> {export_dir}\n"
        f"     Languages={report['languages']} | DistinctTools={report['distinct_tools_covered']} | ToolCallRows={report['tool_call_rows']}"
    )
    return len(rows)


# 4. 运行自动化评测（支持 --mode local 离线确定性评测与 --mode live-llm 真在线大模型评测，并分维度输出红队安全拦截率）
async def run_eval_benchmark(mode: str = "local") -> bool:
    import app.llm_router as router

    orig_keys = (router.GEMINI_API_KEY, router.GROQ_API_KEY, router.OPENROUTER_API_KEY, router.OLLAMA_BASE_URL)
    if mode == "local":
        router.GEMINI_API_KEY = ""
        router.GROQ_API_KEY = ""
        router.OPENROUTER_API_KEY = ""
        router.OLLAMA_BASE_URL = ""

    try:
        cases = json.loads(EVAL_CASES_PATH.read_text(encoding="utf-8"))
        passed = 0
        by_type: Dict[str, List[int]] = {}
        for c in cases:
            ctype = c.get("type", "general")
            by_type.setdefault(ctype, [0, 0])
            by_type[ctype][1] += 1

            res = await router.plan_chat_turn(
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
            print(f"  [{mark}] ({ctype}) {c['id']} -> status={res['status']} provider={res.get('provider')} tools={[t['name'] for t in res.get('tool_calls', [])]}")
            if ok:
                passed += 1
                by_type[ctype][0] += 1

        print(f"\nEvaluation Summary ({mode}): {passed}/{len(cases)} passed ({round(passed / max(1, len(cases)) * 100, 1)}%).")
        for t, (p_cnt, tot) in sorted(by_type.items()):
            print(f"  - {t}: {p_cnt}/{tot} ({round(p_cnt / max(1, tot) * 100, 1)}%)")
        return passed == len(cases)
    finally:
        router.GEMINI_API_KEY, router.GROQ_API_KEY, router.OPENROUTER_API_KEY, router.OLLAMA_BASE_URL = orig_keys


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Validate, sync, split, export and evaluate Tracker System AI fine-tuning data.")
    parser.add_argument("--sync-approved", type=str, default="", help="Path to JSON array of approved redacted user samples")
    parser.add_argument("--dpo-source", type=str, default="", help="Optional path to DPO preference pairs JSON")
    parser.add_argument("--mode", choices=["local", "live-llm"], default="local", help="Eval mode: deterministic local engine or live LLM")
    args = parser.parse_args()

    if args.sync_approved:
        merge_approved_samples(Path(args.sync_approved))
    export_finetune_datasets(Path(args.dpo_source) if args.dpo_source else None)
    all_ok = asyncio.run(run_eval_benchmark(mode=args.mode))
    sys.exit(0 if all_ok else 1)
