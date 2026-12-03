// Per-task model routing ("smart mix"). Each operation runs on the cheapest model that does it
// well; the model the user picked in settings is the ceiling (we never go above it).
//   light = Haiku 5.5   — repetitive, mechanical steps (title screening, form steps)
//   mid   = Sonnet 5.5  — moderate judgement at volume (fit analysis, document reading)
//   top   = user's model — one-off or high-stakes (CV extraction, tailored resume, trust checks)

import { DEFAULT_LOCAL_MODEL } from './local-model.js';
import { GEMINI_STRONG, GEMINI_LIGHT } from './gemini.js';

const RANK ={ 'claude-haiku-5-5': 0, 'claude-sonnet-5-5': 1, 'claude-opus-5-5': 2 };
const TIER_MODEL = { light: 'claude-haiku-5-5', mid: 'claude-sonnet-5-5' };

export const TASK_TIER = {
  extractProfile: 'top',        // once; every later step depends on it
  tailorResume: 'mid',          // per application; honesty is enforced in code (resume-guard.js)
  verifyEmployer: 'mid',        // per new company (cached 30 days); domain checks stay in code
  analyzeJob: 'mid',            // high volume; borderline scores get re-checked on top
  generateSearchProfile: 'mid',
  findCompanyJobs: 'mid',
  extractAddress: 'mid',
  extractEducationDoc: 'mid',
  screenTitles: 'mid',          // one call per results page; Haiku dropped too many good titles
  planFormFill: 'light',
  applyStep: 'light',           // escalates to top when stuck
};

// Built-in model on/off (the ready Qwen 3.5 models from WebLLM / Hugging Face).
const LOCAL_ENABLED = true;

// Free mode covers everything except searching the web for company career sites.
// (PDFs are read as text in the browser; images/scans still need Claude — see local-model.js.
// Company checks use a free route: red flags in the ad + domain rules — see service-worker.js.)
// Web search now works for every engine (we search for the ones that can't), so nothing needs Claude.
const NEEDS_CLAUDE = new Set();

/**
 * Model for a task. `strong` = escalation (a step got stuck or a score is borderline).
 * Returns null when the task needs Claude but no key is set.
 */
export function modelFor(settings, task, { strong = false } = {}) {
  const top = settings.model;
  // An API the user brought: one model for everything (it's their choice and their quota).
  if (settings.engine === 'custom') {
    if (NEEDS_CLAUDE.has(task)) return settings.apiKey ? top : null;
    return settings.customModel ? `custom:${settings.customModel}` : null;
  }
  // Gemini free tier: Flash for judgement, Flash-Lite for the mechanical steps (separate daily quotas).
  if (settings.engine === 'gemini') {
    if (NEEDS_CLAUDE.has(task)) return settings.apiKey ? top : null;
    if (strong) return GEMINI_STRONG;
    // Title screening is a quick yes/no per title: Flash-Lite is fast and has its own quota.
    return TASK_TIER[task] === 'light' || task === 'screenTitles' ? GEMINI_LIGHT : GEMINI_STRONG;
  }
  if (LOCAL_ENABLED && settings.engine === 'local') {
    const hasClaude = !!settings.apiKey;
    if (NEEDS_CLAUDE.has(task)) return hasClaude ? top : null;
    if (strong && hasClaude) return top; // Claude, when available, is the safety net
    return `local:${settings.localModel || DEFAULT_LOCAL_MODEL}`;
  }
  if (settings.autoRoute === false || strong) return top;
  const tier = TASK_TIER[task] || 'top';
  if (tier === 'top') return top;
  const m = TIER_MODEL[tier];
  return (RANK[m] ?? 0) < (RANK[top] ?? 2) ? m : top;
}
