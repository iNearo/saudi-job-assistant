/* A single next action in the toolbar, with the full controls in the workspace. */
(function (g) {
  const HA = g.HA, UI = HA.ui, h = UI.h, ext = HA.ext, send = UI.send;
  const root = document.getElementById("pop");

  async function open(hash) {
    try { await send({ type: "app:open", hash }); window.close(); }
    catch (e) { UI.toast(e.message, 6000); }
  }

  async function draw() {
    let d;
    try { d = await send({ type: "popup:data" }); }
    catch (e) { root.replaceChildren(h("p", { class: "err" }, e.message)); return; }
    const [search, auto, apply, email, linkedin] = await Promise.all([
      HA.store.get("searchState", null), HA.store.get("autoState", null),
      HA.store.get("applyState", null), HA.store.get("outreachState:email", null),
      HA.store.get("outreachState:li", null),
    ]);
    const automation = [auto, apply, email, linkedin].find((run) => run?.running);
    const searching = !!search?.running;
    const setup = !d.onboarded || !d.profile;
    const openApp = h("button", { class: "btn", id: "popApp", type: "button", onclick: () => open("jobs") }, "افتح الإضافة");
    let panel;
    if (automation || searching) {
      const stop = h("button", { class: "btn danger", id: "popStop", type: "button", onclick: async (e) => {
        await UI.busy(e.currentTarget, async () => {
          try {
            if (automation) {
              await send({ type: "auto:stop" });
              await send({ type: "apply:stop" });
              await send({ type: "outreach:stop" });
            } else await send({ type: "search:stop" });
          } catch (err) { UI.toast(err.message, 6000); }
        });
        draw();
      } }, automation ? "إيقاف الكل" : "إيقاف البحث");
      const message = (automation || search)?.msg;
      const progress = typeof search?.idx === "number" && search.plan?.length && searching
        ? h("progress", { max: search.plan.length, value: Math.min(search.idx, search.plan.length), "aria-label": "تقدّم البحث" }) : null;
      panel = h("section", { class: "card popup-state popup-running" }, HA.icon("timer"),
        h("h2", {}, searching ? "البحث جارٍ" : "التشغيل جارٍ"),
        message ? h("p", {}, message) : null, progress, stop, openApp);
    } else if (setup) {
      panel = h("section", { class: "card popup-state", id: "popSetup" }, HA.icon("user"),
        h("h2", {}, "جهّز ملفك الوظيفي"),
        h("p", {}, "أضف بياناتك وسيرتك وحدّد الوظائف التي تبحث عنها."),
        h("button", { class: "btn p", id: "popOpen", type: "button", onclick: () => open("welcome") }, "ابدأ الإعداد"));
    } else if (d.review) {
      const review = h("button", { class: "btn p", type: "button", onclick: async (e) => {
        await UI.busy(e.currentTarget, async () => {
          try { await send({ type: "review:open" }); window.close(); }
          catch (err) { UI.toast(err.message, 6000); }
        });
      } }, "راجع الرسائل");
      panel = h("section", { class: "card popup-state popup-review" }, HA.icon("mail"),
        h("h2", {}, "تحتاج مراجعتك"), h("p", {}, `رسائل تنتظر المراجعة قبل الإرسال: ${d.review}`), review, openApp);
    } else {
      panel = h("section", { class: "card popup-state" }, HA.icon(d.ready ? "briefcase-business" : "user"),
        h("h2", {}, d.ready ? "جاهز للبحث عن وظائف" : "أكمل ملفك الوظيفي"),
        h("button", { class: "btn p", id: "popApp", type: "button", onclick: () => open(d.ready ? "jobs" : "profile") },
          d.ready ? "افتح الوظائف" : "افتح ملفي"));
    }
    root.replaceChildren(panel);
  }

  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !["searchState", "autoState", "applyState", "outreachState:email", "outreachState:li",
      "profile", "cvFile", "goals", "onboarded", "reviewQ"].some((key) => key in changes)) return;
    clearTimeout(draw._t);
    draw._t = setTimeout(draw, 180);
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
