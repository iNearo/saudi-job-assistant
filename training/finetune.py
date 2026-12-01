"""LoRA fine-tune of the base model on the extension's tasks.

Run on a rented GPU (RunPod / Lambda / Colab Pro, 24GB+ VRAM), not on the laptop:
    pip install -U "transformers>=5" "trl>=0.24" "peft>=0.17" datasets accelerate
    python finetune.py --data data/train.jsonl --eval data/eval.jsonl --out out/

Each JSONL line: {"task": "...", "system": "...", "prompt": "...", "output": {...}}
(the same system prompt + user text the extension sends, and the correct JSON answer).
"""
import argparse
import json

import torch

from datasets import load_dataset
from peft import LoraConfig
from transformers import AutoModelForCausalLM, AutoTokenizer
from trl import SFTConfig, SFTTrainer

BASE = "Qwen/Qwen3.5-2B"  # keep in sync with DEFAULT_LOCAL_MODEL in src/lib/local-model.js
SUFFIX = "\n\nReply with JSON only, matching the required schema."  # same as local-model.js


def to_messages(row):
    return {
        "messages": [
            {"role": "system", "content": row["system"]},
            {"role": "user", "content": row["prompt"] + SUFFIX},
            {"role": "assistant", "content": json.dumps(row["output"], ensure_ascii=False, separators=(",", ":"))},
        ]
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--eval", required=True)
    ap.add_argument("--out", default="out")
    ap.add_argument("--epochs", type=float, default=2)
    ap.add_argument("--base", default=BASE, help="e.g. Qwen/Qwen3.5-0.8B for weak devices (fits a free Colab T4)")
    ap.add_argument("--max-length", type=int, default=8192, help="4096 for 0.8B / 0.5B (= their window in the extension)")
    args = ap.parse_args()

    ds = load_dataset("json", data_files={"train": args.data, "eval": args.eval})
    ds = ds.map(to_messages, remove_columns=ds["train"].column_names)

    tok = AutoTokenizer.from_pretrained(args.base)
    bf16 = torch.cuda.is_bf16_supported()  # T4 (free Colab) has no bf16 -> fp16
    model = AutoModelForCausalLM.from_pretrained(args.base, torch_dtype=torch.bfloat16 if bf16 else torch.float16, device_map="auto")

    trainer = SFTTrainer(
        model=model,
        processing_class=tok,
        train_dataset=ds["train"],
        eval_dataset=ds["eval"],
        peft_config=LoraConfig(r=32, lora_alpha=64, lora_dropout=0.05, target_modules="all-linear", task_type="CAUSAL_LM"),
        args=SFTConfig(
            output_dir=args.out,
            num_train_epochs=args.epochs,
            per_device_train_batch_size=4,
            gradient_accumulation_steps=4,
            learning_rate=2e-4,
            max_length=args.max_length,  # = the model's ctx in src/lib/local-model.js
            assistant_only_loss=True,  # learn the answers, not the prompts
            eval_strategy="epoch",
            save_strategy="epoch",
            logging_steps=20,
            bf16=bf16,
            fp16=not bf16,
        ),
    )
    trainer.train()

    # Merge LoRA into the base weights so MLC can convert a plain model.
    merged = trainer.model.merge_and_unload()
    merged.save_pretrained(f"{args.out}/merged", safe_serialization=True)
    tok.save_pretrained(f"{args.out}/merged")
    print(f"merged model -> {args.out}/merged")


if __name__ == "__main__":
    main()
