// Google Gemini (free tier) client. Runs ONLY in the background service worker.
// Same prompts and JSON schemas as the Claude path; files (PDF / images) are sent as-is.
// Free tier: no Google Search grounding (company web search still needs Claude), and Google
// may use free-tier content to improve its products — so sensitive fields are never sent
// to unknown employers anyway (see SENSITIVE_FIELD in the service worker).
import { UserFacingError } from './errors.js';

export const GEMINI_PREFIX = 'gemini-';
export const isGemini = (model) => typeof model === 'string' && model.startsWith(GEMINI_PREFIX);

// Free-tier models. Each model has its own daily quota, so light steps go to Flash-Lite and
// the judgement-heavy ones to Flash — spreading a run over both quotas.
export const GEMINI_STRONG = 'gemini-3.8-flash';
export const GEMINI_LIGHT = 'gemini-3.5-flash-lite';

const ENDPOINT = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

// Anthropic-style content blocks -> Gemini parts.
function toParts(content) {
  if (typeof content === 'string') return [{ text: content }];
  return content.map((b) => {
    if (b.type === 'text') return { text: b.text };
    if (b.source?.type === 'base64') return { inline_data: { mime_type: b.source.media_type, data: b.source.data } };
    throw new UserFacingError('نوع ملف غير مدعوم.');
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REQUEST_TIMEOUT_MS = 120000;
// Tell the open panel what we're waiting for (it shows it as the current phase).
const status = (text) => chrome.runtime.sendMessage({ target: 'ui', type: 'engineStatus', text }).catch(() => {});

// "retryDelay": "17s" in the 429 details, if Google sent one.
function retryDelayMs(body) {
  const d = (body?.error?.details || []).find((x) => x.retryDelay)?.retryDelay;
  const s = parseFloat(String(d || ''));
  return Number.isFinite(s) ? Math.min(s * 1000 + 500, 65000) : 0;
}

async function post(apiKey, model, body) {
  for (let attempt = 0; ; attempt++) {
    let res;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
    try {
      res = await fetch(ENDPOINT(model), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal: abort.signal,
      });
    } catch (err) {
      if (err?.name === 'AbortError') throw new UserFacingError('Gemini ما رد خلال دقيقتين. جرّب مرة ثانية.');
      throw new UserFacingError('ما قدرنا نتصل بـ Gemini. تأكد من الإنترنت.');
    } finally { clearTimeout(timer); }
    const json = await res.json().catch(() => ({}));
    if (res.ok) return json;
    const msg = String(json?.error?.message || res.statusText || '');
    if (res.status === 429 || res.status === 503) {
      // Per-minute limit (or a busy moment): wait and retry. A used-up DAILY quota doesn't recover by waiting.
      const daily = /per ?day|daily|PerDay/i.test(msg);
      if (!daily && attempt < 4) {
        const wait = retryDelayMs(json) || 8000 * (attempt + 1);
        status(`وصلنا حد Gemini المجاني للدقيقة — ننتظر ${Math.ceil(wait / 1000)} ثانية ونكمل…`);
        await sleep(wait);
        continue;
      }
      throw Object.assign(new UserFacingError(daily
        ? 'خلصت حصة Gemini المجانية لليوم. تتجدد بكرة — أو أضف مفتاح Claude من الإعدادات.'
        : 'Gemini مشغول أو وصلت حد الدقيقة. انتظر شوي وجرّب.'), { quota: daily });
    }
    if (res.status === 400 && /schema|response_json_schema|responseJsonSchema|generation_config/i.test(msg)) {
      throw Object.assign(new Error(msg), { schemaRejected: true });
    }
    if (res.status === 400 && /API key not valid|API_KEY_INVALID/i.test(msg)) throw new UserFacingError('مفتاح Gemini غير صحيح. تأكد منه في الإعدادات.');
    if (res.status === 403) throw new UserFacingError('مفتاح Gemini ما عنده صلاحية. تأكد إنه من Google AI Studio.');
    if (res.status === 404) throw new UserFacingError(`نموذج Gemini (${model}) غير متاح لحسابك.`);
    throw new UserFacingError(`خطأ من Gemini (${res.status}): ${msg.slice(0, 200)}`);
  }
}

function parseJson(text) {
  const t = String(text || '').replace(/```(?:json)?/g, '').trim();
  for (const c of [t, t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)]) {
    try { const v = JSON.parse(c); if (v && typeof v === 'object') return v; } catch { /* next */ }
  }
  return null;
}

export async function geminiStructured({ apiKey, model, system, content, schema }) {
  if (!apiKey) throw new UserFacingError('أدخل مفتاح Gemini (مجاني من Google AI Studio) في صفحة الإعدادات أولاً.');
  const base = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: toParts(content) }],
  };
  let json;
  try {
    json = await post(apiKey, model, {
      ...base,
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseJsonSchema: schema },
    });
  } catch (err) {
    if (!err?.schemaRejected) throw err;
    // The schema used a feature Gemini doesn't take: plain JSON mode with the schema in the instructions.
    json = await post(apiKey, model, {
      ...base,
      systemInstruction: { parts: [{ text: `${system}\n\nOutput ONLY one JSON object that follows this JSON Schema:\n${JSON.stringify(schema)}` }] },
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
    });
  }
  const cand = json.candidates?.[0];
  if (!cand) throw new UserFacingError('Gemini رفض الطلب. جرّب مرة ثانية.');
  if (cand.finishReason === 'MAX_TOKENS') throw new UserFacingError('رد Gemini طويل وانقطع. جرّب مرة ثانية.');
  const text = (cand.content?.parts || []).map((p) => p.text || '').join('');
  const data = parseJson(text);
  if (!data) throw new UserFacingError('ما قدرنا نقرأ رد Gemini. جرّب مرة ثانية.');
  const u = json.usageMetadata || {};
  return { data, usage: { input_tokens: u.promptTokenCount || 0, output_tokens: u.candidatesTokenCount || 0, gemini: true } };
}

/** Cheap call to confirm the key works. */
export async function testGemini(apiKey) {
  const { data } = await geminiStructured({
    apiKey,
    model: GEMINI_LIGHT,
    system: 'You read job ads (Arabic or English) and answer in JSON.',
    content: 'إعلان: مطلوب مهندس كهرباء للعمل في مدينة جدة، خبرة 3 سنوات. استخرج المدينة (بالإنجليزي) وهل الوظيفة هندسية.',
    schema: {
      type: 'object',
      properties: { city: { type: 'string' }, isEngineering: { type: 'boolean' } },
      required: ['city', 'isEngineering'],
    },
  });
  return data;
}
