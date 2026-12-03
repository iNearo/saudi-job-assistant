// Any API the user brings: OpenAI-compatible chat completions (OpenRouter, Groq, DeepSeek, OpenAI,
// Together, Mistral, xAI, a local Ollama / LM Studio, ...). Runs ONLY in the service worker.
// Text only: PDFs are read in the browser first (like the built-in model).
import { UserFacingError } from './errors.js';

export const CUSTOM_PREFIX = 'custom:';
export const isCustom = (model) => typeof model === 'string' && model.startsWith(CUSTOM_PREFIX);

// Known providers by host (label + default base URL path). Anything else is tried as OpenAI-compatible.
const PROVIDERS = [
  { test: /anthropic\.com/, kind: 'claude', label: 'Claude (Anthropic)' },
  { test: /generativelanguage\.googleapis\.com|aistudio\.google\.com|ai\.google\.dev/, kind: 'gemini', label: 'Gemini (Google)' },
  { test: /openrouter\.ai/, label: 'OpenRouter', base: 'https://openrouter.ai/api/v1' },
  { test: /groq\.com/, label: 'Groq', base: 'https://api.groq.com/openai/v1' },
  { test: /deepseek\.com/, label: 'DeepSeek', base: 'https://api.deepseek.com/v1' },
  { test: /api\.openai\.com|openai\.com/, label: 'OpenAI', base: 'https://api.openai.com/v1' },
  { test: /together\.(ai|xyz)/, label: 'Together AI', base: 'https://api.together.xyz/v1' },
  { test: /mistral\.ai/, label: 'Mistral', base: 'https://api.mistral.ai/v1' },
  { test: /x\.ai/, label: 'xAI (Grok)', base: 'https://api.x.ai/v1' },
  { test: /cerebras\.ai/, label: 'Cerebras', base: 'https://api.cerebras.ai/v1' },
  { test: /fireworks\.ai/, label: 'Fireworks', base: 'https://api.fireworks.ai/inference/v1' },
  { test: /(localhost|127\.0\.0\.1):11434/, label: 'Ollama (على جهازك)' },
  { test: /(localhost|127\.0\.0\.1):1234/, label: 'LM Studio (على جهازك)' },
];

// Keys that identify their provider on their own (when the user pastes only a key).
const KEY_HINTS = [
  { test: /^sk-ant-/, kind: 'claude', label: 'Claude (Anthropic)' },
  { test: /^AIza/, kind: 'gemini', label: 'Gemini (Google)' },
  { test: /^sk-or-/, label: 'OpenRouter', base: 'https://openrouter.ai/api/v1' },
  { test: /^gsk_/, label: 'Groq', base: 'https://api.groq.com/openai/v1' },
  { test: /^xai-/, label: 'xAI (Grok)', base: 'https://api.x.ai/v1' },
];

/**
 * Work out what the user pasted: { kind: 'claude' | 'gemini' | 'custom', label, baseUrl }.
 * The base URL is the part before /chat/completions (e.g. https://api.groq.com/openai/v1).
 */
export function detectProvider(url, key) {
  const raw = String(url || '').trim();
  const k = String(key || '').trim();
  if (!raw) {
    const hint = KEY_HINTS.find((h) => h.test.test(k));
    if (!hint) throw new UserFacingError('الصق رابط الـ API (أو مفتاح نعرفه من شكله).');
    return { kind: hint.kind || 'custom', label: hint.label, baseUrl: hint.base || '' };
  }
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new UserFacingError('الرابط غير صحيح.'); }
  const local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
  if (u.protocol !== 'https:' && !local) throw new UserFacingError('لازم الرابط يبدأ بـ https (إلا لو على جهازك: localhost).');
  const known = PROVIDERS.find((p) => p.test.test(u.host));
  if (known?.kind) return { kind: known.kind, label: known.label, baseUrl: '' };
  // Strip endpoint paths people often paste; keep the API root.
  let path = u.pathname.replace(/\/+$/, '').replace(/\/(chat\/completions|completions|models|responses)$/, '');
  if (known?.base && (!path || path === '/')) return { kind: 'custom', label: known.label, baseUrl: known.base };
  if (!/\/v\d+(beta)?$|\/openai$|\/api\/v\d+$/.test(path) && /:(11434|1234)$/.test(u.host)) path = '/v1'; // local servers
  if (!path) path = '/v1';
  return { kind: 'custom', label: known?.label || u.hostname, baseUrl: `${u.origin}${path}` };
}

