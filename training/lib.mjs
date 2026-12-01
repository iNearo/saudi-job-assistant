// Shared helpers for the training scripts: the teacher endpoint call, JSON parsing, schema check.
export const SUFFIX = 'Reply with JSON only, matching the required schema.'; // same as the extension

export function teacherConfig() {
  const { TEACHER_BASE_URL: base, TEACHER_API_KEY: key, TEACHER_MODEL: model } = process.env;
  if (!base || !model) {
    console.error('Set TEACHER_BASE_URL and TEACHER_MODEL (and TEACHER_API_KEY if the endpoint needs one).');
    process.exit(1);
  }
  return { base: base.replace(/\/$/, ''), key, model };
}

export function parseJson(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '').trim();
  for (const c of [t, t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)]) {
    try { return JSON.parse(c); } catch { /* next */ }
  }
  return null;
}

// Minimal schema check: required keys and basic types, recursively.
export function fits(schema, v) {
  if (!schema || typeof schema !== 'object') return true;
  if (schema.type === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    return (schema.required || []).every((k) => k in v && fits(schema.properties?.[k], v[k]));
  }
  if (schema.type === 'array') return Array.isArray(v) && v.every((x) => fits(schema.items, x));
  if (schema.enum) return schema.enum.includes(v);
  if (schema.type === 'string') return typeof v === 'string';
  if (schema.type === 'integer') return Number.isInteger(v);
  if (schema.type === 'number') return typeof v === 'number';
  if (schema.type === 'boolean') return typeof v === 'boolean';
  return true;
}

async function ask(cfg, { system, user, schema, temperature }, strict) {
  const res = await fetch(`${cfg.base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cfg.key ? { authorization: `Bearer ${cfg.key}` } : {}) },
    body: JSON.stringify({
      model: cfg.model,
      temperature,
      messages: [
        { role: 'system', content: strict ? system : `${system}\n\nOutput ONLY one JSON object following this JSON Schema:\n${JSON.stringify(schema)}` },
        { role: 'user', content: user },
      ],
      response_format: strict
        ? { type: 'json_schema', json_schema: { name: 'answer', schema, strict: true } }
        : { type: 'json_object' },
    }),
  });
  if (res.status === 429 || res.status >= 500) throw Object.assign(new Error(`HTTP ${res.status}`), { retry: true });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`), { badRequest: res.status === 400 });
  const json = await res.json();
  return parseJson(json.choices?.[0]?.message?.content);
}

/** Ask the teacher for JSON matching `schema`; retries, and drops json_schema mode if unsupported. */
export async function askJson(cfg, { system, user, schema, temperature = 0.2 }) {
  let strict = true;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const out = await ask(cfg, { system, user, schema, temperature }, strict);
      if (out && fits(schema, out)) return out;
      strict = false;
    } catch (err) {
      if (err.badRequest && strict) { strict = false; continue; }
      if (!err.retry) throw err;
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
    }
  }
  return null;
}

/** Run `fn` over items with limited concurrency. */
export async function pool(items, concurrency, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < items.length) { const i = next++; await fn(items[i], i); }
  }));
}

/** Small deterministic RNG so the same seed gives the same set of synthetic CVs. */
export function rng(seed) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return {
    next,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    weighted: (pairs) => { const total = pairs.reduce((n, [, w]) => n + w, 0); let r = next() * total; for (const [v, w] of pairs) { if ((r -= w) < 0) return v; } return pairs[0][0]; },
  };
}
