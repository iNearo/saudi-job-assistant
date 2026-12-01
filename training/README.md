# تدريب النموذج المدمج

النموذج الأساس: **Qwen 3.5 – 2B** (متعدد اللغات ويفهم عربي). ندرّبه بطريقة LoRA على مهام الإضافة، ونحوّله لصيغة WebLLM عشان يشتغل في المتصفح.

> جهاز التطوير الحالي (MX250 بذاكرة 2GB) **ما يكفي للتدريب**.

## الطريقة الأسهل: دفتر Colab واحد (مجاني)

[`colab.ipynb`](colab.ipynb) يسوي كل شي على كرت T4 المجاني، وما يحتاج أي مزوّد مدفوع:

1. **حضّر الكود:** شغّل `npm run pack:colab`، يطلع لك `training/colab-code.zip`. ارفعه على Google Drive داخل مجلد `sja-training`.
2. **افتح الدفتر في Colab:** من colab.research.google.com ← Upload، واختر `colab.ipynb`. بعدها:
   - اختر **T4 GPU**.
   - حط مفتاح Hugging Face (صلاحية Write) في Secrets باسم `HF_TOKEN`.
3. **المرحلة 1 (البيانات):**
   - المعلّم: Qwen2.5-7B (ترخيص Apache 2.0)، يشتغل داخل Colab.
   - يولّد: 300 سيرة، و600 إعلان، و200 نموذج تقديم، وأجوبة كل المهام.
   - البناء: بنفس كود الطلبات حق الإضافة.
4. **المرحلة 2 (التدريب):** يدرّب 0.8B و2B، ويقيسهم على أمثلة الاختبار.
5. **المرحلة 3 (التحويل والرفع):** يحوّل النماذج لصيغة المتصفح، ويرفعها على Hugging Face.
6. **ربطها بالإضافة:** أرسل اسم مستخدمك في Hugging Face، ويتحط في `TRAINED_HF_USER` داخل `src/lib/local-model.js`. كذا النماذج المدرّبة تطلع أول خيار في الإضافة.

كل مرحلة في جلسة لحالها، والتقدم ينحفظ في Drive. لو انفصل Colab، شغّل نفس المرحلة مرة ثانية وبيكمل من وين وقف.

**حدود البيانات الوهمية:** خطوات صفحات التقديم (`applyStep`) ما تتولد، لأنها تحتاج صفحات حقيقية. تقدر تضيفها بعدين من المدخلات اللي تجمعها الإضافة (الخطوات تحت).

## الطريقة اليدوية

## 1. البيانات — `data/train.jsonl` و `data/eval.jsonl`

كل سطر مثال واحد:

```json
{"task":"applyStep","system":"<نفس system prompt حق الإضافة>","prompt":"<نفس نص الطلب>","output":{...الجواب الصحيح...}}
```

| المهمة (`task`) | الحد الأدنى المقترح |
|---|---|
| applyStep, planFormFill | 3,000 |
| screenTitles | 2,000 |
| analyzeJob | 3,000 |
| tailorResume | 1,500 |
| generateSearchProfile | 500 |

**المصدر المعتمد:** مدخلات حقيقية من الإضافة، والأجوبة يطلعها نموذج مفتوح بترخيص يسمح بالتدريب على مخرجاته. ردود Claude **ما تُستخدم**.

### الخطوات

1. **اجمع المدخلات:** في الإضافة: الإعدادات ← المفتاح والنموذج ← فعّل **اجمع أمثلة تدريب**، وشغّل الإضافة عادي. بعدها صدّرها بزر **صدّر الأمثلة** وحطّ الملف في `training/data/`.
   الاسم والإيميل والجوال والعنوان والهوية والآيبان تتبدل بقيم وهمية **قبل** الحفظ.
2. **جهّز المعلّم** (أي مزوّد متوافق مع OpenAI، أو سيرفر vLLM خاص فيك):
   ```powershell
   $env:TEACHER_BASE_URL = "https://<provider>/v1"; $env:TEACHER_MODEL = "<open model>"; $env:TEACHER_API_KEY = "<key>"
   ```
3. **ولّد سير وهمية متنوعة:** 34 مجال، و5 مستويات خبرة، و16 مدينة، وجنسيات ومؤهلات وأنماط سيرة مختلفة. كلها خيالية.
   ```powershell
   node profiles.mjs data/profiles.jsonl 300
   ```
4. **ضاعف المدخلات بالسير الوهمية:** كل إعلان أو صفحة تقديم حقيقية تنعاد مع 3 مرشحين مختلفين:
   ```powershell
   node augment.mjs data/training-inputs-YYYY-MM-DD.jsonl data/profiles.jsonl data/inputs-augmented.jsonl 3
   ```
5. **ولّد الأجوبة:**
   ```powershell
   node teacher.mjs data/inputs-augmented.jsonl data/teacher.jsonl
   ```
   تقدر توقفه وتكمله بعدين، والأمثلة اللي خلصت ما تنعاد.
6. **قسّمها:** `node split.mjs data/teacher.jsonl 40` يطلع لك `train.jsonl`، و`eval_review.jsonl` فيه 40 مثال لكل مهمة. الاختبار من المدخلات **الحقيقية** بس، والنسخ الوهمية من نفس الإعلان ما تدخل التدريب، عشان القياس يكون صادق.
7. **راجع أمثلة الاختبار:** افتح `review.html` في المتصفح وحمّل `eval_review.jsonl`. صحّح أي جواب غلط واضغط "صح"، وبعدها صدّر `eval.jsonl`.

> المدخلات اللي انجمعت قبل هذي النسخة ما فيها قالب، فما تتضاعف بالسير الوهمية. اجمع من جديد بعد تحديث الإضافة.

## 2. التدريب

```bash
pip install -U "transformers>=5" "trl>=0.24" "peft>=0.17" datasets accelerate
python finetune.py --data data/train.jsonl --eval data/eval.jsonl --out out/
# للأجهزة الضعيفة (يكفيه Colab المجاني):
python finetune.py --base Qwen/Qwen3.5-0.8B --max-length 4096 --data data/train.jsonl --eval data/eval.jsonl --out out/
```

## 3. التحويل لصيغة المتصفح (MLC / WebLLM)

نحوّل الأوزان بس. ملف التشغيل (`.wasm`) نعيد استخدامه من نموذج Qwen 3.5 – 2B الجاهز في WebLLM، لأن البنية والضغط نفسهم.

```bash
pip install --pre mlc-llm-nightly-cpu mlc-ai-nightly-cpu -f https://mlc.ai/wheels
mlc_llm convert_weight out/merged --quantization q4f16_1 -o mlc/SJA-Qwen3.5-2B-q4f16_1-MLC
# انسخ mlc-chat-config.json من النموذج الجاهز Qwen3.5-2B-q4f16_1-MLC (نفس conv_template)، وبعدها:
mlc_llm gen_config out/merged --quantization q4f16_1 --conv-template <نفس قيمة النموذج الجاهز> -o mlc/SJA-Qwen3.5-2B-q4f16_1-MLC
```

ارفع المجلد على Hugging Face، وأضفه في `src/lib/local-model.js` كنموذج مخصص: `model` = رابط الأوزان، و`model_lib` = نفس ملف wasm حق Qwen3.5-2B الجاهز.

## 4. القياس قبل النشر

النسخة المدرّبة ما تنضاف للإضافة إلا إذا حققت شروط "متى نعتبره جاهز" في `PLAN.md`، على مجموعة `eval`.
