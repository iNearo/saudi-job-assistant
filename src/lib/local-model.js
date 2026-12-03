// Client for the built-in model (runs in the offscreen document, see src/offscreen/).
// Used from the service worker only. Model ids are written as "local:<WebLLM model id>".
import { UserFacingError } from './errors.js';

export const LOCAL_PREFIX = 'local:';
export const isLocal = (model) => typeof model === 'string' && model.startsWith(LOCAL_PREFIX);

// Base models until our fine-tuned one ships (all multilingual Qwen, Arabic included).
// ctx = context window (tokens). It drives the memory beyond the weights (KV cache), so smaller
// models get a smaller window and their inputs are trimmed to fit (see fitToBudget).
// Our fine-tuned models (training/colab.ipynb uploads them). Set the Hugging Face user once
// they're uploaded; they then appear first and become the default. Each reuses the compiled
// WebGPU library of the base model it was trained from (same architecture and quantization).
const TRAINED_HF_USER = '';
const TRAINED = TRAINED_HF_USER ? [
  { id: 'SJA-Qwen3.5-2B-q4f16_1-MLC', label: 'المدرّب — 2B (الأدق لمهام التقديم، ~2.3GB)', ctx: 8192, out: 3072,
    custom: { url: `https://huggingface.co/${TRAINED_HF_USER}/sja-qwen3.5-2b-q4f16_1-MLC`, base: 'Qwen3.5-2B-q4f16_1-MLC' } },
  { id: 'SJA-Qwen3.5-0.8B-q4f16_1-MLC', label: 'المدرّب — 0.8B (للأجهزة الضعيفة، ~1.6GB)', ctx: 4096, out: 1536,
    custom: { url: `https://huggingface.co/${TRAINED_HF_USER}/sja-qwen3.5-0.8b-q4f16_1-MLC`, base: 'Qwen3.5-0.8B-q4f16_1-MLC' } },
] : [];

export const LOCAL_MODELS = [
  ...TRAINED,
  { id: 'Qwen3.5-4B-q4f16_1-MLC', label: 'Qwen 3.5 — 4B (الأدق — افتراضي، يحتاج كرت ~4GB)', ctx: 8192, out: 3072, smaller: 'Qwen3.5-2B-q4f16_1-MLC' },
  { id: 'Qwen3.5-2B-q4f16_1-MLC', label: 'Qwen 3.5 — 2B (متوازن، ~2.3GB)', ctx: 8192, out: 3072, smaller: 'Qwen3.5-0.8B-q4f16_1-MLC' },
  { id: 'Qwen3.5-0.8B-q4f16_1-MLC', label: 'Qwen 3.5 — 0.8B (للأجهزة المتوسطة، ~1.6GB)', ctx: 4096, out: 1536, smaller: 'Qwen3-0.6B-q4f16_1-MLC' },
  // Lightest that still reads Arabic well and keeps to JSON: ~0.4GB download, ~1.4GB GPU memory, fastest.
  { id: 'Qwen3-0.6B-q4f16_1-MLC', label: 'Qwen 3 — 0.6B (خفيف وسريع — للأجهزة الضعيفة، ~1.4GB)', ctx: 4096, out: 1536, smaller: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC' },
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', label: 'Qwen 2.5 — 0.5B (~1GB — أقل دقة)', ctx: 4096, out: 1536, smaller: 'Llama-3.2-1B-Instruct-q4f16_1-MLC' },
  // Not Qwen, and lighter on graphics memory:
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 — 1B من Meta (خفيف، ~0.9GB — يفهم العربي بشكل مقبول)', ctx: 4096, out: 1536, smaller: 'gemma3-1b-it-q4f16_1-MLC' },
  { id: 'gemma3-1b-it-q4f16_1-MLC', label: 'Gemma 3 — 1B من Google (أخف، ~0.7GB — يحتاج كرت يدعم f16)', ctx: 4096, out: 1536, smaller: 'SmolLM2-360M-Instruct-q4f16_1-MLC' },
  { id: 'SmolLM2-360M-Instruct-q4f16_1-MLC', label: 'SmolLM2 — 360M (الأخف جداً، ~0.4GB — إنجليزي بس، دقته ضعيفة)', ctx: 4096, out: 1536 },
];
export const DEFAULT_LOCAL_MODEL = LOCAL_MODELS[0].id;
const specFor = (id) => LOCAL_MODELS.find((m) => m.id === id) || { ctx: 4096, out: 1536 };

// Rough token estimate that errs high (Arabic ≈ 2.5 chars/token, English ≈ 4).
export const estimateTokens = (s) => Math.ceil(String(s || '').length / 2.8);
const MIN_BLOCK = 400; // never cut a block below this many characters

/**
 * Trim text blocks so system + prompt + answer fit the model's window.
 * Cuts the longest block first (usually the job ad or page text), keeping its beginning.
 */
export function fitToBudget(blocks, budgetTokens) {
  const out = blocks.slice();
  let over = out.reduce((n, b) => n + estimateTokens(b), 0) - budgetTokens;
  while (over > 0) {
    let i = -1;
    out.forEach((b, j) => { if (b.length > MIN_BLOCK && (i < 0 || b.length > out[i].length)) i = j; });
    if (i < 0) break; // nothing left to trim
    const cutChars = Math.min(out[i].length - MIN_BLOCK, Math.ceil(over * 2.8) + 50);
    out[i] = `${out[i].slice(0, out[i].length - cutChars)}…`;
    over = out.reduce((n, b) => n + estimateTokens(b), 0) - budgetTokens;
  }
  return out;
}

const OFFSCREEN_URL = 'offscreen/offscreen.html';
let creating = null;

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  creating ||= chrome.offscreen
    .createDocument({ url: OFFSCREEN_URL, reasons: ['WORKERS'], justification: 'Runs the built-in AI model on the GPU (WebGPU).' })
    .finally(() => { creating = null; });
  await creating;
}

