/* On-page helper for the job sites (Jadarat, LinkedIn, Bayt, GulfTalent, Naukrigulf, Indeed, Awamir, ejob3): answers the background's scrape/detail requests and shows a small panel
   (fit score, save, fill my details, apply by e-mail). It never submits anything by itself. */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  if (!HA.sites?.site() || g.__haLoaded) return;
  g.__haLoaded = true;
  /* «سجّل دخول» for Jadarat opens the user-type page with #ha-seeker: we only click the job seeker's «تسجيل الدخول» (a navigation) so the person lands on the Nafath page
     and types his own civil ID there — nothing is typed or submitted by the extension */
  if (HA.sites.site() === "jadarat" && /UserTypeSelection/i.test(location.pathname) && /ha-seeker/.test(location.hash)) {
    (async () => {
      try { if (Date.now() - (+sessionStorage.getItem("ha-seeker-at") || 0) < 60000) return; } catch { /* storage unavailable */ }
      for (let i = 0; i < 48; i++) {
        const a = [...document.querySelectorAll("a, button")].find((x) => /^تسجيل الدخول$/.test((x.innerText || "").trim()) && !/employer/i.test(x.getAttribute("href") || ""));
        if (a) { try { sessionStorage.setItem("ha-seeker-at", String(Date.now())); } catch { /* ignore */ } a.click(); return; }
        await new Promise((r) => setTimeout(r, 250));
      }
    })();
  }
  const msg = (m) => ext.runtime.sendMessage(m).catch((e) => ({ ok: false, error: String(e.message || e) }));

  /* ---- requests from the background ---- */
  ext.runtime.onMessage.addListener((m, _s, send) => {
    if (m?.type === "ha:scrape") {
      (async () => {
        const li = HA.sites.site() === "linkedin";
        if (/authwall|\/login|\/uas\/|checkpoint|signin|sign-in/i.test(location.href) || (li && !/^\/jobs\//.test(location.pathname))) return send({ jobs: [], blocked: "login" });
        const jobs = await HA.sites.scrapeList({ query: m.query });
        if (HA.sites.wall) return send({ jobs: [], blocked: "captcha", note: HA.sites.note || "" });
        send({ jobs, blocked: false, note: HA.sites.note || "" });
      })().catch((e) => send({ jobs: [], error: String(e.message || e), note: `خطأ أثناء قراءة الصفحة: ${String(e.message || e).slice(0, 80)}` }));
      return true;
    }
    if (m?.type === "ha:probe") { try { send(HA.sites.probe()); } catch (e) { send({ error: String(e.message || e) }); } return false; }
    if (m?.type === "ha:detail") {
      (async () => { const r = await HA.sites.ready(); if (r && r.ok === false) return send({ error: r.why }); send(HA.sites.detail()); })().catch((e) => send({ error: String(e.message || e) }));
      return true;
    }
    return false;
  });

  /* ---- floating panel (shadow DOM so site CSS can't break it) ---- */
  const host = document.createElement("div");
  host.id = "ha-host"; host.style.cssText = "all:initial;position:fixed;z-index:2147483646;bottom:18px;left:18px;";
  const root = host.attachShadow({ mode: "open" });
  /* Light / Dark / Automatic (Settings → المظهر واللغة) */
  const themeNow = () => HA.theme?.isDark().then((d) => host.classList.toggle("dk", d)).catch(() => {});
  themeNow(); try { HA.ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c.settings) themeNow(); }); } catch { /* */ }
  root.innerHTML = `
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap">
  <style>
    :host{all:initial}
    *{box-sizing:border-box;font-family:"IBM Plex Sans Arabic","Noto Sans Arabic","SF Arabic","Geeza Pro","Segoe UI","Dubai",Tahoma,Arial,sans-serif}
    .fab{width:52px;height:52px;border-radius:50%;border:0;cursor:pointer;background:#0b6b4f;color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.28);display:grid;place-items:center;font-size:13px;font-weight:700;position:relative}
    .fab svg{width:24px;height:24px}
    .badge{position:absolute;top:-6px;right:-6px;min-width:22px;height:22px;border-radius:11px;background:#fff;color:#0b6b4f;font-size:12px;font-weight:700;display:grid;place-items:center;padding:0 5px;border:2px solid #0b6b4f}
    .panel{position:absolute;bottom:62px;left:0;width:330px;max-height:70vh;overflow:auto;background:#fff;color:#16201d;border:1px solid #dfe6e3;border-radius:16px;box-shadow:0 16px 48px rgba(0,0,0,.25);padding:14px;direction:rtl;text-align:right;display:none;font-size:14px;line-height:1.6}
    .panel.open{display:block}
    h4{margin:0 0 2px;font-size:15px}.sub{color:#5b6b66;font-size:12.5px;margin:0 0 10px}
    .score{display:flex;align-items:center;gap:10px;margin:8px 0}
    .pill{padding:3px 12px;border-radius:99px;font-weight:700;font-size:14px}
    .good{background:#d9f3e6;color:#0a6a43}.maybe{background:#fdf0cf;color:#7a5600}.weak{background:#fbdcd6;color:#9a2a18}
    ul{margin:6px 0 10px;padding:0 18px;font-size:13px;color:#33433e}
    .row{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
    button.b{border:1px solid #cfd9d5;background:#fff;color:#16201d;border-radius:10px;padding:7px 12px;cursor:pointer;font-size:13px;font-weight:600}
    button.b.p{background:#0b6b4f;border-color:#0b6b4f;color:#fff}
    button.b:disabled{opacity:.5;cursor:wait}
    .note{font-size:12.5px;color:#5b6b66;margin-top:8px}
    .ok{color:#0a6a43}.err{color:#9a2a18}
    :host(.dk) .panel{background:#18201d;color:#eaf1ee;border-color:#2c3a35}:host(.dk) .sub,:host(.dk) .note{color:#9fb1aa}:host(.dk) ul{color:#c7d6d0}:host(.dk) button.b{background:#202b27;color:#eaf1ee;border-color:#34443e}
  </style>
  <button class="fab" part="fab" aria-label="مساعد التوظيف" title="مساعد التوظيف">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>
    <span class="badge" hidden></span>
  </button>
  <div class="panel" role="dialog" aria-label="مساعد التوظيف"></div>`;
  const fab = root.querySelector(".fab"), panel = root.querySelector(".panel"), badge = root.querySelector(".badge");
  const el = (t, props = {}, ...kids) => { const e = Object.assign(document.createElement(t), props); kids.flat().forEach((k) => e.append(k)); return e; };
  const btn = (label, cls, fn) => { const b = el("button", { className: "b " + cls, textContent: label }); b.addEventListener("click", async () => { b.disabled = true; try { await fn(b); } finally { b.disabled = false; } }); return b; };

  let cur = { url: "", job: null, info: null };
  async function refresh() {
    panel.replaceChildren();
    const isJob = HA.sites.isJobPage();
    if (isJob) {
      const job = HA.sites.detail();
      const r = await msg({ type: "job:score", job });
      cur = { url: location.href, job, info: r };
      if (r.ok) { badge.hidden = false; badge.textContent = r.score.score; }
      draw();
    } else { badge.hidden = true; drawList(); }
  }
  function drawList() {
    panel.replaceChildren(el("h4", { textContent: "مساعد التوظيف" }), el("p", { className: "sub", textContent: "افتح وظيفة لأعطيك تقييمها وأعبّي بياناتك. أو اعرض نتائج بحث وأضيفها لقائمتك." }));
    const note = el("div", { className: "note" });
    panel.append(el("div", { className: "row" },
      btn("أضف نتائج هذه الصفحة", "p", async () => {
        const jobs = await HA.sites.scrapeList({});
        let n = 0; for (const j of jobs) { const r = await msg({ type: "job:save", job: j }); if (r.ok) n++; }
        note.textContent = n ? `أضفنا ${n} وظيفة لقائمتك.` : "ما لقينا وظائف في هذه الصفحة."; note.className = "note " + (n ? "ok" : "err");
      }),
      btn("افتح لوحتي", "", () => msg({ type: "app:open" }))), note);
  }
  function draw() {
    const { job, info } = cur;
    panel.replaceChildren();
    if (!info?.ok) { panel.append(el("p", { className: "sub", textContent: "تعذّر الاتصال بالإضافة. أعد تحميل الصفحة." })); return; }
    const sc = info.score, note = el("div", { className: "note" });
    panel.append(
      el("h4", { textContent: job.title || "وظيفة" }), el("p", { className: "sub", textContent: [job.company, job.location].filter(Boolean).join(" • ") }),
      el("div", { className: "score" }, el("span", { className: "pill " + sc.verdict, textContent: `ملاءمة ${sc.score} من 10` }), el("span", { className: "sub", style: "margin:0", textContent: info.app ? "حالة التقديم: " + ({ applied: "قدّمت", replied: "ردّوا", interview: "مقابلة", offer: "عرض", rejected: "رُفضت" }[info.app] || info.app) : "" })),
      sc.why.length ? el("ul", {}, sc.why.map((w) => el("li", { textContent: w }))) : "");
    if (!info.ready) { panel.append(el("p", { className: "note err", textContent: "أكمل بياناتك وأهدافك أولاً لتتحسن النتيجة." }), el("div", { className: "row" }, btn("افتح الإعداد", "p", () => msg({ type: "app:open", hash: "welcome" })))); return; }
    const row = el("div", { className: "row" });
    row.append(
      btn("عبّي فقط", "", async () => {
        const d = await msg({ type: "fill:data" });
        if (!d.profile) { note.textContent = "ما فيه بيانات محفوظة."; note.className = "note err"; return; }
        const r = await HA.autofill.run(d);
        note.className = "note " + (r.filled.length || r.file ? "ok" : "err");
        note.textContent = r.filled.length || r.file ? `عبّينا: ${r.filled.length} حقل${r.files?.length ? " وأرفقنا: " + r.files.join("، ") : ""}. راجع الحقول المظللة بالأخضر ثم اضغط إرسال بنفسك.${r.file ? "" : " (أرفق السيرة يدوياً إن طُلبت.)"}` : "ما لقينا حقول نقدر نعبيها في هذه الصفحة. افتح نموذج التقديم ثم جرّب.";
      }),
      btn("قدّم عني الآن", "p", async (b) => {
        if (!cur.confirming) { cur.confirming = true; b.textContent = "تأكيد: قدّم الآن"; note.className = "note"; note.textContent = "ستعبّي الإضافة النموذج وترسل طلبك بحسابك الحالي. اضغط مرة ثانية للتأكيد."; return; }
        cur.confirming = false; b.textContent = "قدّم عني الآن";
        const sv = await msg({ type: "job:save", job }); if (!sv.ok) { note.textContent = sv.error || "تعذّر الحفظ"; note.className = "note err"; return; }
        const r = await msg({ type: "apply:here", id: sv.id });
        if (r.ok) { note.className = "note ok"; note.textContent = "بدأ التقديم. تُعاد تحميل الصفحة الآن — لا تغلق التبويب. النتيجة في «طلباتي»."; } else { note.className = "note err"; note.textContent = r.error || "تعذّر البدء"; }
      }),
      btn(info.status === "saved" ? "محفوظة ✓" : "احفظ", "", async () => { const r = await msg({ type: "job:save", job: { ...job, url: job.url }, status: "saved" }); if (r.ok) { info.status = "saved"; draw(); } }));
    if (job.emails?.length) row.append(btn("قدّم بالإيميل", "p", async () => { const r = await msg({ type: "job:save", job }); if (r.ok) msg({ type: "app:open", hash: "compose/" + r.id }); }));
    row.append(btn("سجّلت التقديم", "", async () => { const s = await msg({ type: "job:save", job }); if (s.ok) { const r = await msg({ type: "app:set", id: s.id, status: "applied", via: "site", note: "سُجّل يدوياً" }); if (r.ok) { info.app = "applied"; draw(); } } }));
    panel.append(row, note);
    if (job.emails?.length) panel.append(el("p", { className: "note", textContent: "إيميل في الإعلان: " + job.emails[0] }));
  }

  fab.addEventListener("click", () => { panel.classList.toggle("open"); if (panel.classList.contains("open")) refresh(); });
  document.documentElement.append(host);
  setInterval(() => { if (location.href !== cur.url && panel.classList.contains("open")) { cur.url = location.href; refresh(); } }, 1500);
  if (HA.sites.isJobPage()) setTimeout(refresh, 1800);
})(globalThis);
