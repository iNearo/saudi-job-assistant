// Hosts the built-in (local) model. Runs in an offscreen document because it needs WebGPU
// and must outlive the service worker's idle timeouts. Only the service worker talks to it.
import { CreateMLCEngine, prebuiltAppConfig } from '@mlc-ai/web-llm';

let engine = null;
let loadedId = '';
let loading = null;
let queue = Promise.resolve(); // one generation at a time (the GPU can't run two)

const progress = (text, value) =>
  chrome.runtime.sendMessage({ target: 'ui', type: 'localProgress', text, value }).catch(() => {});

// WebLLM always asks for the "high-performance" GPU. On laptops with two GPUs a small discrete
// card (e.g. 2GB MX250) can run out of memory and crash; the integrated GPU shares system RAM
// and can hold the model. We steer the adapter choice here and fall back automatically.
let gpuPreference = 'high-performance';
if (navigator.gpu) {
  const requestAdapter = navigator.gpu.requestAdapter.bind(navigator.gpu);
  navigator.gpu.requestAdapter = (opts = {}) => requestAdapter({ ...opts, powerPreference: gpuPreference });
}
const GPU_FAILURE = /DEVICE_REMOVED|DEVICE_HUNG|requestDevice|device lost|out of memory|OOM|allocate|compatible GPU/i;

// A fine-tuned model = our weights (custom.url) + the prebuilt base model's compiled library.
function appConfigFor(modelId, custom) {
  if (!custom) return undefined;
  const base = prebuiltAppConfig.model_list.find((m) => m.model_id === custom.base);
  if (!base) throw new Error(`unknown base model ${custom.base}`);
  return {
    ...prebuiltAppConfig,
    model_list: [...prebuiltAppConfig.model_list, { ...base, model: custom.url, model_id: modelId }],
  };
}

// q4f16 builds need the GPU's "shader-f16" feature; older cards (e.g. NVIDIA Pascal / MX250) lack it
// and fail after the download. Those get the q4f32 build of the same model.
let hasF16 = null;
async function runnableId(modelId) {
  if (!modelId.includes('q4f16_1') || currentCustom) return modelId;
  if (hasF16 === null) {
    const adapter = await navigator.gpu.requestAdapter();
    hasF16 = !!adapter?.features.has('shader-f16');
  }
  if (hasF16) return modelId;
  const f32 = modelId.replace('q4f16_1', 'q4f32_1');
  // Some models (Gemma 3) come only in f16: on this card they can't run, so the caller steps down.
  if (!prebuiltAppConfig.model_list.some((m) => m.model_id === f32)) throw new Error('NEEDS_F16');
  return f32;
}

let currentCustom;
async function load(modelId, contextWindow) {
  modelId = await runnableId(modelId);
  return CreateMLCEngine(modelId, {
    appConfig: appConfigFor(modelId, currentCustom),
    initProgressCallback: (r) => progress(r.text, r.progress),
  }, { context_window_size: contextWindow });
}

async function ensure(modelId, contextWindow, custom) {
  if (custom !== undefined) currentCustom = custom;
  if (engine && loadedId === modelId) return engine;
  if (loading) await loading.catch(() => {});
  if (engine && loadedId === modelId) return engine;
  if (!navigator.gpu) throw new Error('NO_WEBGPU');
  loading = (async () => {
    if (engine) { await engine.unload().catch(() => {}); engine = null; }
    try {
      engine = await load(modelId, contextWindow);
    } catch (err) {
      if (gpuPreference === 'low-power' || !GPU_FAILURE.test(String(err?.message || err))) throw err;
      gpuPreference = 'low-power'; // try the integrated GPU
      progress('كرت الشاشة ما تحمّل — نجرب معالج الرسوميات المدمج…', 0);
      engine = await load(modelId, contextWindow);
    }
    loadedId = modelId;
    return engine;
  })();
  try { return await loading; } finally { loading = null; }
}

// Grammar-engine failures inside WebLLM (not the model's fault): recoverable by reloading.
const GRAMMAR_BUG = /deleted object|GrammarMatcher|grammar matcher/i;

async function complete(eng, { system, prompt, schema, maxTokens }, constrained) {
  const reply = await eng.chat.completions.create({
    messages: [
      { role: 'system', content: constrained ? system : `${system}\n\nOutput ONLY one JSON object that follows this JSON Schema:\n${JSON.stringify(schema)}` },
      { role: 'user', content: prompt },
    ],
    temperature: 0.2,
    max_tokens: maxTokens,
    ...(constrained ? { response_format: { type: 'json_object', schema: JSON.stringify(schema) } } : {}),
    extra_body: { enable_thinking: false },
  });
  const choice = reply.choices[0];
  let text = choice.message.content || '';
  if (!constrained) { // pull the JSON object out of free text
    const a = text.indexOf('{');
    const b = text.lastIndexOf('}');
    text = a >= 0 && b > a ? text.slice(a, b + 1) : text;
  }
  return { text, finish: choice.finish_reason, usage: reply.usage };
}

async function generate(msg) {
  const eng = await ensure(msg.modelId, msg.contextWindow, msg.custom ?? null);
  try {
    return await complete(eng, msg, true);
  } catch (err) {
    const m = String(err?.message || err);
    if (GPU_FAILURE.test(m) && gpuPreference !== 'low-power') {
      // The card crashed mid-generation (usually memory): move to the integrated GPU and retry.
      await eng.unload().catch(() => {});
      engine = null; loadedId = ''; gpuPreference = 'low-power';
      progress('كرت الشاشة ما تحمّل — نجرب معالج الرسوميات المدمج…', 0);
      return complete(await ensure(msg.modelId, msg.contextWindow, msg.custom ?? null), msg, true);
    }
    if (!GRAMMAR_BUG.test(m)) throw err;
    // Reload the engine and try once more; if the grammar engine still fails, go unconstrained.
    await eng.unload().catch(() => {});
    engine = null; loadedId = '';
    const fresh = await ensure(msg.modelId, msg.contextWindow, msg.custom ?? null);
    try {
      return await complete(fresh, msg, true);
    } catch (err2) {
      if (!GRAMMAR_BUG.test(String(err2?.message || err2))) throw err2;
      return complete(fresh, msg, false);
    }
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== 'offscreen') return false;
  if (msg.type === 'localInterrupt') { // the service worker gave up waiting (GPU too slow or hung)
    try { engine?.interruptGenerate(); } catch { /* nothing running */ }
    sendResponse({ ok: true });
    return false;
  }
  const run = async () => {
    if (msg.type === 'localGenerate') return { ok: true, ...(await generate(msg)) };
    if (msg.type === 'localLoad') { await ensure(msg.modelId, msg.contextWindow, msg.custom ?? null); return { ok: true }; }
    if (msg.type === 'localStatus') return { ok: true, loadedId, webgpu: !!navigator.gpu, gpu: gpuPreference };
    return { ok: false, error: `unknown ${msg.type}` };
  };
  const job = queue.then(run, run);
  queue = job.catch(() => {});
  job.then(sendResponse, (err) => sendResponse({ ok: false, error: String(err?.message || err) }));
  return true;
});