// A generation that takes longer than this means the device can't really run this size.
// Chrome stops the background worker if one request runs past 5 minutes, so one generation
// gets 3 at most — a slow device then steps down a size on the NEXT request (see localStructured).
const GENERATE_TIMEOUT_MS = 3 * 60 * 1000;
// Below this decode speed a run of dozens of jobs takes hours: use a smaller size from now on.
const MIN_TOKENS_PER_S = 4;

async function call(msg) {
  await ensureOffscreen();
  const spec = specFor(msg.modelId);
  const request = chrome.runtime.sendMessage({ target: 'offscreen', contextWindow: spec.ctx, custom: spec.custom, ...msg });
  let timer;
  const res = msg.type !== 'localGenerate' ? await request : await Promise.race([
    request,
    new Promise((resolve) => { timer = setTimeout(() => resolve({ ok: false, error: 'TOO_SLOW' }), GENERATE_TIMEOUT_MS); }),
  ]).finally(() => clearTimeout(timer));
  if (!res?.ok) {
    const e = String(res?.error || 'unknown');
    if (e === 'TOO_SLOW') {
      chrome.runtime.sendMessage({ target: 'offscreen', type: 'localInterrupt' }).catch(() => {});
      throw Object.assign(new UserFacingError('النموذج المدمج بطيء جداً على جهازك — بنستخدم حجم أصغر.'), { tooBig: true, slow: true });
    }
    if (e.includes('NO_WEBGPU')) throw new UserFacingError('جهازك أو متصفحك ما يدعم WebGPU — النموذج المدمج ما يشتغل هنا. استخدم Claude من الإعدادات.');
    const tooBig = (message) => Object.assign(new UserFacingError(message), { tooBig: true }); // caller may step down a size
    if (/NEEDS_F16/.test(e)) throw tooBig('هذا النموذج يحتاج كرت شاشة أحدث (f16) — بنستخدم الأخف بعده.');
    if (/DEVICE_REMOVED|DEVICE_HUNG|requestDevice/i.test(e)) throw tooBig('كرت الشاشة توقف (غالباً ذاكرته ما كفّت). سكّر Chrome كامل وافتحه من جديد وجرّب، أو استخدم نموذج أصغر أو Claude.');
    if (/out of memory|OOM|allocate|device lost|exceeds|maxBufferSize|maxStorageBufferBindingSize/i.test(e)) throw tooBig('ذاكرة كرت الشاشة ما تكفي حتى لأصغر نموذج. استخدم Claude من الإعدادات.');
    if (/fetch|network|Failed to fetch/i.test(e)) throw new UserFacingError('ما قدرنا ننزّل النموذج المدمج. تأكد من الإنترنت (التنزيل مرة وحدة بس).');
    throw new UserFacingError(`خطأ في النموذج المدمج: ${e}`);
  }
  return res;
}

