// Results page: every application the assistant made, across all runs (local storage only).
import { getApplications } from '../lib/applications.js';
import { getRunPlan } from '../lib/storage.js';
import autoAnimate from '@formkit/auto-animate';

const $ = (id) => document.getElementById(id);
const BUILT_IN = { bayt: 'Bayt', jadarat: 'جدارات', linkedin: 'LinkedIn', company: 'موقع شركة', sandbox: 'المحاكي' };
// Lucide "external-link" (ISC).
const LINK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>';

const day = (d) => new Date(d).toLocaleDateString('en-CA');
const DAY_MS = 24 * 3600 * 1000;

function dayLabel(key) {
  const today = day(Date.now());
  if (key === today) return 'اليوم';
  if (key === day(Date.now() - DAY_MS)) return 'أمس';
  return new Date(`${key}T12:00:00`).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!calm) autoAnimate($('list'), { duration: 240 });

// Numbers count up from where they are.
function countTo(id, value) {
  const node = $(id);
  const from = Number(node.textContent) || 0;
  if (calm || from === value) { node.textContent = value; return; }
  const start = performance.now();
  const dur = Math.min(900, 60 * Math.abs(value - from) + 300);
  const tick = (now) => {
    const t = Math.min(1, (now - start) / dur);
    node.textContent = Math.round(from + (value - from) * (1 - (1 - t) ** 3));
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

let all = [];
let labels = { ...BUILT_IN };

function render() {
  const q = $('q').value.trim().toLowerCase();
  const site = $('site').value;
  const list = all.filter((a) => (!site || a.site === site)
    && (!q || `${a.title} ${a.company}`.toLowerCase().includes(q)));
  $('list').replaceChildren();
  $('empty').hidden = list.length > 0;
  if (!list.length && all.length) $('empty').textContent = 'ما فيه نتائج تطابق البحث.';

  const groups = new Map();
  for (const a of list) {
    const k = day(a.date);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  for (const [k, items] of groups) {
    const h = el('h2', 'group-title', dayLabel(k));
    h.append(el('span', null, String(items.length)));
    const ul = el('ul', 'rows');
    for (const a of items) {
      const li = el('li', 'row-item');
      li.style.animationDelay = `${Math.min(ul.children.length, 12) * 35}ms`; // rows arrive one after another
      const name = String(a.company || a.title || '؟').replace(/^(شركة|مؤسسة|مجموعة|the)\s+/i, '');
      const av = el('span', 'avatar', name.charAt(0).toUpperCase() || '؟');
      av.style.setProperty('--hue', [...name].reduce((h2, c) => (h2 * 31 + c.charCodeAt(0)) % 360, 7));
      av.setAttribute('aria-hidden', 'true');
      const main = el('div', 'r-main');
      main.append(el('p', 'r-title', a.title || 'وظيفة'));
      const meta = el('p', 'r-meta');
      if (a.company) meta.append(el('span', null, a.company));
      meta.append(el('span', 'tag', labels[a.site] || (String(a.site || '').startsWith('custom') ? 'موقع أضفته' : a.site)));
      if (a.score != null) meta.append(el('span', 'score', `${a.score}%`));
      meta.append(el('span', 'r-time', new Date(a.date).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })));
      main.append(meta);
      li.append(av, main);
      if (a.url) {
        const open = el('a', 'open');
        open.href = a.url;
        open.target = '_blank';
        open.rel = 'noopener';
        open.innerHTML = LINK_ICON;
        open.append('افتح الوظيفة');
        li.append(open);
      }
      ul.append(li);
    }
    $('list').append(h, ul);
  }
}

async function load() {
  const [apps, plan] = await Promise.all([getApplications(), getRunPlan().catch(() => ({ sites: [] }))]);
  for (const s of plan.sites || []) if (s.name) labels[s.id] = s.name;
  all = apps.filter((a) => a.status === 'applied' && a.site !== 'sandbox')
    .sort((x, y) => String(y.date).localeCompare(String(x.date)));

  const now = Date.now();
  countTo('s-total', all.length);
  countTo('s-week', all.filter((a) => now - new Date(a.date) < 7 * DAY_MS).length);
  countTo('s-today', all.filter((a) => day(a.date) === day(now)).length);
  countTo('s-companies', new Set(all.map((a) => String(a.company || '').trim()).filter(Boolean)).size);

  const sel = $('site');
  const keep = sel.value;
  sel.length = 1;
  for (const id of [...new Set(all.map((a) => a.site))]) {
    const o = el('option', null, labels[id] || id);
    o.value = id;
    sel.append(o);
  }
  sel.value = keep;
  render();
}

$('q').addEventListener('input', render);
$('site').addEventListener('change', render);
// New applications show up while the page is open.
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.applications) load(); });
load();
