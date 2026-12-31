/* tiny UI helpers shared by app.js (no framework) */
(function (g) {
  const HA = g.HA;
  const UI = (HA.ui = {});
  UI.h = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "html") e.innerHTML = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (k === "dataset") Object.assign(e.dataset, v);
      else if (v === true) e.setAttribute(k, "");
      else e.setAttribute(k, v);
    }
    const plain = tag === "option" || tag === "textarea" || tag === "title";          // these can only hold text: the symbol is dropped, not drawn
    for (const kid of kids.flat(9)) {
      if (kid == null || kid === false) continue;
      if (kid.nodeType) { e.append(kid); continue; }
      const s = String(kid), parts = plain ? null : HA.icon?.split(s);
      e.append(...(parts || [plain && HA.icon ? HA.icon.strip(s) : s]));
    }
    return e;
  };
  const h = UI.h;
  /* replaceChildren/append stringify arrays ("[object HTMLDivElement]"): accept nested arrays and skip null/false like h() does */
  for (const m of ["replaceChildren", "append", "prepend"]) { const orig = Element.prototype[m]; Element.prototype[m] = function (...k) { return orig.apply(this, k.flat(9).filter((x) => x != null && x !== false)); }; }
  /* the version that is REALLY running, in the corner of every page (dashboard + toolbar popup) from the first moment */
  { const put = () => { if (document.getElementById("verBadge")) return; let v = ""; try { v = HA.ext.runtime.getManifest().version; } catch { /* */ } if (!v) return; const el = h("div", { id: "verBadge", dir: "ltr", title: "رقم إصدار الإضافة المشغّل الحين" }, "v" + v), foot = document.getElementById("railFoot"); if (foot) { el.classList.add("in-rail"); foot.append(el); } else document.body.append(el); };
    if (document.body) put(); else document.addEventListener("DOMContentLoaded", put); }
  /* «Debug»: shown only while a test run is going (the simulation / Live Debug: runState.sim) — it stops before every final send */
  UI.debugBadge = (id) => {
    const el = h("div", { id, class: "dbg-badge", role: "status", hidden: true, title: "تشغيل تجريبي (المحاكاة / التشخيص): يوقف قبل كل إرسال نهائي." }, h("i", { class: "dbg-dot", "aria-hidden": "true" }), "Debug · يوقف قبل الإرسال");
    const sync = async () => { let on = false; try { const a = await HA.store.get("runState", null); on = !!(a?.running && a.sim); } catch { /* */ } el.hidden = !on; };
    sync(); try { HA.ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c.runState) sync(); }); } catch { /* */ }
    return el;
  };
  { const put = () => { if (document.getElementById("dbgBadge") || !document.getElementById("verBadge")) return; const slot = document.getElementById("railDebug"); (slot || document.body).append(UI.debugBadge("dbgBadge")); };
    if (document.body) put(); else document.addEventListener("DOMContentLoaded", put); }
  UI.toast = (t, ms = 3200) => { const el = document.getElementById("toast"); el.replaceChildren(...(HA.icon?.split(String(t)) || [String(t)])); el.classList.add("show"); clearTimeout(UI._t); UI._t = setTimeout(() => el.classList.remove("show"), ms); };
  UI.send = async (m) => { const r = await HA.ext.runtime.sendMessage(m); if (!r) throw new Error("الإضافة ما ردّت. أعد تحميلها."); if (!r.ok) throw new Error(r.error || "خطأ غير معروف"); return r; };
  UI.busy = async (btn, fn) => {          // spinner while it works; the label (with its icon) comes back as it was — the button never changes size
    const kids = [...btn.childNodes], sp = HA.icon ? HA.icon("loader-circle", "spin") : null, ic = btn.querySelector(":scope > svg.ic");
    btn.disabled = true; btn.classList.add("is-busy");
    if (sp && ic) ic.replaceWith(sp);                                           // the spinner takes the icon's place
    else if (sp) { btn.style.setProperty("--busy-c", getComputedStyle(btn).color); btn.classList.add("ov"); btn.append(sp); }   // no icon: the spinner sits over the label
    try { return await fn(); } finally { btn.disabled = false; btn.classList.remove("is-busy", "ov"); btn.replaceChildren(...kids); }
  };
  /* open / close with a short slide (only when the person toggles it — a redraw never animates). kind "pop" = a menu that drops down. Reduced motion: a fade only */
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  UI.fold = (el, on, kind = "fold") => {
    if (!el || on === !el.hidden) return;
    el._anim?.cancel(); el._anim = null;
    if (!el.animate) { el.hidden = !on; return; }
    if (on) el.hidden = false;
    const h = el.scrollHeight, frames = still() ? [{ opacity: 0 }, { opacity: 1 }] : kind === "pop"
      ? [{ opacity: 0, transform: "translateY(-6px) scale(.98)" }, { opacity: 1, transform: "none" }]
      : [{ height: "0px", opacity: 0, overflow: "hidden" }, { height: h + "px", opacity: 1, overflow: "hidden" }];
    const a = el._anim = el.animate(on ? frames : [...frames].reverse(), { duration: on ? 240 : 180, easing: on ? "cubic-bezier(.2,.8,.2,1)" : "ease-in" });
    a.onfinish = () => { el._anim = null; if (!on) el.hidden = true; };
  };
  /* icons for elements written in the page HTML (nav): <button data-icon="search"> */
  const iconizeStatic = () => document.querySelectorAll("[data-icon]").forEach((el) => { if (HA.icon && !el.querySelector(":scope > svg.ic")) el.prepend(HA.icon(el.dataset.icon)); });
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", iconizeStatic) : iconizeStatic();
  UI.field = (label, input, hint) => h("div", { class: "field" }, h("label", { class: "f" }, label), input, hint ? h("div", { class: "hint" }, hint) : null);
  /* the theme button (top bar): Automatic → Light → Dark; the same choice as Settings → المظهر واللغة */
  const THEME_AR = { auto: ["◐", "المظهر: تلقائي (حسب الجهاز)"], light: ["☀", "المظهر: فاتح"], dark: ["☾", "المظهر: داكن"] };
  UI.themeButton = () => {
    const b = h("button", { type: "button", class: "ib", id: "themeBtn" });
    const paint = (m) => { const [i, t] = THEME_AR[m] || THEME_AR.auto; b.textContent = i; b.title = t + " — اضغط للتغيير"; b.setAttribute("aria-label", t); };
    HA.theme.mode().then(paint).catch(() => paint("auto"));
    b.addEventListener("click", async () => { const m = await HA.theme.mode(), nx = HA.theme.MODES[(HA.theme.MODES.indexOf(m) + 1) % 3]; await HA.theme.set(nx); HA.theme.apply(nx); paint(nx); UI.toast(THEME_AR[nx][1]); });
    try { HA.ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c.settings) paint(HA.theme.of(c.settings.newValue)); }); } catch { /* */ }
    return b;
  };
  /* the 🔔 in the top bar: unread count + the list of notices (lib/notify.js). open(target) moves to the place a notice is about. */
  const NOTE_ICON = { wait: "✋", pause: "⏸", result: "📄", done: "🏁", reply: "✉", review: "📝", update: "⬆", info: "ℹ" };
  UI.bell = (open, tasks) => {
    const count = h("span", { class: "bell-n", hidden: true });
    const btn = h("button", { type: "button", class: "ib", id: "bellBtn", "aria-haspopup": "true", "aria-expanded": "false", title: "التنبيهات" }, "🔔", count);
    const drop = h("div", { class: "bell-drop", id: "bellDrop", role: "dialog", "aria-label": "التنبيهات", hidden: true });
    const wrap = h("div", { class: "bell" }, btn);
    document.body.append(drop); // outside the scrolling sidebar
    btn.setAttribute("aria-controls", drop.id);
    const position = () => {
      if (drop.hidden) return;
      const r = btn.getBoundingClientRect(), above = r.top > innerHeight - r.bottom;
      drop.style.left = Math.max(12, Math.min(innerWidth - drop.offsetWidth - 12, r.right - drop.offsetWidth)) + "px";
      drop.style.top = above ? "auto" : (r.bottom + 8) + "px";
      drop.style.bottom = above ? (innerHeight - r.top + 8) + "px" : "auto";
      drop.style.maxHeight = Math.max(0, Math.min(innerHeight * .75, (above ? r.top : innerHeight - r.bottom) - 20)) + "px";
    };
    window.addEventListener("resize", position);
    document.addEventListener("scroll", e => { if (!drop.contains(e.target)) position(); }, true);
    const list = async () => (await HA.store.get(HA.notify.KEY, [])) || [];
    let revision = 0;
    const paint = async () => {
      const rev = ++revision;
      const [l, todo] = await Promise.all([list(), tasks ? tasks(close).catch(() => null) : null]);
      if (rev !== revision) return;
      const unread = l.filter((x) => !x.read).length, n = unread + (todo?.querySelectorAll('button').length || 0);
      count.hidden = !n; count.textContent = HA.notify.badge(n); btn.setAttribute("aria-label", n ? `التنبيهات والمهام — ${n}` : "التنبيهات");
      if (drop.hidden) return;
      const perm = await HA.notify.permission();
      if (rev !== revision || drop.hidden) return;
      drop.replaceChildren(
        h("div", { class: "bell-h" }, h("b", {}, "التنبيهات"),
          h("button", { type: "button", class: "lnk", id: "bellReadAll", disabled: !unread || undefined, onclick: async () => { await HA.notify.markRead(); paint(); } }, "علّم الكل مقروء"),
          h("button", { type: "button", class: "lnk", id: "bellClear", disabled: !l.length || undefined, onclick: async () => { await HA.notify.clear(); paint(); } }, "مسح الإشعارات")),
        todo,
        perm === "denied" ? h("div", { class: "bell-perm" }, "تنبيهات سطح المكتب مقفلة — تلقاها هنا.") : null,
        l.length ? h("div", { class: "bell-list" }, l.slice(0, 60).map((x) => h("button", { type: "button", class: "ni" + (x.read ? "" : " un"), onclick: async () => { await HA.notify.markRead([x.id]); close(); open(x); } },
          h("span", { class: "ni-i", "aria-hidden": "true" }, NOTE_ICON[x.type] || "•"),
          h("span", { class: "ni-b" }, h("b", {}, x.title), h("span", {}, x.message), h("small", {}, UI.ago(x.t))))))
          : todo ? null : h("div", { class: "bell-empty" }, "ما فيه تنبيهات."),
        h("div", { class: "bell-f" }, h("button", { type: "button", class: "lnk", onclick: () => { close(); open({ target: "settings/notify" }); } }, "إعدادات التنبيهات")));
    };
    const close = () => { UI.fold(drop, false, "pop"); btn.setAttribute("aria-expanded", "false"); };
    btn.addEventListener("click", () => { const on = btn.getAttribute("aria-expanded") !== "true"; btn.setAttribute("aria-expanded", String(on)); if (on) { drop._anim?.cancel(); drop.hidden = false; drop.scrollTop = 0; position(); paint(); } else close(); });
    document.addEventListener("click", (e) => { if (!drop.hidden && !wrap.contains(e.target) && !drop.contains(e.target)) close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !drop.hidden) { close(); btn.focus(); } });
    try { HA.ext.storage.onChanged.addListener((c, area) => { if (area === "local" && (c[HA.notify.KEY] || (tasks && (c.settings || c.goals || c.cv || c.accounts || c.profile)))) paint(); }); } catch { /* */ }
    wrap.refresh = paint;
    paint();
    return wrap;
  };
  /* «نجهّز مساحة العمل…»: a calm full-screen step list while a run gets ready, instead of a sudden jump to another tab.
     run(step) does the work and calls step(i) as each stage starts; the overlay stays at least `min` ms (no flash), then fades out.
     Returns what run returns; an error closes the overlay and is thrown on. */
  UI.prep = async (title, steps, run, { min = 900 } = {}) => {
    document.getElementById("prepOverlay")?.remove();
    const items = steps.map((s) => h("li", { class: "prep-step" }, h("i", { class: "prep-dot", "aria-hidden": "true" }), h("span", {}, s)));
    const bar = h("i", { class: "prep-fill" });
    const box = h("div", { class: "prep-bg", id: "prepOverlay", role: "status", "aria-live": "polite", "aria-busy": "true" },
      h("div", { class: "prep-card" }, h("div", { class: "prep-spin", "aria-hidden": "true" }), h("b", { class: "prep-title" }, title), h("ol", { class: "prep-steps" }, items), h("div", { class: "prep-bar" }, bar)));
    document.body.append(box);
    const t0 = Date.now();
    const step = (i) => items.forEach((li, n) => { li.classList.toggle("done", n < i); li.classList.toggle("now", n === i); bar.style.width = Math.round(((Math.min(i, steps.length) + (i < steps.length ? 0.5 : 0)) / steps.length) * 100) + "%"; });
    step(0);
    const leave = async () => { const a = box.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: "ease-in" }); if (a) await a.finished.catch(() => {}); box.remove(); };
    try {
      const out = await run(step);
      step(steps.length);
      await new Promise((r) => setTimeout(r, Math.max(250, min - (Date.now() - t0))));
      await leave();
      return out;
    } catch (e) { await leave(); throw e; }
  };
  /* Light / Dark / Automatic as three buttons (Settings) */
  UI.themeSeg = () => {
    const box = h("div", { class: "seg", role: "radiogroup", "aria-label": "المظهر" });
    const draw = (m) => box.replaceChildren(...[["auto", "تلقائي"], ["light", "فاتح"], ["dark", "داكن"]].map(([v, l]) => h("button", { type: "button", role: "radio", "aria-checked": String(m === v), class: m === v ? "on" : "", onclick: async () => { await HA.theme.set(v); HA.theme.apply(v); draw(v); } }, l)));
    HA.theme.mode().then(draw).catch(() => draw("auto"));
    return box;
  };
  UI.chip = (label, on, onToggle) => { const b = h("button", { type: "button", class: "chip", "aria-pressed": String(!!on) }, label); b.addEventListener("click", () => { const v = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", String(v)); onToggle(v); }); return b; };
  /* one empty state everywhere: an icon, one title, one line, at most one button */
  UI.empty = (icon, title, line, btn) => h("div", { class: "card empty" }, h("div", { class: "empty-ic", "aria-hidden": "true" }, icon), h("b", {}, title), line ? h("p", {}, line) : null, btn || null);
  UI.modal = (title, body) => {
    const root = document.getElementById("modal-root");
    /* closing fades out (opening already pops in); a window opened meanwhile is never wiped by it */
    const close = () => { document.removeEventListener("keydown", esc); if (!m.isConnected || m._out) return; m._out = true; const a = m.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: "ease-in" }); if (a) a.onfinish = () => { if (root.firstChild === m) root.replaceChildren(); }; else root.replaceChildren(); };
    const esc = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc);
    const m = h("div", { class: "modal-bg", onclick: (e) => { if (e.target === m) close(); } }, h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title }, h("div", { class: "row space" }, h("h2", {}, title), h("button", { class: "btn sm", onclick: close, "aria-label": "إغلاق" }, "✕")), body));
    root.replaceChildren(m); return close;
  };
  UI.ring = (value, max = 100) => {
    const pct = Math.max(0, Math.min(1, value / max)), r = 52, C = 2 * Math.PI * r;
    const col = pct >= 0.75 ? "var(--good)" : pct >= 0.5 ? "var(--gold)" : "var(--weak)";
    const wrap = h("div", { class: "ring" });
    wrap.innerHTML = `<svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true"><circle cx="60" cy="60" r="${r}" fill="none" stroke="var(--line)" stroke-width="10"/><circle cx="60" cy="60" r="${r}" fill="none" stroke="${col}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}" transform="rotate(-90 60 60)"/></svg>`;
    wrap.append(h("div", { class: "n" }, h("b", {}, String(Math.round(value))), h("span", {}, "من " + max)));
    return wrap;
  };
  UI.atsView = (res) => {
    const col = (c) => (c.score / c.max >= 0.75 ? "var(--good)" : c.score / c.max >= 0.5 ? "var(--gold)" : "var(--weak)");
    const ORD = { hi: 0, me: 1, lo: 2 };
    const tips = res.cats.flatMap((c) => c.tips || []).sort((a, b) => (ORD[a.p] ?? 3) - (ORD[b.p] ?? 3));
    const li = (L) => h("ul", { class: "tips", style: "margin-top:8px" }, L.map((t) => h("li", { class: "p-" + (t.p || "lo") }, typeof t === "string" ? t : t.t)));
    return h("div", {},
      h("div", { class: "scorerow" }, UI.ring(res.total), h("div", { style: "flex:1;min-width:220px" }, res.cats.map((c) => h("div", { class: "bar" }, h("div", { class: "t" }, h("span", {}, c.key), h("span", { class: "muted" }, `${c.score}/${c.max}`)), h("div", { class: "track" }, h("div", { class: "fill", style: `width:${(c.score / c.max) * 100}%;background:${col(c)}` })))))),
      tips.length ? h("div", {}, h("h3", { style: "margin:14px 0 0" }, "أهم التحسينات"), li(tips.slice(0, 3)),
        tips.length > 3 ? h("details", { class: "how" }, h("summary", {}, `باقي الملاحظات (${tips.length - 3})`), li(tips.slice(3))) : null) : h("p", { class: "ok" }, "سيرتك ممتازة من ناحية قراءة أنظمة التوظيف."));
  };
  /* long explanations fold to their first sentence + a «؟» that opens the rest: the page stays calm, nothing is lost.
     Plain-text hints only (icons and bold are fine); errors, warnings and hints holding links/buttons stay as they are. */
  const FOLD_SEL = ".hint:not(.err),.muted", FOLD_MAX = 95;
  const foldCut = (t) => {
    const ends = [...t.matchAll(/[.!؟?؛:—](?=\s)/g)].map((m) => m.index + 1).filter((i) => i >= 18 && t.length - i > 15);
    const s = ends.find((i) => i <= FOLD_MAX); if (s) return { at: s, dots: /[:—؛]/.test(t[s - 1]) };
    const c = [...t.matchAll(/[،,](?=\s)/g)].map((m) => m.index + 1).filter((i) => i >= 30 && i <= FOLD_MAX).pop(); if (c) return { at: c, dots: true };
    const w = t.lastIndexOf(" ", FOLD_MAX - 15); return w > 30 ? { at: w, dots: true } : null;
  };
  const foldText = (el) => {
    if (!el?.matches?.(FOLD_SEL) || el.closest(".no-fold") || el.querySelector(":scope > .fold-q") || el.querySelector("a,button,input,select,textarea,ul,ol,div,p,label")) return;
    const t = el.textContent; if (t.trim().length <= FOLD_MAX + 25) return;
    const lead = t.length - t.trimStart().length, cut = foldCut(t.trim()); if (!cut) return;
    let pos = cut.at + lead, node = null; const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while ((node = tw.nextNode())) { if (pos <= node.length) break; pos -= node.length; }
    if (!node) return;
    const r = document.createRange(); r.setStart(node, pos); r.setEndAfter(el.lastChild);
    const more = h("span", { class: "fold-more", hidden: true }); more.append(r.extractContents());
    if (cut.dots) { const last = el.lastChild; if (last?.nodeType === 3) last.data = last.data.replace(/[،,:—؛\s]+$/, ""); el.append("…"); }
    const q = h("button", { type: "button", class: "fold-q", "aria-expanded": "false", "aria-label": "تفاصيل", title: "تفاصيل" }, "؟");
    q.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); more.hidden = !more.hidden; q.setAttribute("aria-expanded", String(!more.hidden)); });
    el.append(" ", q, more);
  };
  UI.foldAll = (root) => { if (root?.nodeType !== 1) return; foldText(root); root.querySelectorAll?.(FOLD_SEL).forEach(foldText); };
  UI.foldWatch = (root) => { UI.foldAll(root); new MutationObserver((recs) => { for (const m of recs) { const t = m.target.nodeType === 1 ? m.target : m.target.parentElement; foldText(t?.closest?.(FOLD_SEL)); m.addedNodes.forEach(UI.foldAll); } }).observe(root, { childList: true, subtree: true, characterData: true }); };
  UI.fmtDate = (t) => (t ? new Date(t).toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "short" }) : "");
  UI.ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "الآن" : m < 60 ? `قبل ${m} د` : m < 1440 ? `قبل ${Math.round(m / 60)} س` : `قبل ${Math.round(m / 1440)} يوم`; };
  UI.download = (name, text, type = "application/json") => { const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove(); };
})(globalThis);