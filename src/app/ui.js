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
    for (const kid of kids.flat(9)) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return e;
  };
  const h = UI.h;
  /* replaceChildren/append stringify arrays ("[object HTMLDivElement]"): accept nested arrays and skip null/false like h() does */
  for (const m of ["replaceChildren", "append", "prepend"]) { const orig = Element.prototype[m]; Element.prototype[m] = function (...k) { return orig.apply(this, k.flat(9).filter((x) => x != null && x !== false)); }; }
  /* the version that is REALLY running, in the corner of every page (dashboard + toolbar popup) from the first moment */
  { const put = () => { if (document.getElementById("verBadge")) return; let v = ""; try { v = HA.ext.runtime.getManifest().version; } catch { /* */ } if (!v) return; document.body.append(h("div", { id: "verBadge", dir: "ltr", title: "رقم إصدار الإضافة المشغّل الحين" }, "v" + v)); };
    if (document.body) put(); else document.addEventListener("DOMContentLoaded", put); }
  UI.toast = (t, ms = 3200) => { const el = document.getElementById("toast"); el.textContent = t; el.classList.add("show"); clearTimeout(UI._t); UI._t = setTimeout(() => el.classList.remove("show"), ms); };
  UI.send = async (m) => { const r = await HA.ext.runtime.sendMessage(m); if (!r) throw new Error("الإضافة ما ردّت. أعد تحميلها."); if (!r.ok) throw new Error(r.error || "خطأ غير معروف"); return r; };
  UI.busy = async (btn, fn) => { const t = btn.textContent; btn.disabled = true; try { return await fn(); } finally { btn.disabled = false; btn.textContent = t; } };
  UI.field = (label, input, hint) => h("div", { class: "field" }, h("label", { class: "f" }, label), input, hint ? h("div", { class: "hint" }, hint) : null);
  UI.chip = (label, on, onToggle) => { const b = h("button", { type: "button", class: "chip", "aria-pressed": String(!!on) }, label); b.addEventListener("click", () => { const v = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", String(v)); onToggle(v); }); return b; };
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
    return h("div", {},
      h("div", { class: "scorerow" }, UI.ring(res.total), h("div", { style: "flex:1;min-width:220px" }, res.cats.map((c) => h("div", { class: "bar" }, h("div", { class: "t" }, h("span", {}, c.key), h("span", { class: "muted" }, `${c.score}/${c.max}`)), h("div", { class: "track" }, h("div", { class: "fill", style: `width:${(c.score / c.max) * 100}%;background:${col(c)}` })))))),
      tips.length ? h("ul", { class: "tips", style: "margin-top:14px" }, tips.map((t) => h("li", { class: "p-" + (t.p || "lo") }, typeof t === "string" ? t : t.t))) : h("p", { class: "ok" }, "سيرتك ممتازة من ناحية قراءة أنظمة التوظيف."));
  };
  UI.fmtDate = (t) => (t ? new Date(t).toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "short" }) : "");
  UI.ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "الآن" : m < 60 ? `قبل ${m} د` : m < 1440 ? `قبل ${Math.round(m / 60)} س` : `قبل ${Math.round(m / 1440)} يوم`; };
  UI.download = (name, text, type = "application/json") => { const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove(); };
})(globalThis);
