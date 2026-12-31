/* Page adapters for Jadarat, LinkedIn, Bayt, GulfTalent, Naukrigulf, Indeed and the announcement sites Awamir Tawzif / ejob3 (content-script side). Selectors are layered:
   known class names first, then structure-based fallbacks, so small site redesigns don't break capture. */
(function (g) {
  const HA = g.HA;
  const text = (el) => (el?.innerText || el?.textContent || "").replace(/\s+/g, " ").trim();
  const q1 = (root, sels) => { for (const s of sels) { const e = root.querySelector(s); if (e && text(e)) return text(e); } return ""; };
  const lines = (el) => (el?.innerText || "").split("\n").map((s) => s.trim()).filter(Boolean);

  const site = () => {
    const h = location.hostname;
    return /linkedin\.com$/.test(h) ? "linkedin" : /(^|\.)bayt\.com$/.test(h) ? "bayt" : /(^|\.)jadarat\.sa$/.test(h) ? "jadarat"
      : /(^|\.)gulftalent\.com$/.test(h) ? "gulftalent" : /(^|\.)naukrigulf\.com$/.test(h) ? "naukrigulf" : /(^|\.)indeed\.com$/.test(h) ? "indeed"
      : /(^|\.)awamirtawzif\.com$/.test(h) ? "awamir" : /(^|\.)ejob3\.com$/.test(h) ? "ejob3" : null;
  };

  function cardOf(a) {
    const c = a.closest('li, article, [data-job-id], [data-occludable-job-id], .base-card, .job-card-container, [class*="job-card"], [class*="JobCard"], [class*="card"]');
    if (c && text(c).length > 25) return c;
    let el = a;
    for (let i = 0; i < 5 && el.parentElement; i++) { el = el.parentElement; if (text(el).length > 40 && el.querySelectorAll("a[href]").length <= 8) return el; }
    return a.parentElement || a;
  }
  const clean = (s) => String(s || "").replace(/\s+with verification\s*$/i, "").replace(/\s+/g, " ").trim();

  /* an empty result page: the site said «no results», the page needs a sign-in / human check, it is still loading, or its layout changed (job links
     are on the page but our reader found no cards). Shown on the search card and in Live Debug (kind «search»). */
  const NO_RESULTS = /no (matching )?(jobs|results|vacancies|positions)( were)? found|no jobs (match|matching)|we couldn'?t find (any )?(jobs|results)|0 (jobs|results)\b|there are no (jobs|results)|لا توجد (نتائج|وظائف|فرص)|لم يتم العثور على (نتائج|وظائف|أي)|لا يوجد (نتائج|وظائف)|لا تتوفر وظائف|عذرا?ً?،? لا توجد/i;
  const bodyTop = () => String(document.body?.innerText || "").slice(0, 6000);
  const JOBLINK = /\/(jobs?|vacanc\w*|career\w*|opportunit\w*|wazaef|وظائف|وظيفة)\/[^?#]*\d{3,}|[?&](jk|jobid|job_id|currentjobid|id)=\w{4,}/i;
  function emptyWhy() {
    if (NO_RESULTS.test(bodyTop())) return "الموقع قال «ما فيه نتائج» لهالبحث (مو خطأ) — جرّب كلمات أعم أو مدينة ثانية";
    if (/login|signin|sign-in|authwall|checkpoint/i.test(location.href)) return "الصفحة تطلب تسجيل دخول";
    if (document.readyState !== "complete" || document.querySelector('[class*=skeleton i], [class*=loading i][aria-busy=true], [aria-busy=true]')) return "الصفحة ما خلصت تحميل في الوقت — بطيئة؟ نعيد المحاولة الجاية";
    const links = [...document.querySelectorAll("a[href]")].filter((a) => JOBLINK.test(a.href)).length;
    if (links >= 3) return `فيه ${links} رابط وظيفة بالصفحة بس ما قدرنا نقرا البطاقات — يمكن الموقع غيّر تصميمه (بلّغنا من التشخيص)`;
    return "الصفحة ما فيها بطاقات وظائف ولا رسالة «ما فيه نتائج» — افتحها وشوف وش يطلع";
  }

  function scrapeAnchors(re, idFn, mk) {
    const seen = new Map();
    for (const a of document.querySelectorAll("a[href]")) {
      const m = re.exec(a.href);
      if (!m) continue;
      const id = idFn(m);
      if (seen.has(id)) continue;
      const card = cardOf(a), ls = lines(card);
      seen.set(id, mk(a, card, ls, m));
    }
    return [...seen.values()].filter((j) => j && j.title && j.title.length > 2);
  }


  /* schema.org JobPosting (Bayt and LinkedIn public pages embed it — far more stable than CSS classes) */
  function jsonLd() {
    for (const sc of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const j = JSON.parse(sc.textContent), arr = Array.isArray(j) ? j : j["@graph"] || [j];
        const p = arr.find((x) => x && [].concat(x["@type"] || []).join().includes("JobPosting"));
        if (!p) continue;
        const html = String(p.description || "").replace(/<\/(p|div|li|h\d)>|<br\s*\/?>/gi, "\n");
        let desc = (new DOMParser().parseFromString(html, "text/html").body.textContent || "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
        const months = Number(p.experienceRequirements?.monthsOfExperience ?? (typeof p.experienceRequirements === "number" ? p.experienceRequirements : NaN));
        if (Number.isFinite(months) && months > 0) desc += `\nMinimum ${Math.round(months / 12)} years of experience.`;
        const addr = [].concat(p.jobLocation || [])[0]?.address || {};
        return { title: clean(p.title), company: clean(p.hiringOrganization?.name), location: clean([addr.addressLocality, addr.addressRegion].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(", ")), description: desc };
      } catch { /* malformed JSON-LD */ }
    }
    return null;
  }
  /* ---- Jadarat «الإعلانات الوظيفية» (GlobalJobadvertisements) — checked on the live page 2026-12-11 (read-only):
     cards are .job-card (no links: the title is href="#", the «التفاصيل» button opens /JobDetails?Param=…), the free-text box is
     input[type=search] «ابحث برقم الإعلان / اسم صاحب العمل / المسمى الوظيفي» inside a form with a submit button, results reload after a few
     seconds, pages under .jobs-pagination («go to next page»). An ad has no address of its own in the list, so it is kept as
     GlobalJobadvertisements#ha-j=<query>|<title>|<company> and opened again from the list (search → its card → «التفاصيل») when needed. */
  const GJ_CITY = /^(الرياض|جدة|مكة|المدينة|الدمام|الخبر|الظهران|الطائف|تبوك|أبها|خميس مشيط|محايل|حائل|بريدة|عنيزة|القصيم|جازان|جيزان|نجران|الجبيل|ينبع|الأحساء|الاحساء|الباحة|عرعر|سكاكا|الجوف|القطيف|حفر الباطن|بيشة|القنفذة|رابغ|الخرج|المجمعة|الدوادمي)/;
  const gjQuery = () => { try { return decodeURIComponent((location.hash.match(/ha-q=([^&]*)/) || [])[1] || "") || HA.sites._gjq || ""; } catch { return HA.sites._gjq || ""; } };
  function gjCard(card) {
    const ls = lines(card); if (!ls.length) return [];
    const title = clean(ls[0]), company = clean(ls[1] || ""), city = ls.find((x) => GJ_CITY.test(x)) || "";
    if (!title || /^التفاصيل$/.test(title)) return [];
    const a = card.querySelector('a[href*="JobDetails"]');
    const key = [gjQuery(), title, company].map((x) => encodeURIComponent(x)).join("|");
    return [{ source: "jadarat", url: a ? a.href : `https://jadarat.sa/GlobalJobadvertisements#ha-j=${key}`, title, company, location: clean(city),
      snippet: ls.filter((x) => !/^(التفاصيل|سجل الدخول للتقديم|تقديم)$/.test(x)).slice(0, 8).join(" · ").slice(0, 400), canApply: ls.some((x) => /^(تقديم|قدّم|التقديم)$/.test(x)) }];
  }
  const gjFirst = () => { const c = document.querySelector(".job-card"); return c ? lines(c).slice(0, 2).join("|") : ""; };
  /* waits by the CLOCK, not by a count of sleeps: in a background tab the browser stretches every short sleep to 1 s or more, so «40 × 500 ms» became minutes */
  const until = async (fn, ms, step = 400) => { const t0 = Date.now(); for (;;) { let v; try { v = fn(); } catch { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await HA.sleep(step); } };
  const bg = () => document.visibilityState === "hidden";
  async function gjSearch(q) {
    HA.sites._gjq = q;
    const inp = await until(() => document.querySelector(".job-card") && [...document.querySelectorAll('input[type="search"]')].find((x) => /ابحث برقم|المسمى الوظيفي في العقد|اسم صاحب العمل/.test(x.placeholder || "") && x.getClientRects().length), bg() ? 75000 : 20000, 500);          // a background tab draws the list too, only slower: 28–47 s (checked 2026-12-19)
    if (!inp) return { ok: false, why: "ما ظهرت خانة البحث في «الإعلانات الوظيفية» بجدارات" };
    const before = gjFirst();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(inp, q);
    inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true }));
    const btn = inp.closest("form")?.querySelector('button[type="submit"]');          // checked on the live page 2026-12-17: Enter alone does not search, the form's button does
    if (btn) btn.click(); else inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
    await until(() => gjFirst() !== before, bg() ? 30000 : 12000);            // the list empties, then reloads
    await until(() => document.querySelector(".job-card"), bg() ? 30000 : 12000);
    await HA.sleep(700);
    return { ok: true, chosen: q };
  }
  async function gjNext() {
    const before = gjFirst();
    const b = [...document.querySelectorAll(".jobs-pagination button, .jobs-pagination a")].find((x) => /next page/i.test(x.getAttribute("aria-label") || "") && !x.disabled && x.getClientRects().length);
    if (!b) return false;
    b.click();
    const ok = await until(() => { const now = gjFirst(); return now && now !== before; }, 12000);
    if (ok) await HA.sleep(500);
    return !!ok;
  }
  /* an ad kept as «#ha-j=»: search its TITLE (one or two cards, no paging — checked on the live page 2026-12-17), else the words it was found with,
     find its card (same title + company) and press «التفاصيل» → the real /JobDetails page. The engine keeps that address for the next time. */
  async function gjOpen() {
    const m = /#ha-j=([^&]*)/.exec(location.href); if (!m || !/GlobalJobadvertisements/i.test(location.pathname)) return { ok: true, skip: true };
    const [q, t, c] = m[1].split("|").map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
    const n = (x) => HA.norm(String(x || ""));
    const find = () => [...document.querySelectorAll(".job-card")].find((card) => { const ls = lines(card); return n(ls[0]) === n(t) && (!c || n(ls[1]) === n(c)); });
    const say = (m) => { try { HA.devlog?.apply("info", "جدارات: " + m, { url: location.href }); } catch { /* */ } };      // where the list step got to (Live Debug)
    const t0 = Date.now();
    say(`نبحث في القائمة عن «${t}» (${document.visibilityState === "hidden" ? "التبويب في الخلفية" : "التبويب ظاهر"})`);
    let card = null;
    const tq = String(t || "").slice(0, 50);                                                    // the search box takes 50 letters
    for (const [word, pages] of [[tq, 2], [q && q !== tq ? q : "", 5]]) {
      if (card || !word) continue;
      const r = await gjSearch(word); if (!r.ok) { say("البحث: " + r.why); return r; }
      say(`بحثنا «${word.slice(0, 40)}» — القائمة فيها ${document.querySelectorAll(".job-card").length} بطاقة (${Math.round((Date.now() - t0) / 1000)} ث)`);
      card = find();
      for (let pg = 1; !card && pg < pages && Date.now() - t0 < 120e3 && (await gjNext()); pg++) card = find();
    }
    if (!card) { say(`ما لقينا البطاقة (${Math.round((Date.now() - t0) / 1000)} ث)`); return { ok: false, why: "ما لقينا الإعلان في قائمة جدارات (يمكن انتهى أو انحذف)" }; }
    const det = [...card.querySelectorAll("button, a")].find((b) => text(b) === "التفاصيل");
    if (!det) return { ok: false, why: "ما لقينا زر «التفاصيل» في بطاقة الإعلان" };
    det.click();
    const ok = await until(() => /JobDetails/i.test(location.pathname) && /الوصف الوظيفي|تفاصيل الوظيفة/.test(document.body.innerText), bg() ? 50000 : 25000, 500);
    if (ok) { await HA.sleep(800); say(`انفتحت صفحة الإعلان (${Math.round((Date.now() - t0) / 1000)} ث)`); return { ok: true }; }
    return { ok: false, why: "ما انفتحت صفحة تفاصيل الإعلان" };
  }
  /* LinkedIn: the same search through its public «jobs-guest» list (plain HTML cards, same origin, read-only GET, 2 pages).
     A page LinkedIn has not drawn yet (tab in the background, new layout) shows no cards — this list does. */
  async function liGuest() {
    try {
      const u = new URL(location.href); if (!/^\/jobs\/search/.test(u.pathname)) return [];
      const out = [];
      for (const start of [0, 25]) {
        const q = new URLSearchParams(); for (const k of ["keywords", "location", "geoId", "f_E", "f_WT", "f_TPR", "f_JT", "sortBy", "distance"]) if (u.searchParams.get(k)) q.set(k, u.searchParams.get(k));
        q.set("start", String(start));
        const r = await fetch(`/jobs-guest/jobs/api/seeMoreJobPostings/search?${q}`, { credentials: "include" }); if (!r.ok) break;
        const d = new DOMParser().parseFromString(await r.text(), "text/html");
        const cards = [...d.querySelectorAll(".base-card, li")].filter((c) => c.querySelector('a[href*="/jobs/view/"]'));
        for (const c of cards) {
          const a = c.querySelector('a[href*="/jobs/view/"]'), m = /\/jobs\/view\/(?:[^/?#]*-)?(\d{6,})/.exec(a.getAttribute("href") || ""); if (!m) continue;
          const t = (sel) => clean(c.querySelector(sel)?.textContent || "");
          const title = t(".base-search-card__title") || clean(a.textContent);
          if (title) out.push({ source: "linkedin", url: `https://www.linkedin.com/jobs/view/${m[1]}/`, title, company: t(".base-search-card__subtitle"), location: t(".job-search-card__location"), snippet: clean(c.textContent).slice(0, 400), ...liCard(c), posted: c.querySelector("time")?.getAttribute("datetime") || "" });
        }
        if (cards.length < 20) break;
        await HA.sleep(700);
      }
      return out;
    } catch { return []; }
  }
  const nonEmpty = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v));

  function liCard(card) {
    const labels = [...card.querySelectorAll('[aria-label], [title], button, a[href], [role=button]')];
    const kinds = new Set(labels.flatMap(el => ['aria-label','title'].map(k=>el.getAttribute(k)).concat(clean(el.textContent)).map(s=>HA.liKind(s,el.getAttribute('href')))).filter(Boolean));
    if (/easy\s+apply|التقديم السهل|تقديم سهل/i.test(text(card))) kinds.add('easy');
    return kinds.size===1 ? {easyApply:kinds.has('easy'),liPath:[...kinds][0]} : {};
  }
  const adapters = {
    linkedin: {
      scrapeList() {
        /* both link shapes: /jobs/view/<id> (classic + guest pages) and ?currentJobId=<id> (the newer search page), then — when LinkedIn's newest
           layout has neither — the job id kept in a card's componentkey (idea seen in another extension's reader; written anew here) */
        const NOISE = /^(promoted( by hirer)?|how promoted jobs are ranked|viewed|easy apply|actively reviewing|be an early applicant|dismiss.*|التقديم السهل|تمت المشاهدة|مُروَّج|مروج|كيف يتم ترتيب الوظائف المروّ?جة)$/i;
        const firstReal = (...xs) => xs.map((x) => clean(x || "")).find((x) => x && !NOISE.test(x)) || "";          // a «How promoted jobs are ranked» help link is never the title
        const got = scrapeAnchors(/linkedin\.com\/jobs\/(?:view\/(?:[^/?#]*-)?(\d{6,})|[^#]*[?&]currentJobId=(\d{6,}))/, (m) => m[1] || m[2], (a, card, ls, m) => /feedback|dismiss|hide|save|report|ملاحظات|إخفاء|حفظ|إبلاغ/i.test(a.getAttribute("aria-label") || "") ? null : ({
          source: "linkedin",
          url: `https://www.linkedin.com/jobs/view/${m[1] || m[2]}/`,
          title: firstReal(q1(card, [".base-search-card__title", ".job-card-list__title", ".job-card-container__link"]), q1(card, ["strong"]), a.getAttribute("aria-label"), text(a), ...ls),
          company: clean(q1(card, [".base-search-card__subtitle", ".job-card-container__primary-description", '[class*="subtitle"]', 'a[href*="/company/"]']) || ls[1]),
          location: clean(q1(card, [".job-search-card__location", ".job-card-container__metadata-item", '[class*="location"]']) || ls[2]),
          snippet: ls.slice(0, 8).join(" · ").slice(0, 400),
          ...liCard(card),
          posted: card.querySelector("time")?.getAttribute("datetime") || "",
        }));
        if (got.length) return got;
        const out = [], seen = new Set();
        for (const el of document.querySelectorAll("[componentkey]")) {
          const k = el.getAttribute("componentkey") || "", id = /job/i.test(k) && (k.match(/(\d{8,})/) || [])[1];
          if (!id || seen.has(id)) continue;
          const ls = lines(el).map((x) => clean(x.replace(/^(selected|محدد)[,،]\s*/i, "").replace(/\s*\(verified job\)$/i, ""))).filter((x) => x && !NOISE.test(x) && !/\bago$|^منذ|applicants?$|متقدم/i.test(x));
          if (!ls[0]) continue;
          seen.add(id);
          out.push({ source: "linkedin", url: `https://www.linkedin.com/jobs/view/${id}/`, title: ls[0], company: ls.find((x) => x !== ls[0]) || "", location: ls[2] || "", snippet: ls.slice(0, 8).join(" · ").slice(0, 400), ...liCard(el), posted: "" });
        }
        return out;
      },
      detail() {
        const d = document.querySelector(".show-more-less-html__markup, .jobs-description__content, .jobs-box__html-content, #job-details, [class*='description__text']");
        return {
          title: clean(q1(document, ["h1", ".top-card-layout__title", ".job-details-jobs-unified-top-card__job-title"])),
          company: clean(q1(document, [".topcard__org-name-link", ".job-details-jobs-unified-top-card__company-name", '[class*="company-name"]', 'a[href*="/company/"]'])),
          location: clean(q1(document, [".topcard__flavor--bullet", ".job-details-jobs-unified-top-card__primary-description-container", '[class*="bullet"]'])),
          description: text(d),
        };
      },
    },
    bayt: {
      scrapeList() {
        return scrapeAnchors(/bayt\.com\/(?:[a-z]{2}\/)?[a-z\-]+\/jobs\/([a-z0-9\-%_]+-(\d{5,}))\/?(?:[?#]|$)/i, (m) => m[2], (a, card, ls, m) => ({
          source: "bayt",
          url: a.href.split("#")[0],
          title: clean(text(a) || q1(card, ["h2", "h3"]) || ls[0]),
          company: clean(q1(card, ["b.jb-company", ".jb-company", '[class*="company"]']) || ls.find((x, i) => i > 0 && x !== text(a) && x.length < 60) || ""),
          location: (() => { const co = clean(q1(card, ["b.jb-company", ".jb-company", '[class*="company"]'])), l = clean(q1(card, [".jb-loc", '[class*="location"]'])); return (l && l !== co ? l : "") || clean(ls.find((x) => /saudi|riyadh|jeddah|dammam|khobar|makkah|madinah|السعودية|الرياض|جدة|الدمام|الخبر/i.test(x)) || ""); })(),          // a card whose «location» box held the company name («Halliburton») has no location
          snippet: ls.slice(0, 8).join(" · ").slice(0, 400),
        }));
      },
      detail() {
        const blocks = [...document.querySelectorAll(".card-content, #job_description")].map((e) => text(e)).sort((a, b) => b.length - a.length);
        return { title: clean(q1(document, ["h1", "h2"])), company: clean(q1(document, ["a[href*='/company/']", "[class*='company-name']"])), location: clean(q1(document, ["[class*='location']", ".t-mute"])), description: blocks[0] || "" };
      },
    },
    jadarat: {
      /* verified on the live site: cards are .card-job-details-jobseeker, title link → /JobDetails?Param=…, company in a.employer-name,
         description in .card-text, and the line after «تاريخ النشر» is the city. */
      scrapeList() {
        const out = [];
        for (const card of document.querySelectorAll(".card-job-details-jobseeker")) {
          const a = card.querySelector('a[href*="JobDetails"]'); if (!a) continue;
          const ls = lines(card), pi = ls.findIndex((x) => /^تاريخ النشر/.test(x));
          const title = clean(text(a)), desc = clean(text(card.querySelector(".card-text")));
          out.push({ source: "jadarat", url: a.href, title, company: clean(text(card.querySelector("a.employer-name, .employer-name"))), location: pi >= 0 ? clean(ls[pi + 1] || "") : "",
            snippet: [title, desc, ...ls.filter((x) => /^(الوظائف المتاحة|تاريخ النشر)/.test(x))].join(" · ").slice(0, 400), canApply: ls.some((x) => /^(تقديم|قدّم)$/.test(x)) });
        }
        if (!out.length) for (const card of document.querySelectorAll(".job-card")) out.push(...gjCard(card));
        return out.filter((j) => j.title);
      },
      detail() {
        const ls = lines(document.body), i = ls.indexOf("تفاصيل الوظيفة"), d = ls.indexOf("الوصف الوظيفي");
        const years = /الخبرة العملية\s*\n?\s*(\d+)\s*سنة/.exec(document.body.innerText);
        let desc = d >= 0 ? ls.slice(d, d + 60).join("\n") : text(document.body);
        if (years) desc += `\nالخبرة العملية ${years[1]} سنة`;
        return { title: i >= 0 ? clean(ls[i + 3] || ls[i + 2]) : "", company: i >= 0 ? clean(ls[i + 4]) : "", location: i >= 0 ? clean(ls[i + 5]) : "", description: desc };
      },
      /* the page has no free-text search: pick the matching «المهنة» (occupation) option, apply, and wait for the list to reload */
      async autoSearch(q) {
        if (/GlobalJobadvertisements/i.test(location.pathname)) return gjSearch(q);
        const cardsKey = () => [...document.querySelectorAll(".card-job-details-jobseeker a[href*='JobDetails']")].slice(0, 3).map((a) => a.href).join("|");
        let inp = null;
        for (let i = 0; i < 40 && !inp; i++) { inp = document.querySelector('input[aria-label="البحث بالمهنة"]'); if (!inp || !document.querySelector(".card-job-details-jobseeker")) { inp = null; await HA.sleep(500); } }
        if (!inp) return { ok: false, why: "ما ظهر فلتر المهنة في جدارات" };
        const box = inp.closest(".choices"), inner = box.querySelector(".choices__inner");
        const fire = (el) => ["mousedown", "mouseup", "click"].forEach((t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })));
        fire(inner); await HA.sleep(500);
        const want = HA.norm(q), wt = HA.tokens(q).filter((x) => x.length > 1);
        const opts = [...box.querySelectorAll(".choices__item--choice")].map((e) => ({ e, t: HA.norm(text(e)) })).filter((o) => o.t);
        const pick = opts.find((o) => o.t === want) || opts.filter((o) => wt.length && wt.every((w) => o.t.includes(w))).sort((x, y) => x.t.length - y.t.length)[0];
        if (!pick) return { ok: false, why: `ما فيه مهنة في جدارات تطابق «${q}»` };
        const before = cardsKey(); pick.e.scrollIntoView?.(); fire(pick.e); await HA.sleep(600);
        const apply = await (async () => { for (let i = 0; i < 10; i++) { const bs = [...document.querySelectorAll("button")].filter((b) => /^تطبيق الاختيارات/.test(text(b))); const b = bs.find((x) => x.offsetWidth || x.offsetHeight) || bs[0]; if (b) return b; await HA.sleep(400); } return null; })();
        if (!apply) return { ok: false, why: "ما لقينا زر تطبيق الاختيارات" };
        apply.click();
        for (let i = 0; i < 20; i++) { await HA.sleep(500); if (cardsKey() && cardsKey() !== before) break; }
        await HA.sleep(600);
        return { ok: true, chosen: text(pick.e) };
      },
      async nextPage(cur) {
        if (/GlobalJobadvertisements/i.test(location.pathname)) return gjNext();
        const before = [...document.querySelectorAll(".card-job-details-jobseeker a[href*='JobDetails']")][0]?.href;
        const el = [...document.querySelectorAll('[class*="agination"] a, [class*="agination"] button, [class*="agination"] li, [class*="agination"] span')].find((e) => text(e) === String(cur + 1) && (e.offsetWidth || e.offsetHeight));
        if (!el) return false;
        el.click();
        for (let i = 0; i < 16; i++) { await HA.sleep(500); const now = [...document.querySelectorAll(".card-job-details-jobseeker a[href*='JobDetails']")][0]?.href; if (now && now !== before) return true; }
        return false;
      },
    },
  };


  /* ---- helpers for the new sites ---- */
  const abs = (a, base) => { try { return new URL(a.getAttribute("href"), base || location.href).href; } catch { return ""; } };
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
  /* the lines after a «label:» heading, up to the next heading (a short line ending with a colon) */
  const section = (ls, labelRe, maxN = 30) => {
    const i = ls.findIndex((x) => labelRe.test(x));
    if (i < 0) return [];
    const first = ls[i].replace(labelRe, "").replace(/^[\s:：\-–]+/, "").trim(), out = first ? [first] : [];
    for (let k = i + 1; k < ls.length && out.length < maxN; k++) { if (/[:：]\s*$/.test(ls[k]) && ls[k].length < 45) break; out.push(ls[k]); }
    return out;
  };
  const SOCIAL = /(facebook|twitter|x\.com|t\.me|telegram|whatsapp|instagram|youtube|snapchat|tiktok|play\.google|apps\.apple|googletagmanager|doubleclick|google\.com\/(maps|tag)|wa\.me|mailto:)/i;
  const officialLink = () => {
    const own = hostOf(location.href);
    const as = [...document.querySelectorAll("a[href^='http']")].filter((a) => hostOf(a.href) && hostOf(a.href) !== own && !SOCIAL.test(a.href));
    const near = (a) => { const p = a.parentElement; return p && p.querySelectorAll("a[href]").length === 1 ? text(p).slice(0, 160) : ""; };          // words of a block that holds other links too say nothing about this one
    const pref = as.find((a) => HA.APPLY_LINK.test(`${text(a)} ${near(a)} ${text(a.previousElementSibling)}`));
    return pref?.href || HA.onlyApplyLink(as.map((a) => a.href));
  };
  const positionsOf = (ls) => {
    const out = [];
    for (const x of section(ls, /^(المسميات الوظيفية|المسمى الوظيفي|مسمى الوظيفة|الوظائف المتاحة|الوظائف المطلوبة)\s*[:：]?/, 40))
      for (const part of String(x).split(/\s*[،,؛;|\/]\s*|\s+و(?=\s*(?:مهندس|محاسب|فني|مشرف|مدير|أخصائي|اخصائي|مساعد|مبرمج|مطور))/)) {
        const t = clean(part.replace(/^[\s•\-–*·\d.)(]+/, ""));
        if (t.length >= 3 && t.length <= 80) out.push(t);
      }
    return [...new Set(out)];
  };
  /* Cloudflare / captcha style human checks (we never solve them — the person does) */
  const challenge = () => {
    const t = `${document.title} ${(document.body?.innerText || "").slice(0, 600)}`;
    return /request blocked|access denied|just a moment|security check|attention required|verify you are human|verifying you are human|checking your browser|are you a robot|لست روبوت|التحقق من أنك|تحقق من أنك إنسان/i.test(t) || !!document.querySelector("#challenge-form, .cf-turnstile, iframe[src*='challenges.cloudflare'], #cf-challenge-running");
  };

  const gtRows = (doc, base) => {
    const out = [];
    for (const tr of doc.querySelectorAll("tr")) {
      const a = tr.querySelector('p.title a[href*="/jobs/"], a[href*="/jobs/"]'); if (!a) continue;
      const url = abs(a, base); if (!/\/jobs\/[a-z0-9-]+-\d{4,}/i.test(url)) continue;
      const cityEl = tr.querySelector('a[href*="/jobs/city/"] [title], a[href*="/jobs/city/"]');
      out.push({ source: "gulftalent", url: url.split("#")[0], title: clean(text(a)), company: clean(text(tr.querySelector('a[href^="/companies/"], a[href*="/companies/"]'))),
        location: clean(cityEl?.getAttribute?.("title") || text(cityEl)), snippet: lines(tr).slice(0, 6).join(" · ").slice(0, 300), easyApply: !!tr.querySelector("img.icon-easy-apply"), posted: "" });
    }
    return out.filter((j) => j.title);
  };
  const ngCards = (doc, base) => [...doc.querySelectorAll(".ng-box.srp-tuple")].map((c) => {
    const a = c.querySelector("a.info-position"); if (!a) return null;
    const lines_ = (c.innerText || c.textContent || "").split("\n").map((x) => x.trim()).filter(Boolean);
    return { source: "naukrigulf", url: abs(a, base).split("#")[0], title: clean(text(c.querySelector(".designation-title")) || text(a)), company: clean(text(c.querySelector(".info-org"))),
      location: clean(text(c.querySelector(".info-loc span:last-child, .info-loc"))), snippet: [text(c.querySelector(".info-exp span:last-child")), text(c.querySelector(".description"))].filter(Boolean).join(" · ").slice(0, 400),
      easyApply: !!c.querySelector(".easy"), posted: text(c.querySelector(".time")) || lines_.at(-1) };
  }).filter((j) => j && j.title);
  const idCards = (doc) => [...doc.querySelectorAll("[data-jk]")].map((c) => {
    const jk = c.getAttribute("data-jk") || c.querySelector("[data-jk]")?.getAttribute("data-jk"); if (!jk) return null;
    const card = c.closest(".job_seen_beacon, li, .cardOutline") || c;
    return { source: "indeed", url: `${location.origin}/viewjob?jk=${jk}`, title: clean(text(card.querySelector("h2.jobTitle span[title], h2.jobTitle, h2 a, h2")) || text(c)),
      company: clean(text(card.querySelector('[data-testid="company-name"], .companyName'))), location: clean(text(card.querySelector('[data-testid="text-location"], .companyLocation'))),
      snippet: lines(card).slice(0, 8).join(" · ").slice(0, 400), easyApply: /easily apply|التقديم السهل|سهولة/i.test(text(card)) };
  }).filter((j) => j && j.title);

  adapters.gulftalent = {
    scrapeList: () => gtRows(document),
    detail() {
      const ls = lines(document.querySelector("main") || document.body), pi = ls.findIndex((x) => /^Posted\b/i.test(x));
      const loc = ls.slice(Math.max(0, pi - 3), pi).reverse().find((x) => /,/.test(x) || /Saudi|UAE|Emirates|Qatar|Kuwait|Bahrain|Oman/i.test(x)) || "";
      return { title: clean(q1(document, ["h1"])), company: clean(text(document.querySelector('a[href*="/companies/"]'))), location: clean(loc), description: text(document.querySelector("main") || document.body).slice(0, 9000) };
    },
  };
  adapters.naukrigulf = {
    scrapeList: () => ngCards(document),
    detail() { return { title: clean(q1(document, ["h1"])), company: "", location: "", description: text(document.querySelector("main") || document.body).slice(0, 9000) }; },
  };
  /* Indeed: selectors written from its public structure; its Cloudflare check blocked our read-only verification, so treat as unverified */
  adapters.indeed = {
    scrapeList() {
      const a = idCards(document);
      return a.length ? a : scrapeAnchors(/[?&]jk=([a-f0-9]{8,})/i, (m) => m[1], (el, card, ls, m) => ({ source: "indeed", url: `${location.origin}/viewjob?jk=${m[1]}`, title: clean(text(el) || ls[0]), company: clean(ls[1] || ""), location: clean(ls[2] || ""), snippet: ls.slice(0, 8).join(" · ").slice(0, 400) }));
    },
    detail() { return { title: clean(q1(document, ['[data-testid="jobsearch-JobInfoHeader-title"]', "h1"])), company: clean(q1(document, ['[data-testid="inlineHeader-companyName"]', '[data-testid="company-name"]'])), location: clean(q1(document, ['[data-testid="inlineHeader-companyLocation"]', '[data-testid="job-location"]'])), description: text(document.querySelector("#jobDescriptionText")) }; },
  };
  /* announcement sites: one ad can list several positions and cities, so we keep the announcement and read its positions/location/official link from the ad page */
  adapters.awamir = {
    scrapeList() {
      const out = [];
      for (const art of document.querySelectorAll("article")) {
        const a = art.querySelector('a[href*="/jobs/"]'); if (!a || !/\/jobs\/[^/?#]+$/.test(a.href) || /\/jobs\/(category|archive)/.test(a.href)) continue;
        const ls = lines(art), title = clean(text(art.querySelector("h1,h2,h3,h4")) || ls[1] || "");
        if (!title || /منتهي التقديم/.test(art.innerText)) continue;
        out.push({ source: "awamir", announcement: true, url: a.href.split("#")[0], title, company: clean(ls[0] && ls[0] !== title ? ls[0] : ""), location: "", snippet: ls.slice(0, 6).join(" · ").slice(0, 400), posted: ls.at(-1) || "" });
      }
      return out;
    },
    detail() {
      const ls = lines(document.querySelector("main") || document.body);
      return { announcement: true, title: clean(q1(document, ["h1"])), titles: positionsOf(ls), location: clean(section(ls, /^مكان العمل\s*[:：]?/, 4).join(" ")), applyUrl: officialLink(), description: text(document.querySelector("main") || document.body).slice(0, 9000) };
    },
  };
  adapters.ejob3 = {
    scrapeList() {
      const seen = new Map();
      for (const a of document.querySelectorAll('a[href*="/jobs/"]')) {
        if (!/\/jobs\/[^/?#]+$/.test(a.href) || /\/jobs\/(archive|category)\/?$/.test(a.href)) continue;
        const card = a.closest(".jc-main") || cardOf(a), ls = lines(card);
        if (seen.has(a.href) || ls.length < 3) continue;
        const ent = (ls.find((x) => / · /.test(x)) || "").split(" · ")[0];
        seen.set(a.href, { source: "ejob3", announcement: true, url: a.href.split("#")[0], title: clean(ls.find((x) => x.length > 14 && !/· /.test(x) && !/^(منذ|وظائف)/.test(x)) || ls[2]), company: clean(ent), location: "", snippet: ls.slice(0, 5).join(" · ").slice(0, 400), posted: ls.find((x) => /^منذ/.test(x)) || "" });
      }
      return [...seen.values()].filter((j) => j.title);
    },
    detail() {
      const ls = lines(document.querySelector("main") || document.body);
      const own = hostOf(location.href), off = [...document.querySelectorAll("a[href^='http']")].find((a) => /التقديم عبر الموقع الرسمي|رابط التقديم/.test(text(a)) && hostOf(a.href) !== own);
      return { announcement: true, title: clean(q1(document, ["h1"])), titles: positionsOf(ls), location: clean(section(ls, /^مكان العمل\s*[:：]?/, 3).join(" ")), applyUrl: off?.href || officialLink(), description: text(document.querySelector("main") || document.body).slice(0, 9000) };
    },
  };

  const genericDetail = () => {
    const main = document.querySelector("main") || document.body;
    return { title: clean(q1(document, ["h1"]) || document.title), company: "", location: "", description: text(main).slice(0, 9000) };
  };

  HA.sites = {
    site,
    isJobPage() {
      const s = site(), u = location.href;
      if (s === "linkedin") return /\/jobs\/view\/(?:[^/?#]*-)?\d{6,}/.test(u) || /currentJobId=\d+/.test(u);
      if (s === "bayt") return /\/jobs\/[^/]+-\d{5,}\/?/.test(u);
      if (s === "jadarat") return /JobDetails|JobId=/i.test(u);
      if (s === "gulftalent") return /\/jobs\/[a-z0-9-]+-\d{4,}/i.test(location.pathname) && !/\/jobs\/(title|city)\//.test(location.pathname);
      if (s === "naukrigulf") return /-jid-\d+/.test(u);
      if (s === "indeed") return /viewjob|[?&]vjk=|[?&]jk=/.test(u);
      if (s === "awamir") return /\/jobs\/[^/?#]+$/.test(location.pathname) && !/\/jobs\/(category|archive)/.test(location.pathname);
      if (s === "ejob3") return /\/jobs\/[^/?#]+$/.test(location.pathname) && !/\/jobs\/(archive|category)\/?$/.test(location.pathname);
      return false;
    },
    /* login + apply-entry-point check for the page that is open (read-only) */
    probe() {
      const s = site(), body = document.body?.innerText || "", vis = (e) => e.offsetWidth || e.offsetHeight;
      const links = [...document.querySelectorAll("a, button, [role=button]")].filter(vis);
      const shown = links.map(text);
      /* look like a person does: many sites first draw the guest header and only then, after they ask the server, the member's one —
         so a «guest» look counts only once the page has settled; any member sign counts at once */
      const settledAt = s === "jadarat" ? 8000 : 4000, settled = document.readyState === "complete" && performance.now() > settledAt;
      if (s === "jadarat") {
        /* look like a person does: Jadarat first draws its guest header and only then, after it asks the server, the member's one —
           so a «guest» look counts only once the page has settled (8 s after it loaded); any member sign counts at once */
        const guestLook = /أنت تتصفح كزائر/.test(body) || shown.some((t) => /^(تسجيل دخول|سجل الدخول للتقديم|تسجيل الدخول)$/.test(t));
        const guest = guestLook && settled;
        /* any page, not only a job page: a member's menu has «تسجيل الخروج» / «ملفي» / «طلباتي» (the check runs on the jobs list too, and right after the Nafath sign-in) */
        const member = !guest && (!!document.querySelector('a[href*="logout" i], a[href*="signout" i]') || shown.some((t) => /^(تسجيل الخروج|خروج|ملفي|الملف الشخصي|طلباتي|حسابي)$/.test(t)));
        // Public headings render before the login buttons. An inconclusive check stays unknown.
        return { site: s, ready: guest || member, loggedIn: member, canApply: shown.some((t) => /^(تقديم|قدّم|التقديم|تقديم الطلب)$/.test(t)) };
      }
      if (s === "linkedin") {
        const loginPage = /\/(login|authwall|checkpoint|uas\/)/.test(location.pathname) || !!document.querySelector("input[name=session_key], form.login__form");
        /* the markup changes often, so also trust what only a member has: a members-only address, or the member's top-bar links */
        const memberPath = HA.signin?.urlSaysIn ? HA.signin.urlSaysIn("linkedin", location.href) : /^\/(feed|mynetwork|messaging|notifications)(\/|$)/.test(location.pathname);
        const memberNav = ["/mynetwork", "/messaging", "/notifications"].every((p) => !!document.querySelector(`a[href*="${p}"]`));
        const nav = !loginPage && (!!document.querySelector("#global-nav, .global-nav, header.global-nav") || memberPath || memberNav);
        const guestHome = !nav && settled && !!document.querySelector('a[href*="/login"], a[href*="signup"]');
        return { site: s, ready: nav || loginPage || guestHome, loggedIn: nav && !loginPage, canApply: shown.some((t) => /easy apply|التقديم السهل/i.test(t)) };
      }
      if (s === "bayt") {
        const member = !!document.querySelector('a[href*="logout"], a[href*="/logout"]') || shown.some((t) => /^(log ?out|sign ?out|تسجيل الخروج)$/i.test(t));
        const guest = !member && settled && links.some((a) => a.tagName === "A" && /^(log ?in|sign ?in|تسجيل الدخول|تسجيل دخول|دخول)$/i.test(text(a)));
        return { site: s, ready: member || guest || (settled && body.length > 1500), loggedIn: member || !guest, canApply: shown.some((t) => /apply|تقديم/i.test(t)) };
      }
      if (s === "gulftalent") {
        const member = shown.some((t) => /^(log ?out|sign ?out|my account|my profile)$/i.test(t)) || !!document.querySelector('a[href*="logout" i]'), guest = !member && settled && shown.some((t) => /^(login|log in|sign in)$/i.test(t));
        return { site: s, ready: member || guest || (settled && body.length > 1500), loggedIn: member || !guest, canApply: shown.some((t) => /apply now|easy apply/i.test(t)) };
      }
      if (s === "naukrigulf") {
        const member = !!document.querySelector('a[href*="logout" i], [class*="nI-gNb-drawer" i]') || shown.some((t) => /^(تسجيل الخروج|logout|log out)$/i.test(t)), guest = !member && settled && shown.some((t) => /^(تسجيل الدخول|تسجيل دخول|login|log in|sign in)$/i.test(t));
        return { site: s, ready: member || guest || (settled && body.length > 1500), loggedIn: member || !guest, canApply: shown.some((t) => /التقديم السهل|apply/i.test(t)) };
      }
      if (s === "indeed") {
        const wall = challenge();
        const onLogin = /secure\.indeed\.com\/(auth|account\/login)/.test(location.href);
        const member = !onLogin && !!document.querySelector('[data-gnav-element-name="AccountMenu"], a[href*="/account" i], [data-testid*="account" i]');
        const guest = onLogin || (!member && settled && shown.some((t) => /^(sign in|log in|تسجيل الدخول)$/i.test(t)));
        return { site: s, ready: !wall && (guest || member || (settled && body.length > 1500)), loggedIn: member, wall, canApply: shown.some((t) => /apply now|easily apply|قدّم|تقديم/i.test(t)) };
      }
      if (s === "awamir" || s === "ejob3") return { site: s, ready: document.readyState === "complete", loggedIn: true, canApply: !!officialLink() };
      return { site: s, ready: true, loggedIn: false, canApply: false };
    },
    challenge, emptyWhy, NO_RESULTS,
    /* before reading or applying: a Jadarat ad kept without its own address is opened from the list first */
    async ready() { if (site() === "jadarat") return gjOpen(); return { ok: true, skip: true }; },
    note: "",
    async scrapeList(opts = {}) {
      const s = site(), ad = adapters[s];
      HA.sites.note = "";
      if (!ad) return [];
      if (s === "jadarat") {
        let miss = "";
        if (opts.query) {
          let r = await ad.autoSearch(opts.query);
          /* the exact words matched nothing (an occupation name / contract title is picky): try each main word on its own, then read the plain list — never an empty answer just because of wording */
          if (!r.ok || !ad.scrapeList().length) {
            miss = r.ok ? "" : r.why;
            for (const w of HA.tokenPairs(opts.query).map((x) => x.orig).filter((x) => x.length > 2).slice(0, 3)) { r = await ad.autoSearch(w); if (r.ok && ad.scrapeList().length) { miss = ""; break; } }
          }
          if (!r.ok) miss = r.why || miss;
        }
        if (miss) HA.sites.note = `${miss} — قرأنا القائمة العامة بدل البحث بالاسم`;
        const all = new Map();
        for (let pg = 1; pg <= 3; pg++) {
          await HA.sleep(500);
          for (const j of ad.scrapeList()) all.set(j.url, j);
          if (pg < 3 && !(await ad.nextPage(pg))) break;
        }
        if (!all.size) HA.sites.note = [HA.sites.note, emptyWhy()].filter(Boolean).join(" — ");
        return [...all.values()];
      }
      if (challenge()) { HA.sites.note = "الموقع طلب اختبار تحقق بشري — افتحه وأكمله بنفسك ثم أعد البحث"; HA.sites.wall = true; return []; }
      HA.sites.wall = false;
      if (s === "gulftalent") {          // server-rendered result pages: read this page + the next two (same signed-in session, read-only GETs)
        const all = new Map(); for (const j of ad.scrapeList()) all.set(j.url, j);
        for (const pg of [2, 3]) {
          try { const u = new URL(location.href); u.searchParams.set("page", pg); const r = await fetch(u, { credentials: "include" }); if (!r.ok) break;
            const d = new DOMParser().parseFromString(await r.text(), "text/html"); const rows = gtRows(d, location.href).filter((j) => !all.has(j.url)); if (!rows.length) break; rows.forEach((j) => all.set(j.url, j)); } catch { break; }
          await HA.sleep(700);
        }
        if (!all.size) HA.sites.note = emptyWhy();
        return [...all.values()];
      }
      for (let w = 0; w < 24 && !ad.scrapeList().length && !challenge() && !NO_RESULTS.test(bodyTop()); w++) await HA.sleep(500);          // the first cards, not a fixed pause (12 s at most; stops at once on «no results»)
      const all = new Map();
      if (s === "linkedin") { HA.feedPush?.("🔎 نقرأ قائمة LinkedIn العامة لنفس البحث…", "gl"); for (const j of await liGuest()) all.set(j.url, j); HA.feedPush?.(`📥 قائمة LinkedIn: ${all.size} وظيفة`, "gl"); }      // the public job list LinkedIn serves for the same search — read even when the page itself has not drawn its cards
      for (let i = 0; i < 6; i++) {
        for (const j of ad.scrapeList()) all.set(j.url, j);
        HA.feedPush?.(`📜 نمرّر الصفحة ونجمع البطاقات — ${all.size} وظيفة لحد الحين (${i + 1} من 6)`, "scroll");
        const box = document.querySelector(".jobs-search-results-list, .scaffold-layout__list, [class*='results-list']");
        (box || document.scrollingElement).scrollBy({ top: 900, behavior: "instant" });
        window.scrollBy({ top: 900, behavior: "instant" });
        await HA.sleep(900);
      }
      if (!all.size && !HA.sites.note) HA.sites.note = emptyWhy();
      return [...all.values()];
    },
    detail() {
      const s = site(), a = adapters[s], ld = jsonLd();
      const d = { ...genericDetail(), ...nonEmpty(a?.detail?.()), ...(ld && ld.description.length > 80 ? nonEmpty(ld) : {}) };
      if (!d.description || d.description.length < 80) d.description = genericDetail().description;
      const mail = [...document.querySelectorAll('a[href^="mailto:"]')].map((x) => x.href.replace(/^mailto:/i, "").split("?")[0]).join(" ");
      d.emails = HA.findEmails(`${d.description} ${mail}`);
      d.url = HA.canonUrl(location.href);
      if (s === "linkedin") { const m = /currentJobId=(\d+)/.exec(location.href); if (m) d.url = `https://www.linkedin.com/jobs/view/${m[1]}/`; }
      d.description = d.description.slice(0, 9000);
      d.source = s;
      return d;
    },
  };
})(globalThis);
