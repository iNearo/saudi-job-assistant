// Fit thresholds — one place for the extension and the training scripts.
// Must match the scoring text in prompts.js (ANALYZE_SYSTEM).
export const APPLY_SCORE = 80; // strong fit
export const MIN_APPLY_SCORE = 45; // related with gaps — still applied to

// Bump when the fit rules change: cached analyses and remembered "not a fit" skips made under
// older rules are then ignored and the jobs get a fresh look.
// 2: relevance includes degree and skills, apply from 45 · 3: thin ads judged by title
// 4: Jadarat results lists were sometimes analyzed as ads (0%) — forget those skips
export const ANALYSIS_RULES = 4;

export const verdictFor = (score) => (score >= APPLY_SCORE ? 'apply' : score >= MIN_APPLY_SCORE ? 'maybe' : 'skip');
