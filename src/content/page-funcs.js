// Every page function the autopilot runs, by name. Normal sites get them injected with
// chrome.scripting; the built-in simulator is an extension page (no injection allowed there),
// so it imports this same table and runs them itself (see src/sandbox/sandbox.js).
import { snapshotPage, clickButton, uploadFile, loginState, findProfileLink, collectJobLinks, findNextPage, findSearchTemplate } from './page-agent.js';
import { collectFormFields, applyFormFill, markFieldStates } from './form-fill.js';
import { readJobPage } from './adapters/generic.js';
import { showActivity, highlightTarget, scrollToMain, markButtons, pageHtml, dismissOverlays, scrollPage, markStopButton, watchUser } from './activity-overlay.js';
import { typeCode, simulatorInboxCode } from './page-agent.js';

// Simulator only: its job cards (no per-job pages) and opening one card's application form.
export function sandboxJobs() {
  return [...document.querySelectorAll('article.job-card')].map((card) => {
    const btn = card.querySelector('.btn-apply');
    return {
      id: card.dataset.jobId,
      title: card.querySelector('h3')?.innerText.trim() || '',
      company: card.querySelector('h3 + p')?.innerText.trim() || '',
      text: card.innerText.trim(),
      open: !!btn, // already-applied cards have no apply button
    };
  });
}

export function sandboxOpenApply(id) {
  const btn = document.querySelector(`.btn-apply[data-job-id="${id}"]`);
  if (!btn) return { ok: false };
  btn.click();
  return { ok: true };
}

export const PAGE_FUNCS = {
  snapshotPage, clickButton, uploadFile, loginState, findProfileLink, collectJobLinks, findNextPage, findSearchTemplate,
  collectFormFields, applyFormFill, markFieldStates, readJobPage, showActivity, highlightTarget, scrollToMain, markButtons, pageHtml, dismissOverlays, scrollPage, markStopButton, sandboxJobs, sandboxOpenApply, watchUser, typeCode, simulatorInboxCode,
};

export const pageFuncName = (func) => Object.keys(PAGE_FUNCS).find((k) => PAGE_FUNCS[k] === func) || '';
