/* «📌 لوحة عائمة» — a small always-on-top window (Chrome / Edge «Document Picture-in-Picture», like YouTube's mini player) that follows the run
   while the person works in other programs: the job now, the step, how many are left, the last Self-Debug fix, a Stop button and «إخفاء» (hide).
   It shows the extension's own status only (a company site cannot be drawn inside it), reads it from storage as it changes, and closes with
   this page. The browser opens it only on a click; Firefox has no such window, so the button is not shown there. */
(function (g) {
  const HA = g.HA, ext = HA.ext, UI = HA.ui;          // app/ui.js
  const ok = () => "documentPictureInPicture" in g;
  let pip = null;

  const CSS = `
    :root{color-scheme:light dark;--bg:#ffffff;--fg:#14201a;--mute:#5d6b63;--line:#dfe5e1;--acc:#1f8a5b;--warn:#9a6700;--bad:#b42318;--track:#e9eeeb}
    @media (prefers-color-scheme:dark){:root{--bg:#141a17;--fg:#e8efe9;--mute:#9aa8a0;--line:#2a332e;--acc:#3fbf86;--warn:#e3b341;--bad:#f97066;--track:#25302a}}
    *{box-sizing:border-box}html,body{margin:0;height:100%}
    body{background:var(--bg);color:var(--fg);font:13px/1.6 "IBM Plex Sans Arabic",system-ui,sans-serif;display:flex;flex-direction:column}
    header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border-bottom:1px solid var(--line)}
    header b{font-size:13px;font-weight:600}
    main{padding:10px 12px;display:grid;gap:6px;overflow:auto}
    .job{font-weight:600;font-size:14px}
    .mute{color:var(--mute)}
    .bar{height:6px;border-radius:3px;background:var(--track);overflow:hidden}.bar i{display:block;height:100%;background:var(--acc);transition:width .4s}
    .fix{color:var(--warn)}
    .row{display:flex;gap:8px;margin-top:4px}
    button{font:inherit;font-size:12px;padding:4px 12px;border-radius:7px;border:1px solid var(--line);background:transparent;color:var(--fg);cursor:pointer}
    button:hover{border-color:var(--mute)}
    button.stop{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 45%,transparent)}
    .idle{color:var(--mute);padding:8px 0}`;

  /* what is running now, from the same storage the app reads */
  async function status() {
    const [ap, au, se, jobs, log] = await Promise.all(["applyState", "autoState", "searchState", "jobs", "devLog"].map((k) => HA.store.get(k, null)));
    const since = (ap?.running && ap.startedAt) || (au?.running && au.startedAt) || 0;
    const recent = (log || []).filter((e) => !since || e.t >= since);
    const lastStep = [...recent].reverse().find((e) => (e.src === "APPLY" || e.src === "AGENT") && !/^\[(CLICK|SEARCH)\]/.test(e.msg || ""));
    const lastFix = [...recent].reverse().find((e) => /^🛠 انحلّت/.test(e.msg || "") || (e.kind === "heal" && /Resolved/.test(e.msg || "")));
    if (ap?.running) {
      const q = ap.queue || [], i = Math.min(ap.idx || 0, Math.max(0, q.length - 1)), j = (jobs || {})[q[i]] || {};
      return { on: true, job: [j.title, j.company].filter(Boolean).join(" — ") || "وظيفة", step: lastStep?.msg || "نجهّز…", n: Math.min((ap.idx || 0) + 1, q.length), of: q.length, fix: lastFix?.msg || "", test: !!ap.devRun };
    }
    if (au?.running) return { on: true, job: "الأتمتة شغّالة", step: au.msg || "", fix: lastFix?.msg || "" };
    if (se?.running) return { on: true, job: "نبحث عن وظايف", step: `${se.msg || ""}${se.found ? ` — لقينا ${se.found} جديدة` : ""}` };
    return { on: false };
  }

  function draw(d, st) {
    const b = d.body, el = (tag, cls, txt) => { const e = d.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
    const main = el("main");
    if (!st.on) main.append(el("div", "idle", "ما فيه تقديم شغّال الحين. تقدر تخلّي اللوحة مفتوحة — تتحدّث لحالها أول ما يبدأ."));
    else {
      main.append(el("div", "job", st.job));
      if (st.step) main.append(el("div", "mute", "الخطوة: " + String(st.step).slice(0, 140)));
      if (st.of) { const bar = el("div", "bar"), fill = el("i"); fill.style.width = Math.round((st.n / st.of) * 100) + "%"; bar.append(fill); main.append(bar, el("div", "mute", `${st.n} من ${st.of} وظايف${st.test ? " — اختبار بدون تقديم" : ""}`)); }
      if (st.fix) main.append(el("div", "fix", String(st.fix).replace(/^\[SELF-DEBUG\][^→]*→\s*/, "🛠 ").slice(0, 120)));
    }
    const row = el("div", "row");
    if (st.on) { const stop = el("button", "stop", "إيقاف"); stop.type = "button"; stop.addEventListener("click", stopAll); row.append(stop); }
    const hide = el("button", "", "إخفاء"); hide.type = "button"; hide.title = "تسكّر اللوحة — ترجّعها من زر 📌 في الإضافة"; hide.addEventListener("click", () => pip?.close()); row.append(hide);
    main.append(row);
    const old = b.querySelector("main"); if (old) old.replaceWith(main); else b.append(main);
  }
  async function stopAll() {
    for (const type of ["auto:stop", "apply:stop", "search:stop"]) await ext.runtime.sendMessage({ type }).catch(() => {});
  }

  async function open() {
    if (!ok()) return UI.toast?.("اللوحة العائمة تحتاج كروم أو إيدج حديث.", 5000);
    if (pip && !pip.closed) { pip.focus?.(); return; }
    const size = (await HA.store.get("settings", {}))?.ui?.floatSize || { width: 320, height: 280 };
    pip = await g.documentPictureInPicture.requestWindow({ width: size.width, height: size.height });
    const d = pip.document;
    d.documentElement.lang = "ar"; d.documentElement.dir = "rtl"; d.title = "مساعد التوظيف";
    const font = d.createElement("link"); font.rel = "stylesheet"; font.href = ext.runtime.getURL("fonts/fonts.css");
    const style = d.createElement("style"); style.textContent = CSS;
    d.head.append(font, style);
    const head = d.createElement("header"), t = d.createElement("b"); t.textContent = "📌 مساعد التوظيف"; head.append(t); d.body.append(head);
    const paint = async () => { if (pip && !pip.closed) draw(d, await status().catch(() => ({ on: false }))); };
    await paint();
    let timer = null;
    const onChange = (c, area) => { if (area === "local" && (c.applyState || c.autoState || c.searchState || c.devLog)) { clearTimeout(timer); timer = setTimeout(paint, 250); } };
    ext.storage.onChanged.addListener(onChange);
    pip.addEventListener("resize", () => { clearTimeout(pip._rs); pip._rs = setTimeout(() => HA.store.patch("settings", (s) => { s.ui = { ...(s.ui || {}), floatSize: { width: pip.innerWidth, height: pip.innerHeight } }; return s; }, {}).catch(() => {}), 600); });
    pip.addEventListener("pagehide", () => { ext.storage.onChanged.removeListener(onChange); pip = null; });
  }

  /* the 📌 button in the top bar (not shown where the browser has no such window) */
  UI.floatButton = () => {
    if (!ok()) return null;
    const b = document.createElement("button");
    b.type = "button"; b.className = "ib"; b.id = "floatBtn"; b.textContent = "📌";
    b.title = "لوحة عائمة — تتابع التقديم فوق كل النوافذ"; b.setAttribute("aria-label", "لوحة عائمة");
    b.addEventListener("click", () => open().catch((e) => UI.toast?.("ما قدرنا نفتح اللوحة: " + String(e.message || e).slice(0, 80), 5000)));
    return b;
  };
  HA.float = { open, status };
})(globalThis);
