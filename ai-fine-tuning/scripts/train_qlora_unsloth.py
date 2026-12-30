"""
文件说明：零成本 Google Colab 免费 T4 GPU QLoRA 权重微调脚本（基于 Unsloth + Qwen2.5-7B-Instruct）
用途：
  1. 直接读取 exports/openai_lora_train.jsonl 与 openai_lora_val.jsonl（由 prepare_finetune.py 导出）；
  2. 使用 4-bit QLoRA 在免费 Colab T4 (16GB VRAM) 上完成真实权重微调（约 8-15 分钟）；
  3. 自动导出 GGUF（q4_k_m）量化模型与 Ollama Modelfile，导入本地 Ollama 后只需在 .env 配置：
     OLLAMA_BASE_URL=http://127.0.0.1:11434
     OLLAMA_MODEL=tracker-aria-qwen2.5
     即可零成本在本地运行专属微调大模型！
注意：本脚本仅在 GPU 训练环境（如 Google Colab）运行，不影响 FastAPI 线上轻量依赖。
"""

import argparse
import json
from pathlib import Path


def format_messages_to_chatml(messages: list) -> str:
    """将标准 OpenAI/Function-Calling 消息列表转为 Qwen2.5 ChatML 训练文本"""
    parts = []
    for m in messages:
        role = m.get("role", "user")
        content = m.get("content", "") or ""
        if role == "assistant" and m.get("tool_calls"):
            tool_json = json.dumps(m["tool_calls"], ensure_ascii=False)
            content = f"<tool_call>\n{tool_json}\n</tool_call>"
        parts.append(f"<|im_start|>{role}\n{content}<|im_end|>")
    return "\n".join(parts) + "\n"


def run_qlora_training(
    train_path: Path,
    val_path: Path,
    output_dir: Path,
    base_model: str = "unsloth/Qwen2.5-7B-Instruct-bnb-4bit",
    epochs: int = 3,
    lora_r: int = 16,
    export_gguf: bool = True,
) -> None:
    try:
        import torch
        from datasets import Dataset
        from trl import SFTTrainer
        from transformers import TrainingArguments
        from unsloth import FastLanguageModel
    except ImportError as exc:
        raise SystemExit(
            f"[ERROR] 缺少 GPU 训练依赖 ({exc})。\n"
            "请在 Google Colab (T4 GPU) 中先执行：\n"
            "  pip install unsloth trl datasets accelerate bitsandbytes\n"
            "然后再运行本脚本。"
        )

    print(f"[1/5] 加载 4-bit 基础模型：{base_model} ...")
    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=base_model,
        max_seq_length=2048,
        dtype=None,
        load_in_4bit=True,
    )

    print(f"[2/5] 注入 QLoRA 低秩适配器（r={lora_r}, alpha={lora_r}）...")
    model = FastLanguageModel.get_peft_model(
        model,
        r=lora_r,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        lora_alpha=lora_r,
        lora_dropout=0.0,
        bias="none",
        use_gradient_checkpointing="unsloth",
        random_state=42,
    )

    def _load_ds(p: Path):
        rows = [json.loads(line) for line in p.read_text(encoding="utf-8").splitlines() if line.strip()]
        return Dataset.from_list([{"text": format_messages_to_chatml(r["messages"])} for r in rows])

    train_ds = _load_ds(train_path)
    val_ds = _load_ds(val_path) if val_path.exists() else None
    print(f"[3/5] 训练样本={len(train_ds)}，验证样本={len(val_ds) if val_ds else 0}")

    output_dir.mkdir(parents=True, exist_ok=True)
    trainer = SFTTrainer(
        model=model,
        tokenizer=tokenizer,
        train_dataset=train_ds,
        eval_dataset=val_ds,
        dataset_text_field="text",
        max_seq_length=2048,
        packing=False,
        args=TrainingArguments(
            output_dir=str(output_dir),
            per_device_train_batch_size=2,
            gradient_accumulation_steps=4,
            warmup_steps=10,
            num_train_epochs=epochs,
            learning_rate=2e-4,
            fp16=not torch.cuda.is_bf16_supported(),
            bf16=torch.cuda.is_bf16_supported(),
            logging_steps=10,
            eval_strategy="epoch" if val_ds else "no",
            save_strategy="epoch",
            optim="adamw_8bit",
            weight_decay=0.01,
            lr_scheduler_type="cosine",
            seed=42,
            report_to="none",
        ),
    )

    print("[4/5] 开始 QLoRA 微调训练 ...")
    trainer.train()
    model.save_pretrained(str(output_dir / "lora_adapter"))
    tokenizer.save_pretrained(str(output_dir / "lora_adapter"))

    if export_gguf:
        print("[5/5] 导出 Q4_K_M GGUF 模型以供本地 Ollama 零成本运行 ...")
        gguf_dir = output_dir / "ollama_gguf"
        model.save_pretrained_gguf(str(gguf_dir), tokenizer, quantization_method="q4_k_m")
        modelfile = gguf_dir / "Modelfile"
        modelfile.write_text(
            "FROM ./unsloth.Q4_K_M.gguf\n"
            "PARAMETER temperature 0.35\n"
            "PARAMETER num_ctx 4096\n"
            'SYSTEM "你是小追 (Aria)，Tracker System App 专属智能财务助手，支持中文/English/Bahasa Melayu。"\n',
            encoding="utf-8",
        )
        print(f"[OK] 完成！下载 {gguf_dir} 到本地后运行：ollama create tracker-aria-qwen2.5 -f Modelfile")


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description="QLoRA fine-tuning script for Tracker System Aria (Colab T4 ready).")
    parser.add_argument("--train", type=Path, default=root / "exports" / "openai_lora_train.jsonl")
    parser.add_argument("--val", type=Path, default=root / "exports" / "openai_lora_val.jsonl")
    parser.add_argument("--out", type=Path, default=root / "outputs" / "tracker-aria-qlora")
    parser.add_argument("--base-model", type=str, default="unsloth/Qwen2.5-7B-Instruct-bnb-4bit")
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--lora-r", type=int, default=16)
    parser.add_argument("--no-gguf", action="store_true")
    args = parser.parse_args()
    run_qlora_training(args.train, args.val, args.out, args.base_model, args.epochs, args.lora_r, not args.no_gguf)