function headers(key) {
  const h = { 'content-type': 'application/json' };
  if (key) h.authorization = `Bearer ${key}`;
  return h;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const status = (text) => chrome.runtime.sendMessage({ target: 'ui', type: 'engineStatus', text }).catch(() => {});

async function request(url, init, label = 'الـ API') {
  for (let attempt = 0; ; attempt++) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 120000);
    let res;
    try {
      res = await fetch(url, { ...init, signal: abort.signal });
    } catch (err) {
      if (err?.name === 'AbortError') throw new UserFacingError(`${label} ما رد خلال دقيقتين.`);
      throw new UserFacingError(`ما قدرنا نتصل بـ ${label}. تأكد من الرابط والإنترنت.`);
    } finally { clearTimeout(timer); }
    const body = await res.json().catch(() => ({}));
    if (res.ok) return body;
    const msg = String(body?.error?.message || body?.message || body?.error || res.statusText || '');
    if ((res.status === 429 || res.status === 503) && attempt < 4) {
      const after = Number(res.headers.get('retry-after')) || 0;
      const wait = Math.min((after || 8 * (attempt + 1)) * 1000, 65000);
      status(`${label}: وصلنا حد الطلبات — ننتظر ${Math.ceil(wait / 1000)} ثانية ونكمل…`);
      await sleep(wait);
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new UserFacingError(`مفتاح ${label} غير صحيح أو ما عنده صلاحية.`);
    if (res.status === 404) throw Object.assign(new UserFacingError(`${label}: الرابط أو النموذج غير موجود (${msg.slice(0, 120)})`), { status: 404 });
    throw Object.assign(new UserFacingError(`خطأ من ${label} (${res.status}): ${msg.slice(0, 200)}`), { status: res.status, raw: msg });
  }
}

/** Models the API offers (ids), best effort — some providers don't list. */
export async function listModels(baseUrl, key) {
  const body = await request(`${baseUrl}/models`, { headers: headers(key) });
  const list = Array.isArray(body?.data) ? body.data : Array.isArray(body?.models) ? body.models : [];
  return list.map((m) => m.id || m.name).filter(Boolean).sort();
}

function toText(content) {
  if (typeof content === 'string') return content;
  return content.map((b) => {
    if (b.type === 'text') return b.text;
    throw new UserFacingError('هذا الـ API يقرأ نصوص بس — ارفع ملف PDF نصي.');
  }).join('\n\n');
}

function parseJson(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '').trim();
  for (const c of [t, t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)]) {
    try { const v = JSON.parse(c); if (v && typeof v === 'object') return v; } catch { /* next */ }
  }
  return null;
}

// Not every provider takes JSON-schema output: try the strict form, then plain JSON mode, then none.
const FORMATS = [
  (schema) => ({ response_format: { type: 'json_schema', json_schema: { name: 'result', schema, strict: false } } }),
  () => ({ response_format: { type: 'json_object' } }),
  () => ({}),
];
const formatMemo = new Map(); // baseUrl|model -> index of the format that worked

export async function customStructured({ baseUrl, key, model, system, content, schema, label }) {
  if (!baseUrl || !model) throw new UserFacingError('حدد رابط الـ API والنموذج من الإعدادات أولاً.');
  const memoKey = `${baseUrl}|${model}`;
  const prompt = `${toText(content)}\n\nReply with ONE JSON object only.`;
  const sys = `${system}\n\nOutput ONLY one JSON object that follows this JSON Schema:\n${JSON.stringify(schema)}`;
  let lastErr;
  for (let i = formatMemo.get(memoKey) ?? 0; i < FORMATS.length; i++) {
    let body;
    try {
      body = await request(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: headers(key),
        body: JSON.stringify({
          model,
          temperature: 0.2,
          messages: [{ role: 'system', content: sys }, { role: 'user', content: prompt }],
          ...FORMATS[i](schema),
        }),
      }, label);
    } catch (err) {
      // 400/422 = this output format isn't supported here: try the next one.
      if ((err.status === 400 || err.status === 422) && i < FORMATS.length - 1) { lastErr = err; continue; }
      throw err;
    }
    const choice = body.choices?.[0];
    const data = parseJson(choice?.message?.content);
    if (!data) { lastErr = new UserFacingError('رد النموذج ما كان JSON مفهوم. جرّب نموذج ثاني.'); continue; }
    formatMemo.set(memoKey, i);
    const u = body.usage || {};
    return { data, usage: { input_tokens: u.prompt_tokens || 0, output_tokens: u.completion_tokens || 0, custom: true } };
  }
  throw lastErr || new UserFacingError('ما قدرنا نقرأ رد النموذج.');
}
