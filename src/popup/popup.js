/* the toolbar dropdown: name + streak + today/total, the two start buttons (full / detailed), live automation status, compact account switches */
(function (g) {
  const HA = g.HA, UI = HA.ui, h = UI.h, ext = HA.ext, send = UI.send;
  const root = document.getElementById("pop");
  const daysAr = (n) => (n === 1 ? "يوم" : n === 2 ? "يومين" : n >= 3 && n <= 10 ? `${n} أيام` : `${n} يوم`);
  const open = (hash) => { send({ type: "app:open", hash }).catch(() => {}); try { window.close(); } catch { /* ignore */ } };
  const photoUrl = (f) => (f?.b64 ? `data:${f.type || "image/jpeg"};base64,${f.b64}` : "");
  let card = null;

  async function draw() {
    let d; try { d = await send({ type: "popup:data" }); } catch (e) { return root.replaceChildren(h("p", { class: "err" }, e.message)); }
    const au = await HA.store.get("autoState", null), ap = await HA.store.get("applyState", null), oe = await HA.store.get("outreachState:email", null), ol = await HA.store.get("outreachState:li", null);
    const run = !!(au?.running || ap?.running || oe?.running || ol?.running);
    if (!d.onboarded || !d.profile) {
      return root.replaceChildren(h("div", { class: "card", id: "popSetup" }, h("h2", { style: "margin-top:0" }, "مساعد التوظيف"), h("p", {}, "أكمل إعداد بياناتك وسيرتك مرة وحدة، وبعدها تقدر تبدأ التقديم من هنا بضغطة."), h("button", { class: "btn p", style: "width:100%", id: "popOpen", onclick: () => open("welcome") }, "ابدأ الإعداد ←")));
    }
    const p = d.profile, nameAr = [p.firstName, p.lastName].filter(Boolean).join(" "), nameEn = [p.firstNameEn, p.lastNameEn].filter(Boolean).join(" "), st = d.stats, nSel = d.selected.jobs + d.selected.recs;
    const ready = d.accounts.filter((a) => a.kind !== "listing" && a.on && a.state === "on").length, need = d.accounts.filter((a) => a.kind !== "listing").length;
    card = card || HA.autoui.card({ noStop: true });
    const ctl = run
      ? h("button", { class: "btn danger", id: "popStop", style: "width:100%", onclick: async (e) => { await UI.busy(e.target, async () => { try { await send({ type: "auto:stop" }); await send({ type: "apply:stop" }); await send({ type: "outreach:stop" }); } catch (er) { UI.toast(er.message, 5000); } }); draw(); } }, "⏸ إيقاف الكل")
      : h("div", { class: "pbtns", style: "display:grid;gap:8px" },
        h("button", { class: "btn p", id: "popAll", style: "font-size:16px;padding:12px", onclick: () => open("start") }, "▶ ابدأ (بحث + تقديم)"),
        h("button", { class: "btn", id: "popAuto", onclick: () => open("detailed") }, `🎛 الأتمتة التفصيلية${nSel ? ` (${nSel})` : ""}`));
    root.replaceChildren(
      h("div", { class: "card prof", id: "popProf" },
        h("div", { class: "pr-top" }, h("div", { class: "avatar", "aria-hidden": "true" }, d.photo ? h("img", { src: photoUrl(d.photo), alt: "" }) : (p.firstName || "؟").trim()[0]),
          h("div", { style: "flex:1;min-width:0" }, h("b", { class: "pr-name" }, nameAr), nameEn ? h("div", { class: "pr-en", dir: "ltr" }, nameEn) : null),
          h("button", { class: "btn sm", id: "popApp", onclick: () => open("jobs") }, "فتح البرنامج ↗")),
        h("div", { class: "streak" + (st.hitToday ? " on" : "") }, h("span", { class: "fire", "aria-hidden": "true" }, "🔥"), h("div", {}, h("b", {}, st.streak ? `${daysAr(st.streak)} متتالية` : "لا توجد سلسلة بعد"), h("div", { class: "sub" }, st.hitToday ? "قدّمت اليوم ✔" : "قدّم اليوم وابدأ سلسلتك"))),
        h("div", { class: "kpis" }, h("div", {}, h("b", {}, String(st.today)), h("span", {}, "اليوم")), h("div", {}, h("b", {}, String(st.total)), h("span", {}, "الإجمالي")), h("div", {}, h("b", {}, String(d.cap)), h("span", {}, "الحد اليومي"))),
        !d.ready ? h("div", { class: "warn", style: "margin-top:8px" }, "بياناتك ناقصة (الاسم أو السيرة أو الهدف) — أكملها من البرنامج.") : null,
        d.aiReady ? null : h("div", { class: "hint", id: "popAiHint", style: "margin-top:8px;background:var(--maybe-bg);color:var(--maybe);padding:8px 10px;border-radius:12px" }, "🤖 الوكيل الذكي غير جاهز — يكمّل التقديم المتعثّر (LinkedIn، مواقع الجهات). أضف مفتاح Claude من ", h("a", { href: "#", id: "popAiSet", onclick: (e) => { e.preventDefault(); open("settings"); } }, "الإعدادات"), "."),
        ap?.running && ap.queue?.length ? h("div", { class: "runcard pop-run", id: "popRun" }, h("b", {}, `📨 التقديم: ${Math.min((ap.idx || 0) + 1, ap.queue.length)} من ${ap.queue.length}${ap.dryRun ? " — اختبار" : ""}`), h("div", { class: "prog", style: "margin:6px 0" }, h("i", { style: `width:${Math.max(2, Math.round(((ap.idx || 0) / ap.queue.length) * 100))}%` })), (() => { const m = Object.values(ap.lanes || {}).find((x) => /فاصل/.test(x)) || ap.msg; return m ? h("div", { class: "hint", style: "margin:0" }, "⏱ " + String(m).slice(0, 90)) : null; })()) : null,
        h("div", { style: "margin-top:8px" }, card), ctl,
        d.review ? h("button", { class: "btn", style: "width:100%;margin-top:8px", onclick: () => send({ type: "review:open" }) }, `✉ مراجعة ${d.review} رسالة قبل الإرسال`) : null),
      h("div", { class: "card", id: "popAccts" },
        h("div", { class: "row space" }, h("b", {}, "حساباتي والتقديم"), h("span", { class: "tag " + (ready === need ? "good" : ready ? "maybe" : "weak") }, `${ready} من ${need} جاهز`)),
        h("div", { class: "plist", style: "margin-top:6px" }, d.accounts.map((a) => {
          const sw = h("button", { class: "sw", type: "button", role: "switch", "aria-checked": String(a.on), "aria-label": a.ar, onclick: async () => { try { await send({ type: "apply:toggle", id: a.id, on: !a.on }); } catch (e) { UI.toast(e.message, 5000); } draw(); } }, h("i"));
          const stT = a.kind === "listing" ? "موقع إعلانات" : a.state === "on" ? "الحساب مربوط" : a.state === "off" ? (a.id === "gmail" ? "غير مربوط" : "سجّل دخولك") : "ما انفحص بعد";
          const li = a.id === "linkedin" ? h("label", { class: "row", style: "grid-column:2/-1;gap:6px;cursor:pointer;flex-wrap:nowrap;align-items:center;margin:0" }, (() => { const c = h("input", { type: "checkbox", id: "popLiMsg", checked: d.liMessages || undefined, style: "width:16px;height:16px;min-height:0;flex:none" }); c.addEventListener("change", async () => { try { await send({ type: "apply:liMessages", on: c.checked }); } catch (e) { UI.toast(e.message, 4000); } }); return c; })(), h("small", {}, "راسل المسؤولين (رسائل خاصة) مع التقديم")) : null;
          return h("div", { class: "pacc", id: "pa-" + a.id }, h("div", { class: "mark m-" + a.id, "aria-hidden": "true" }, a.logo ? h("img", { src: a.logo, alt: "" }) : a.ar.trim()[0]), h("div", { style: "min-width:0" }, h("b", {}, a.ar), h("small", {}, h("span", { class: "dot " + a.state }), stT)), sw, li);
        }))),
      h("div", { class: "links" }, h("button", { class: "btn", id: "popSettings", onclick: () => open("settings") }, "الإعدادات")));
  }
  ext.storage.onChanged.addListener((c, area) => {
    if (area !== "local") return;
    const applyMoved = (ch) => { const o = ch?.oldValue || {}, n = ch?.newValue || {}; return !!o.running !== !!n.running || Object.keys(o.results || {}).length !== Object.keys(n.results || {}).length || !!o.waiting !== !!n.waiting; };
    if (c.applyState && !applyMoved(c.applyState) && Object.keys(c).length === 1) return;          // only the step message changed
    if (!(c.apps || c.accounts || c.applyState || c.settings || c.selection || c.profile || c["outreachState:email"] || c["outreachState:li"] || c.reviewQ || (c.autoState && !!c.autoState.oldValue?.running !== !!c.autoState.newValue?.running))) return;
    clearTimeout(draw._t); draw._t = setTimeout(draw, 250);
  });
  draw();
  /* [PERF] how long this page took to show, and how often storage changes make it redraw (numbers only, to Live Debug) */
  try {
    const perfLog = (msg, did) => HA.ext.runtime.sendMessage({ type: "dev:log", e: { src: "AUTO", kind: "info", msg: "[PERF] popup " + msg, did } }).catch(() => {});
    requestAnimationFrame(() => setTimeout(() => perfLog(`opened in ${Math.round(performance.now())} ms`, { ms: Math.round(performance.now()) }), 0));
    let ev = 0, bytes = 0; const keys = {};
    HA.ext.storage.onChanged.addListener((c, area) => { if (area !== "local") return; ev++; for (const k in c) { const b = JSON.stringify(c[k].newValue ?? null).length; bytes += b; keys[k] = (keys[k] || 0) + 1; } });
    setInterval(() => { if (!ev) return; perfLog(`${ev} storage changes in the last 60 s (${Math.round(bytes / 1024)} KB re-read): ${Object.entries(keys).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k}×${n}`).join(", ")}`, { events: ev, kb: Math.round(bytes / 1024), keys: { ...keys } }); ev = 0; bytes = 0; for (const k in keys) delete keys[k]; }, 60e3);
  } catch { /* */ }
})(globalThis);
