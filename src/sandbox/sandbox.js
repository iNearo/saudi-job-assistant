// Built-in application simulator: the page itself plus a bridge so the autopilot can drive it.
import './sandbox-page.js';
import { startFlows } from './sandbox-flows.js';
import { PAGE_FUNCS } from '../content/page-funcs.js';

// Called by the side panel through chrome.extension.getViews (same extension, same origin).
window.sjaRun = async (name, args = []) => {
  const fn = PAGE_FUNCS[name];
  if (!fn) throw new Error(`unknown page function ${name}`);
  return JSON.parse(JSON.stringify((await fn(...args)) ?? null));
};

// Each visit copies a different kind of hiring site (see sandbox-flows.js).
startFlows();
