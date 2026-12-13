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
  /* the version that is REALLY running, from the first moment: a quiet label in the top bar (dashboard) or at the foot of the page (toolbar popup) — in the flow, never over the content */
  { const put = () => { if (document.getElementById("verBadge")) return; let v = ""; try { v = HA.ext.runtime.getManifest().version; } catch { /* */ } if (!v) return; const el = h("div", { id: "verBadge", dir: "ltr", title: "رقم إصدار الإضافة المشغّل الحين" }, "v" + v), tools = document.getElementById("tools"); tools ? tools.prepend(el) : document.body.append(el); };
    if (document.body) put(); else document.addEventListener("DOMContentLoaded", put); }
  UI.toast = (t, ms = 3200) => { const el = document.getElementById("toast"); el.replaceChildren(...(HA.icon?.split(String(t)) || [String(t)])); el.classList.add("show"); clearTimeout(UI._t); UI._t = setTimeout(() => el.classList.remove("show"), ms); };
  UI.send = async (m) => { const r = await HA.ext.runtime.sendMessage(m); if (!r) throw new Error("الإضافة ما ردّت. أعد تحميلها."); if (!r.ok) throw new Error(r.error || "خطأ غير معروف"); return r; };
  UI.busy = async (btn, fn) => {          // spinner while it works; the label (with its icon) comes back as it was
    const kids = [...btn.childNodes]; btn.disabled = true; btn.classList.add("is-busy"); btn.prepend(HA.icon ? HA.icon("loader-circle", "spin") : "");
    try { return await fn(); } finally { btn.disabled = false; btn.classList.remove("is-busy"); btn.replaceChildren(...kids); }
  };
  /* AutoAnimate-style motion without a library: new children of a watched container fade / slide in, and an opened <details> unfolds.
     A full redraw (many children at once) is left still so the page doesn't flicker. Off when the person asked for reduced motion. */
  const calm = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return true; } };
  const enter = (el) => { if (calm() || !el.animate) return; el.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" }); };
  UI.autoAnimate = (parent, { max = 3 } = {}) => {
    if (!parent || parent._aa) return parent; parent._aa = true;
    new MutationObserver((recs) => {
      const added = recs.flatMap((r) => [...r.addedNodes]).filter((n) => n.nodeType === 1 && n.parentNode === parent), removed = recs.flatMap((r) => [...r.removedNodes]).filter((n) => n.nodeType === 1);
      if (!added.length || added.length > max) return;
      const had = new Set(removed.map((n) => n.id).filter(Boolean));          // the same block drawn again (same id) stays still: only what is really new moves
      added.forEach((n) => { if (n.id ? !had.has(n.id) : added.length > removed.length) enter(n); });
    }).observe(parent, { childList: true });
    return parent;
  };
  UI.enter = enter;
  document.addEventListener("toggle", (e) => { const d = e.target; if (d.tagName === "DETAILS" && d.open) [...d.children].filter((c) => c.tagName !== "SUMMARY").forEach(enter); }, true);
  /* icons for elements written in the page HTML (nav): <button data-icon="search"> */
  const iconizeStatic = () => document.querySelectorAll("[data-icon]").forEach((el) => { if (HA.icon && !el.querySelector(":scope > svg.ic")) el.prepend(HA.icon(el.dataset.icon)); });
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", iconizeStatic) : iconizeStatic();
  UI.field = (label, input, hint) => h("div", { class: "field" }, h("label", { class: "f" }, label), input, hint ? h("div", { class: "hint" }, hint) : null);
  /* the theme button (top bar): Automatic → Light → Dark; the same choice as Settings → المظهر واللغة */
  const THEME_AR = { auto: ["◐", "المظهر: تلقائي (حسب الجهاز)"], light: ["☀", "المظهر: فاتح"], dark: ["☾", "المظهر: داكن"] };
  UI.themeButton = () => {
    const b = h("button", { type: "button", class: "ib", id: "themeBtn" });
    const paint = (m) => { const [i, t] = THEME_AR[m] || THEME_AR.auto; b.replaceChildren(...(HA.icon?.split(i) || [i])); b.title = t + " — اضغط للتغيير"; b.setAttribute("aria-label", t); };
    HA.theme.mode().then(paint).catch(() => paint("auto"));
    b.addEventListener("click", async () => { const m = await HA.theme.mode(), nx = HA.theme.MODES[(HA.theme.MODES.indexOf(m) + 1) % 3]; await HA.theme.set(nx); HA.theme.apply(nx); paint(nx); UI.toast(THEME_AR[nx][1]); });
    try { HA.ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c.settings) paint(HA.theme.of(c.settings.newValue)); }); } catch { /* */ }
    return b;
  };
  /* the 🔔 in the top bar: unread count + the list of notices (lib/notify.js). open(target) moves to the place a notice is about. */
  const NOTE_ICON = { wait: "✋", pause: "⏸", result: "📄", done: "🏁", reply: "✉", review: "📝", update: "⬆", info: "ℹ" };
  UI.bell = (open) => {
    const count = h("span", { class: "bell-n", hidden: true });
    const btn = h("button", { type: "button", class: "ib", id: "bellBtn", "aria-haspopup": "true", "aria-expanded": "false", title: "التنبيهات" }, "🔔", count);
    const drop = h("div", { class: "bell-drop", id: "bellDrop", role: "dialog", "aria-label": "التنبيهات", hidden: true });
    const wrap = h("div", { class: "bell" }, btn, drop);
    const list = async () => (await HA.store.get(HA.notify.KEY, [])) || [];
    const paint = async () => {
      const l = await list(), n = l.filter((x) => !x.read).length;
      count.hidden = !n; count.textContent = n > 99 ? "99+" : String(n); btn.setAttribute("aria-label", n ? `التنبيهات — ${n} غير مقروء` : "التنبيهات");
      if (drop.hidden) return;
      const perm = await HA.notify.permission();
      drop.replaceChildren(
        h("div", { class: "bell-h" }, h("b", {}, "التنبيهات"),
          h("button", { type: "button", class: "lnk", disabled: !n || undefined, onclick: async () => { await HA.notify.markRead(); paint(); } }, "علّم الكل مقروء"),
          h("button", { type: "button", class: "lnk", disabled: !l.length || undefined, onclick: async () => { await HA.notify.clear(); paint(); } }, "امسح الكل")),
        perm === "denied" ? h("div", { class: "bell-perm" }, "تنبيهات سطح المكتب مقفلة في المتصفح — تلقاها هنا وفي شارة الأيقونة.") : null,
        l.length ? h("div", { class: "bell-list" }, l.slice(0, 50).map((x) => h("button", { type: "button", class: "ni" + (x.read ? "" : " un"), onclick: async () => { await HA.notify.markRead([x.id]); close(); open(x); } },
          h("span", { class: "ni-i", "aria-hidden": "true" }, NOTE_ICON[x.type] || "•"),
          h("span", { class: "ni-b" }, h("b", {}, x.title), h("span", {}, x.message), h("small", {}, UI.ago(x.t))))))
          : h("div", { class: "bell-empty" }, "ما فيه تنبيهات. نخبرك هنا لما تحتاج خطوة منك أو توصلك ردود."),
        h("div", { class: "bell-f" }, h("button", { type: "button", class: "lnk", onclick: () => { close(); open({ target: "settings/notify" }); } }, "إعدادات التنبيهات")));
    };
    const close = () => { drop.hidden = true; btn.setAttribute("aria-expanded", "false"); };
    btn.addEventListener("click", () => { drop.hidden = !drop.hidden; btn.setAttribute("aria-expanded", String(!drop.hidden)); paint(); });
    document.addEventListener("click", (e) => { if (!drop.hidden && !wrap.contains(e.target)) close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !drop.hidden) { close(); btn.focus(); } });
    try { HA.ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c[HA.notify.KEY]) paint(); }); } catch { /* */ }
    paint();
    return wrap;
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
    const close = () => { root.replaceChildren(); document.removeEventListener("keydown", esc); };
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
  UI.fmtDate = (t) => (t ? new Date(t).toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "short" }) : "");
  UI.ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "الآن" : m < 60 ? `قبل ${m} د` : m < 1440 ? `قبل ${Math.round(m / 60)} س` : `قبل ${Math.round(m / 1440)} يوم`; };
  UI.download = (name, text, type = "application/json") => { const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove(); };
})(globalThis);