// Anthropic-style content blocks -> text blocks. Files need OCR/PDF reading (later stage).
function textBlocks(content) {
  if (typeof content === 'string') return [content];
  return content.map((b) => {
    if (b.type === 'text') return b.text;
    throw new UserFacingError('قراءة الملفات (PDF والصور) ما زالت تحتاج Claude — النموذج المدمج يقرأ النصوص بس حالياً.');
  });
}

// Qwen replies may start with an (empty) <think></think> block or wrap JSON in ``` fences.
export function parseJson(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '').trim();
  for (const candidate of [t, t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)]) {
    try { const v = JSON.parse(candidate); if (v && typeof v === 'object') return v; } catch { /* next */ }
  }
  return null;
}

// Too big for this device -> remember the next smaller size and use it from now on (4B -> 2B -> 0.8B).
async function stepDown(modelId) {
  const smaller = specFor(modelId).smaller;
  if (!smaller) return '';
  const { settings = {} } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: { ...settings, localModel: smaller } });
  return smaller;
}

export async function localStructured(args) {
  try {
    return await localStructuredOnce(args);
  } catch (err) {
    const smaller = err?.tooBig ? await stepDown(args.model.slice(LOCAL_PREFIX.length)) : '';
    // Too slow: the time this request had is used up; the caller retries and gets the smaller size.
    if (!smaller || err.slow) throw err;
    return localStructured({ ...args, model: LOCAL_PREFIX + smaller });
  }
}

async function localStructuredOnce({ model, system, content, schema }) {
  const modelId = model.slice(LOCAL_PREFIX.length);
  const spec = specFor(modelId);
  const suffix = 'Reply with JSON only, matching the required schema.';
  // Room for the prompt = window − answer − system − schema (used if we fall back to unconstrained) − margin.
  const budget = spec.ctx - spec.out - estimateTokens(system) - estimateTokens(JSON.stringify(schema)) - 150;
  const prompt = `${fitToBudget(textBlocks(content), Math.max(budget, 300)).join('\n\n')}\n\n${suffix}`;
  const res = await call({ type: 'localGenerate', modelId, system, prompt, schema, maxTokens: spec.out });
  if (res.finish === 'length') throw new UserFacingError('رد النموذج المدمج طويل وانقطع. جرّب مرة ثانية.');
  const data = parseJson(res.text);
  if (!data) {
    const peek = res.text.replace(/\s+/g, ' ').slice(0, 120);
    throw new UserFacingError(`النموذج المدمج رجّع رد غير مفهوم. جرّب مرة ثانية. (بداية الرد: ${peek || 'فاضي'})`);
  }
  const u = res.usage || {};
  // Works but crawls (weak GPU, or running on the integrated one): next calls use a smaller size.
  const tps = u.extra?.decode_tokens_per_s;
  if (tps && tps < MIN_TOKENS_PER_S && (u.completion_tokens || 0) > 20) await stepDown(modelId);
  return { data, usage: { input_tokens: u.prompt_tokens || 0, output_tokens: u.completion_tokens || 0, local: true } };
}

/** Download (first time) + load the model, then run one small Arabic test. */
export async function testLocal(modelId) {
  // Load the chosen size; if the device can't hold it, step down until one fits.
  for (;;) {
    try { await call({ type: 'localLoad', modelId }); break; } catch (err) {
      const smaller = err?.tooBig ? await stepDown(modelId) : '';
      if (!smaller) throw err;
      modelId = smaller;
    }
  }
  const schema = {
    type: 'object',
    properties: { city: { type: 'string' }, isEngineering: { type: 'boolean' } },
    required: ['city', 'isEngineering'],
    additionalProperties: false,
  };
  const t0 = Date.now();
  const { data } = await localStructured({
    model: LOCAL_PREFIX + modelId,
    system: 'You read job ads (Arabic or English) and answer in JSON.',
    content: 'إعلان: مطلوب مهندس كهرباء للعمل في مدينة جدة، خبرة 3 سنوات. استخرج المدينة (بالإنجليزي) وهل الوظيفة هندسية.',
    schema,
  });
  return { data, ms: Date.now() - t0, modelId };
}
