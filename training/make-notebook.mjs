// Writes training/colab.ipynb (edit the cells here, then: node make-notebook.mjs).
import { writeFileSync } from 'node:fs';

const md = (s) => ({ cell_type: 'markdown', metadata: {}, source: s.trim() });
const code = (s) => ({ cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: s.trim() });

const cells = [
  md(`
# تدريب النموذج المدمج — مساعد التقديم الوظيفي

هذا الدفتر يسوي كل شي على Colab المجاني. يولّد بيانات وهمية بنموذج معلّم مفتوح، ويدرّب Qwen 3.5 بحجمين (0.8B و2B)، ويحوّلهم لصيغة المتصفح، ويرفعهم على Hugging Face.

**قبل ما تبدأ:**
1. **Runtime ← Change runtime type ← T4 GPU**
2. حط مفتاح Hugging Face (صلاحية **Write**) في **Secrets** (أيقونة المفتاح 🔑 على اليسار) باسم \`HF_TOKEN\`، وفعّل "Notebook access".
3. ارفع ملف \`colab-code.zip\` على Google Drive داخل مجلد \`sja-training\` (أو ارفعه لما يطلبه الدفتر).

**التشغيل:** اختر **Run all** وخلّ التبويب مفتوح. المراحل الثلاث بتمشي ورا بعض. كل التقدم ينحفظ في Drive، فلو انفصلت الجلسة، اختر **Run all** مرة ثانية وكل خطوة بتكمل من وين وقفت.
`),
  md('## الإعداد (شغّلها أول كل جلسة)'),
  code(`
# === Settings ===
PROFILES = 300          # synthetic CVs
JOBS = 600              # synthetic job ads
FORMS = 200             # synthetic application forms
TEACHER = "Qwen/Qwen2.5-7B-Instruct-AWQ"   # open teacher (Apache-2.0), fits a free T4
STUDENTS = {             # name -> (base model, context window = the extension's ctx for it)
    "0.8b": ("unsloth/Qwen3.5-0.8B", 4096),
    "2b":   ("unsloth/Qwen3.5-2B", 8192),
}
PREBUILT = {             # WebLLM's ready model for the same base (we reuse its config + wasm)
    "0.8b": "mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC",
    "2b":   "mlc-ai/Qwen3.5-2B-q4f16_1-MLC",
}
HF_REPO_PREFIX = "sja"   # uploads to <your-hf-user>/sja-qwen3.5-<size>-q4f16_1-MLC

from google.colab import drive
drive.mount("/content/drive")
import os, glob
WORK = "/content/drive/MyDrive/sja-training"
DATA = f"{WORK}/data"
os.makedirs(DATA, exist_ok=True)
print("work dir:", WORK)
`),
  md('## المرحلة 1 — توليد البيانات (تقريباً 2–4 ساعات)'),
  code(`
# Code: the project's training scripts + the extension's prompt modules (colab-code.zip).
import zipfile, shutil
zip_path = f"{WORK}/colab-code.zip"
if not os.path.exists(zip_path):
    from google.colab import files
    print("ارفع colab-code.zip")
    up = files.upload()
    shutil.move(next(iter(up)), zip_path)
shutil.rmtree("/content/sja", ignore_errors=True)
zipfile.ZipFile(zip_path).extractall("/content/sja")
print(os.listdir("/content/sja"))
`),
  code(`
# Node.js (runs the same prompt builders the extension uses) + vLLM (serves the teacher).
!curl -fsSL https://nodejs.org/dist/v22.12.0/node-v22.12.0-linux-x64.tar.xz | tar -xJ -C /opt
os.environ["PATH"] = "/opt/node-v22.12.0-linux-x64/bin:" + os.environ["PATH"]
!node --version
!pip install -q vllm
`),
  code(`
# Start the teacher as a local OpenAI-compatible server.
import subprocess, time, urllib.request
log = open("/content/vllm.log", "w")
server = subprocess.Popen(
    ["vllm", "serve", TEACHER, "--quantization", "awq", "--dtype", "half",
     "--max-model-len", "8192", "--gpu-memory-utilization", "0.92", "--port", "8000"],
    stdout=log, stderr=subprocess.STDOUT)
for _ in range(180):
    try:
        urllib.request.urlopen("http://localhost:8000/v1/models", timeout=2); print("teacher ready"); break
    except Exception:
        time.sleep(5)
else:
    print(open("/content/vllm.log").read()[-3000:]); raise SystemExit("teacher did not start")
os.environ.update(TEACHER_BASE_URL="http://localhost:8000/v1", TEACHER_MODEL=TEACHER, TEACHER_API_KEY="local", TEACHER_CONCURRENCY="16")
`),
  code(`
# Generate (each step resumes where it stopped).
%cd /content/sja/training
!node profiles.mjs {DATA}/profiles.jsonl {PROFILES}
!node synth.mjs jobs {DATA}/jobs.jsonl {JOBS}
!node synth.mjs forms {DATA}/forms.jsonl {FORMS}
!node synth.mjs inputs {DATA}/profiles.jsonl {DATA}/jobs.jsonl {DATA}/forms.jsonl {DATA}/inputs-1.jsonl
!node teacher.mjs {DATA}/inputs-1.jsonl {DATA}/teacher-1.jsonl
!node synth.mjs tailor {DATA}/teacher-1.jsonl {DATA}/profiles.jsonl {DATA}/jobs.jsonl {DATA}/inputs-2.jsonl
!node teacher.mjs {DATA}/inputs-2.jsonl {DATA}/teacher-2.jsonl
!node split.mjs {DATA}/teacher-1.jsonl,{DATA}/teacher-2.jsonl 40
`),
  md(`
**اختياري، بس ينصح فيه:** نزّل \`data/eval_review.jsonl\` من Drive، وراجعه في \`review.html\`، وبعدها ارفع \`eval.jsonl\` لنفس مجلد \`data\`. إذا ما رفعته، القياس بيكون على أجوبة المعلّم بدون مراجعة.

Run all يكمل للمرحلة 2 تلقائياً.
`),
  md('## المرحلة 2 — التدريب (تقريباً 1–3 ساعات لكل حجم)'),
  code(`
# Free the GPU: stop the teacher if it is still running in this session (Run all goes straight here).
!pkill -f "vllm serve" || true
import time; time.sleep(8)
!nvidia-smi --query-gpu=memory.used,memory.total --format=csv
!pip install -q unsloth
`),
  code(`
import json, torch
from datasets import Dataset
from unsloth import FastLanguageModel
from trl import SFTTrainer, SFTConfig

SUFFIX = "Reply with JSON only, matching the required schema."   # same as the extension
EMPTY_THINK = "<think>\\n\\n</think>\\n\\n"                          # WebLLM adds this before every answer
read = lambda p: [json.loads(l) for l in open(p, encoding="utf-8") if l.strip()]
train_rows = read(f"{DATA}/train.jsonl")
eval_path = f"{DATA}/eval.jsonl" if os.path.exists(f"{DATA}/eval.jsonl") else f"{DATA}/eval_review.jsonl"
eval_rows = read(eval_path)
print(len(train_rows), "train /", len(eval_rows), "eval from", os.path.basename(eval_path))

def prompt_text(tok, row):
    msgs = [{"role": "system", "content": row["system"]}, {"role": "user", "content": row["prompt"] + "\\n\\n" + SUFFIX}]
    try:
        p = tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True, enable_thinking=False)
    except TypeError:
        p = tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
    return p if p.endswith(EMPTY_THINK) else p + EMPTY_THINK

def train_one(name):
    base, ctx = STUDENTS[name]
    out_dir = f"{WORK}/merged-{name}"
    if os.path.exists(f"{out_dir}/config.json"):
        print(name, "already trained"); return
    model, tokenizer = FastLanguageModel.from_pretrained(model_name=base, max_seq_length=ctx, load_in_4bit=False, dtype=None)
    tok = getattr(tokenizer, "tokenizer", tokenizer)
    end = "<|im_end|>" if "<|im_end|>" in tok.get_vocab() else tok.eos_token
    model = FastLanguageModel.get_peft_model(
        model, r=32, lora_alpha=64, lora_dropout=0,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        use_gradient_checkpointing="unsloth")
    def to_pc(r):
        return {"prompt": prompt_text(tok, r), "completion": json.dumps(r["output"], ensure_ascii=False, separators=(",", ":")) + end}
    ds = Dataset.from_list([to_pc(r) for r in train_rows])
    ds = ds.filter(lambda x: len(tok(x["prompt"] + x["completion"]).input_ids) <= ctx)   # drop examples that don't fit
    bf16 = torch.cuda.is_bf16_supported()
    ckpt = f"{WORK}/ckpt-{name}"
    trainer = SFTTrainer(
        model=model, processing_class=tok, train_dataset=ds,
        args=SFTConfig(output_dir=ckpt, max_length=ctx, completion_only_loss=True,
                       per_device_train_batch_size=2, gradient_accumulation_steps=8, num_train_epochs=2,
                       learning_rate=2e-4, warmup_ratio=0.03, lr_scheduler_type="cosine",
                       fp16=not bf16, bf16=bf16, logging_steps=10, save_steps=100, save_total_limit=2,
                       report_to="none", seed=7))
    trainer.train(resume_from_checkpoint=bool(glob.glob(f"{ckpt}/checkpoint-*")))
    evaluate(name, model, tok, ctx)
    model.save_pretrained_merged(out_dir, tokenizer, save_method="merged_16bit")
    print(name, "->", out_dir)

def parse(text):
    t = text.replace(EMPTY_THINK, "").strip()
    for c in (t, t[t.find("{"): t.rfind("}") + 1]):
        try: return json.loads(c)
        except Exception: pass
    return None

def evaluate(name, model, tok, ctx, limit=120):
    FastLanguageModel.for_inference(model)
    stats = {}
    for r in eval_rows[:limit]:
        ids = tok(prompt_text(tok, r), return_tensors="pt", truncation=True, max_length=ctx - 1024).to(model.device)
        out = model.generate(**ids, max_new_tokens=1024, do_sample=False)
        got = parse(tok.decode(out[0][ids.input_ids.shape[1]:], skip_special_tokens=True))
        s = stats.setdefault(r["task"], {"n": 0, "valid_json": 0, "agree": 0})
        s["n"] += 1; s["valid_json"] += got is not None
        want = r["output"]
        if got and r["task"] == "analyzeJob": s["agree"] += got.get("verdict") == want.get("verdict")
        elif got and r["task"] == "screenTitles": s["agree"] += set(got.get("keep", [])) == set(want.get("keep", []))
        elif got: s["agree"] += got == want
    print(f"== {name} on {os.path.basename(eval_path)} ==")
    for t, s in stats.items(): print(f"{t:22s} n={s['n']:3d}  valid JSON {s['valid_json']/s['n']:.0%}  matches answer {s['agree']/s['n']:.0%}")
    json.dump(stats, open(f"{WORK}/eval-{name}.json", "w"), indent=1)
    FastLanguageModel.for_training(model)
`),
  code(`
train_one("0.8b")
`),
  md('إذا انفصلت الجلسة قبل ما يخلص 2B: اختر **Run all** مرة ثانية. البيانات و0.8B ما ينعادون.'),
  code(`
train_one("2b")
`),
  md('## المرحلة 3 — التحويل لصيغة المتصفح والرفع على Hugging Face'),
  code(`
!pip install -q --pre -U -f https://mlc.ai/wheels mlc-llm-nightly-cpu mlc-ai-nightly-cpu
!pip install -q -U huggingface_hub
`),
  code(`
import shutil, subprocess
from google.colab import userdata
from huggingface_hub import HfApi, snapshot_download
api = HfApi(token=userdata.get("HF_TOKEN"))
user = api.whoami()["name"]

for name in STUDENTS:
    merged = f"{WORK}/merged-{name}"
    if not os.path.exists(f"{merged}/config.json"):
        print("skip", name, "(not trained)"); continue
    out = f"/content/mlc-{name}"
    shutil.rmtree(out, ignore_errors=True)
    subprocess.run(["mlc_llm", "convert_weight", merged, "--quantization", "q4f16_1", "-o", out], check=True)
    # Same architecture and quantization as WebLLM's prebuilt model -> reuse its chat config,
    # tokenizer files and compiled wasm; only the weights are ours.
    ref = snapshot_download(PREBUILT[name], allow_patterns=["*.json", "*.txt", "*.model", "*.tiktoken"])
    for f in os.listdir(ref):
        if f.startswith(("ndarray-cache", "tensor-cache")):   # weight index: keep ours
            continue
        shutil.copy(os.path.join(ref, f), os.path.join(out, f))
    repo = f"{user}/{HF_REPO_PREFIX}-qwen3.5-{name}-q4f16_1-MLC"
    api.create_repo(repo, exist_ok=True)
    api.upload_folder(folder_path=out, repo_id=repo, commit_message="trained job-assistant model")
    print("uploaded:", f"https://huggingface.co/{repo}")
print("أرسل اسم مستخدمك في Hugging Face عشان نضيف النماذج للإضافة:", user)
`),
];

const nb = {
  nbformat: 4, nbformat_minor: 0,
  metadata: { accelerator: 'GPU', colab: { provenance: [], gpuType: 'T4' }, kernelspec: { name: 'python3', display_name: 'Python 3' }, language_info: { name: 'python' } },
  cells: cells.map((c) => ({ ...c, source: c.source.split('\n').map((l, i, a) => (i < a.length - 1 ? `${l}\n` : l)) })),
};
writeFileSync(new URL('./colab.ipynb', import.meta.url), JSON.stringify(nb, null, 1));
console.log(`wrote colab.ipynb (${cells.length} cells)`);
