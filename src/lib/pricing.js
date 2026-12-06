// What each Claude call cost, from the `usage` the API returns. Anthropic list prices (USD per
// million tokens). The built-in (local) model is free. Update here when prices change.
const PRICES = {
  'claude-opus-5-5': { in: 4, out: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-sonnet-5-5': { in: 2, out: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
  // Fallback models the API may route a refused request to.
  'claude-opus-5': { in: 5, out: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  'claude-sonnet-5': { in: 2, out: 10, cacheWrite: 2.5, cacheRead: 0.2 },
  'claude-opus-4-8': { in: 5, out: 25, cacheWrite: 6.25, cacheRead: 0.5 },
};
const FAST_MULTIPLIER = 2; // Opus 5.5 fast mode: $8 / $40
const HAIKU_LONG_PROMPT = 100_000; // Haiku 5.5 above this prompt size: $0.50 / $2.50
const WEB_SEARCH_USD = 10 / 1000; // $10 per 1,000 searches
export const USD_TO_SAR = 3.75; // fixed peg

const priceFor = (model) => PRICES[model] || PRICES[String(model || '').replace(/-\d{8}$/, '')] || PRICES['claude-opus-5-5'];

/** USD cost of one API response. `model` = the model that actually answered (response.model). */
export function costOf(model, usage) {
  if (!usage || String(model).startsWith('local:')) return 0;
  let p = priceFor(model);
  const input = usage.input_tokens || 0;
  const write = usage.cache_creation_input_tokens || 0;
  const read = usage.cache_read_input_tokens || 0;
  if (model === 'claude-haiku-5-5' && input + write + read > HAIKU_LONG_PROMPT) {
    p = { in: 0.5, out: 2.5, cacheWrite: 0.625, cacheRead: 0.05 };
  }
  const m = usage.speed === 'fast' ? FAST_MULTIPLIER : 1;
  const tokens = (input * p.in + (usage.output_tokens || 0) * p.out + write * p.cacheWrite + read * p.cacheRead) * m / 1e6;
  const searches = usage.server_tool_use?.web_search_requests || 0;
  return tokens + searches * WEB_SEARCH_USD;
}

// ---------- running totals in chrome.storage ('costs') ----------
// { total, day, today, calls, byModel: { model: usd } } — the panel and settings read it live.
const today = () => new Date().toLocaleDateString('en-CA');
let queue = Promise.resolve(); // serialize writes (several calls finish at once)

export function recordCost(model, usage) {
  const usd = costOf(model, usage);
  if (!usd) return Promise.resolve(0);
  queue = queue.then(async () => {
    const { costs = {} } = await chrome.storage.local.get('costs');
    const d = today();
    const next = {
      total: (costs.total || 0) + usd,
      day: d,
      today: (costs.day === d ? costs.today || 0 : 0) + usd,
      calls: (costs.calls || 0) + 1,
      byModel: { ...(costs.byModel || {}), [model]: ((costs.byModel || {})[model] || 0) + usd },
    };
    await chrome.storage.local.set({ costs: next });
  }).catch(() => {});
  return queue.then(() => usd);
}

export async function getCosts() {
  const { costs = {} } = await chrome.storage.local.get('costs');
  return { total: costs.total || 0, today: costs.day === today() ? costs.today || 0 : 0, calls: costs.calls || 0, byModel: costs.byModel || {} };
}

export async function resetCosts() {
  await chrome.storage.local.remove('costs');
}

/** "$0.0123 (0.05 ر.س)" — more decimals for tiny amounts. */
/** The same amount as two parts, for layouts that show dollars and riyals on separate lines. */
export function costParts(usd) {
  const digits = usd < 0.01 ? 4 : usd < 1 ? 3 : 2;
  const sar = usd * USD_TO_SAR;
  return { usd: `$${usd.toFixed(digits)}`, sar: `${sar.toFixed(sar < 1 ? 3 : 2)} ر.س` };
}

export function formatCost(usd) {
  const digits = usd < 0.01 ? 4 : usd < 1 ? 3 : 2;
  const sar = (usd * USD_TO_SAR).toFixed(usd * USD_TO_SAR < 1 ? 3 : 2);
  // Isolate each part so the dollar and riyal amounts read correctly in Arabic (RTL) and LTR text.
  return `⁦$${usd.toFixed(digits)}⁩ · ⁧${sar} ر.س⁩`;
}
