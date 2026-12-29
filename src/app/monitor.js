/* شاشة المتابعة (2x2): the workers of a side-by-side run (background/engine.js) — one pane per slot: the site, the job, a live status pill,
   the step feed, the last picture of its page, «فتح التبويب» (jump to the real tab: sign-in, captcha, Nafath) and «تخطّي» (skip that job).
   When a slot's site has no jobs left, the engine gives it the next site — the pane follows by itself. Reads runState only; never sends data anywhere. */
(function (g) {
  const HA = g.HA, ext = HA.ext, PN = HA.PNAME || { linkedin: "LinkedIn", jadarat: "جدارات", bayt: "Bayt", naukrigulf: "Naukrigulf", gulftalent: "GulfTalent", indeed: "Indeed" };
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); } for (const k of kids.flat()) if (k != null) e.append(k); return e; };
  const send = (m) => ext.runtime.sendMessage(m).catch(() => ({}));
  const shots = {}, zoom = $("zoom"), preview = zoom.querySelector("img");
  let enlarged;
  function enlarge(x, shot) {
    enlarged = x;
    preview.src = shot.url;
    zoom.showModal();
  }
  zoom.addEventListener("click", () => zoom.close());
  zoom.addEventListener("close", () => { enlarged = null; preview.removeAttribute("src"); });

  async function draw() {
    const s = await HA.store.get("runState", null), grid = $("grid");
    const r = Object.values(s?.results || {}), n = (k) => r.filter((x) => x.k === k).length;
    $("tot").replaceChildren(...(s ? [
      el("span", { class: "pill run" }, s.sim ? `✔ وصل لآخر خطوة ${n("ok")}` : `✔ مُرسل ${n("sent")}`),
      el("span", { class: "pill wait" }, `⏸ ينتظرك ${n("wait")}`),
      el("span", { class: "pill" }, `✗ ما نجح ${n("fail")}`),
      el("span", { class: "pill" }, `${r.length} من ${s.queue?.length || 0}`),
    ] : []));
    $("left").textContent = s?.running && s.sitesLeft?.length ? "بعدها: " + s.sitesLeft.map((x) => PN[x] || x).join("، ") : s && !s.running ? (s.msg || "") : "";
    $("stop").hidden = !s?.running;
    const slots = s?.slots || (s?.running ? [{ i: 0, site: null, msg: s.msg, feed: [{ t: s.msg }], tabId: s.tabId, jobId: null }] : []);
    if (zoom.open && enlarged) {
      const current = slots[enlarged.i], shot = shots[enlarged.i];
      if (!s?.running || !current || current.jobId !== enlarged.jobId || !fresh(shot, current) || !fresh(shot, enlarged)) zoom.close();
      else if (preview.src !== shot.url) preview.src = shot.url;
    }
    if (!slots.length) { grid.className = "grid4"; grid.replaceChildren(el("div", { class: "empty" }, "ما فيه تشغيل شغّال الحين.")); return; }
    grid.className = "grid4 n" + Math.min(slots.length, 4);
    grid.replaceChildren(...slots.map((x) => pane(x, s)));
  }
  function pane(x, s) {
    const state = !s.running || x.idle ? "idle" : x.wait ? "wait" : "run";
    const pill = el("span", { class: "pill " + (state === "idle" ? "" : state) }, el("span", { class: "dot" }), state === "wait" ? "يحتاجك" : state === "run" ? "شغّال" : "خلص");
    const shot = shots[x.i];
    return el("section", { class: "pane " + state, "aria-label": "المربع " + (x.i + 1) },
      el("div", { class: "ph" }, el("div", { class: "grow" }, el("b", {}, x.site ? PN[x.site] || x.site : "ينتظر موقع"), el("div", { class: "job" }, [x.title, x.company].filter(Boolean).join(" — ") || " ")), pill),
      el("div", { class: "pbar" + (state === "run" ? " busy" : "") }, el("i")),
      el("div", { class: "pb" },
        /* a picture only while it is FRESH and of this slot's current site (a worker's tab is reused from site to site: a Bayt picture showed under «جدارات»).
           A background tab cannot be photographed (browser rule) — then no empty picture box: the steps get the whole pane. */
        fresh(shot, x) ? el("div", { class: "shot" }, el("img", { src: shot.url, alt: "صورة صفحة " + (PN[x.site] || x.site || ""), onclick: () => enlarge(x, shot), tabindex: 0, role: "button", onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); enlarge(x, shot); } } }), el("span", { class: "age" }, ago(shot.at))) : el("div", { class: "none" }, el("div", { class: "ghost", "aria-hidden": "true" }, el("i"), el("i", { class: "f" }), el("i", { class: "f" }), el("i", { class: "s" }), state === "run" ? el("span", { class: "cur" }) : null), el("span", { class: "why" }, x.tabId == null ? "ينتظر دوره…" : s.windows ? "الصفحة شغّالة في نافذتها." : s.live ? "العرض الحي يجهز… أول صورة خلال ثواني." : "شغّال بالخلفية — شغّل «عرض حي» من الإعدادات المتقدمة لو تبي صور. الخطوات تحت أول بأول.")),
        el("ul", { class: "feed", "aria-live": "polite" }, (x.feed?.length ? x.feed : [{ t: x.msg || "…" }]).slice(-14).map((f) => el("li", { title: f.t }, f.t)))),
      el("div", { class: "pf" },
        el("button", { class: "btn sm" + (x.wait ? " p" : ""), type: "button", disabled: x.tabId == null || !s.running || undefined, onclick: () => send({ type: "engine:show", slot: x.i }) }, s.windows ? "اعرض النافذة" : "اعرض الصفحة"),
        el("button", { class: "btn sm", type: "button", disabled: !x.jobId || !s.running || undefined, onclick: () => send({ type: "engine:skip", slot: x.i }) }, "تخطّي")));
  }
  const fresh = (sh, x) => !!sh && sh.tabId === x.tabId && sh.site === x.site && sh.jobId === x.jobId && Date.now() - sh.at < 90e3;
  const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? `قبل ${s} ث` : `قبل ${Math.round(s / 60)} د`; };
  setInterval(() => document.querySelectorAll(".shot .age").length && draw(), 10000);
  async function loadShots() { const n = (await HA.store.get("runState", null))?.slots?.length || 1; for (let i = 0; i < n; i++) { const v = await HA.store.get("paneShot:" + i, null); if (v) shots[i] = v; } }

  $("stop").addEventListener("click", () => send({ type: "engine:stop" }));
  let t; ext.storage.onChanged.addListener((c, area) => {
    if (area !== "local") return;
    for (const k of Object.keys(c)) if (k.startsWith("paneShot:")) shots[k.slice(9)] = c[k].newValue;
    if (c.runState || Object.keys(c).some((k) => k.startsWith("paneShot:"))) { clearTimeout(t); t = setTimeout(draw, 250); }
  });
  loadShots().then(draw);
})(globalThis);
