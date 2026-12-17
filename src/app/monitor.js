/* شاشة المتابعة (2x2): the workers of a side-by-side run (background/engine.js) — one pane per slot: the site, the job, a live status pill,
   the step feed, the last picture of its page, «فتح التبويب» (jump to the real tab: sign-in, captcha, Nafath) and «تخطّي» (skip that job).
   When a slot's site has no jobs left, the engine gives it the next site — the pane follows by itself. Reads runState only; never sends data anywhere. */
(function (g) {
  const HA = g.HA, ext = HA.ext, PN = HA.PNAME || { linkedin: "LinkedIn", jadarat: "جدارات", bayt: "Bayt", naukrigulf: "Naukrigulf", gulftalent: "GulfTalent", indeed: "Indeed" };
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); } for (const k of kids.flat()) if (k != null) e.append(k); return e; };
  const send = (m) => ext.runtime.sendMessage(m).catch(() => ({}));
  const shots = {};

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
      el("div", { class: "pb" },
        el("div", { class: "shot" }, shot && Date.now() - shot.at < 10 * 60e3 ? el("img", { src: shot.url, alt: "آخر صورة لصفحة " + (PN[x.site] || x.site || "") }) : el("div", { class: "none" }, "التبويب شغّال في الخلفية. اضغط «فتح التبويب» تشوف الصفحة نفسها.")),
        el("ul", { class: "feed", "aria-live": "polite" }, (x.feed?.length ? x.feed : [{ t: x.msg || "…" }]).map((f) => el("li", { title: f.t }, f.t)))),
      el("div", { class: "pf" },
        el("button", { class: "btn sm" + (x.wait ? " p" : ""), type: "button", disabled: x.tabId == null || !s.running || undefined, onclick: () => send({ type: "engine:show", slot: x.i }) }, "فتح التبويب"),
        el("button", { class: "btn sm", type: "button", disabled: !x.jobId || !s.running || undefined, onclick: () => send({ type: "engine:skip", slot: x.i }) }, "تخطّي")));
  }
  async function loadShots() { for (let i = 0; i < 4; i++) { const v = await HA.store.get("paneShot:" + i, null); if (v) shots[i] = v; } }

  $("stop").addEventListener("click", () => send({ type: "engine:stop" }));
  let t; ext.storage.onChanged.addListener((c, area) => {
    if (area !== "local") return;
    for (const k of Object.keys(c)) if (k.startsWith("paneShot:")) shots[k.slice(9)] = c[k].newValue;
    if (c.runState || Object.keys(c).some((k) => k.startsWith("paneShot:"))) { clearTimeout(t); t = setTimeout(draw, 250); }
  });
  loadShots().then(draw);
})(globalThis);
