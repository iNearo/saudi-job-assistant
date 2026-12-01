// Opt-in collection of training INPUTS for the built-in model (no model answers are stored —
// those are produced later by an open-source teacher model, see training/teacher.mjs).
// Personal details are replaced with placeholders before anything is saved.
// Lives in IndexedDB of the extension origin, so the service worker writes and the options page exports.

import { toTemplate, TASK_VIEW } from './candidate-views.js';

const DB = 'sja-training';
const STORE = 'inputs';
const MAX_ROWS = 20000;

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const os = req.result.createObjectStore(STORE, { keyPath: 'hash' });
      os.createIndex('at', 'at');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const tx = async (mode, fn) => {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(out?.result ?? out); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
};

async function sha1(s) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replace the user's own identifying values, then generic patterns, with fixed placeholders. */
export function anonymize(text, profile) {
  let t = String(text || '');
  const p = profile || {};
  const a = p.nationalAddress || {};
  const exact = [
    [p.fullNameEn, 'Sample Candidate'], [p.fullNameAr, 'مرشح تجريبي'],
    [p.email, 'candidate@example.com'], [p.phone, '0500000000'], [p.linkedinUrl, 'https://www.linkedin.com/in/sample-candidate'],
    [a.buildingNo, '1234'], [a.street, 'Sample Street'], [a.district, 'Sample District'],
    [a.postalCode, '12345'], [a.additionalNo, '5678'], [a.unitNo, '1'],
  ];
  // Name parts too (forms often split first/last name). Longest first so full values win.
  for (const n of [p.fullNameEn, p.fullNameAr]) {
    for (const part of String(n || '').split(/\s+/)) if (part.length >= 3) exact.push([part, 'Sample']);
  }
  exact.sort((x, y) => String(y[0] || '').length - String(x[0] || '').length);
  for (const [value, ph] of exact) {
    const v = String(value || '').trim();
    if (v.length >= 3) t = t.replace(new RegExp(esc(v), 'gi'), ph);
  }
  return t
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, 'candidate@example.com')
    .replace(/(?:\+?966|00966|0)?5\d{8}\b/g, '0500000000')
    .replace(/\b[12]\d{9}\b/g, '1000000000') // Saudi national ID / Iqama
    .replace(/\bSA\d{22}\b/gi, 'SA0000000000000000000000'); // IBAN
}

export async function captureInput({ task, system, prompt, schema, profile }) {
  const clean = anonymize(prompt, profile);
  // Template = same prompt with the candidate swapped for a slot, so training/augment.mjs can
  // re-render it with synthetic CVs (otherwise every example would describe the same person).
  const template = toTemplate(clean);
  const hash = await sha1(`${task}\n${clean}`);
  await tx('readwrite', (os) => os.put({ hash, task, system, prompt: clean, template, view: TASK_VIEW[task], schema, at: Date.now() }));
  const count = await tx('readonly', (os) => os.count());
  if (count > MAX_ROWS) { // drop the oldest
    await tx('readwrite', (os) => {
      let extra = count - MAX_ROWS;
      os.index('at').openCursor().onsuccess = (e) => {
        const c = e.target.result;
        if (c && extra-- > 0) { c.delete(); c.continue(); }
      };
    });
  }
}

export const countInputs = () => tx('readonly', (os) => os.count());
export const allInputs = () => tx('readonly', (os) => os.getAll());
export const clearInputs = () => tx('readwrite', (os) => os.clear());
