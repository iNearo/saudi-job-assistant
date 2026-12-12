/* Announcement sites (أوامر توظيف / كل الوظائف) read WITHOUT opening a page: a plain GET of the list and of each ad (their HTML is complete on arrival),
   parsed as text here in the background. The ad's direct link and the official apply link come out of that — no tab, no waiting for the site's ads/trackers.
   Read-only GET, no cookies sent. If a site answers with a wall (captcha / 403 / empty) the caller falls back to the old page reading. */
(() => {
  const HA = (globalThis.HA = globalThis.HA || {});
  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  const decode = (s) => String(s || "").replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ""; }
    return ENT[e.toLowerCase()] ?? m;
  });
  const clean = (s) => decode(s).replace(/\s+/g, " ").trim();
  const strip = (html) => String(html || "").replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|template|svg|noscript)\b[\s\S]*?<\/\1>/gi, " ");
  const linesOf = (html) => strip(html).replace(/<br\s*\/?>|<\/(p|div|li|ul|ol|h[1-6]|tr|section|article|header|footer|main|table|dt|dd|label)>/gi, "\n").replace(/<[^>]+>/g, "").split("\n").map(clean).filter(Boolean);
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
  const absUrl = (href, base) => { try { return new URL(decode(href), base).href; } catch { return ""; } };
  const SOCIAL = /(facebook|twitter|x\.com|t\.me|telegram|whatsapp|instagram|youtube|snapchat|tiktok|play\.google|apps\.apple|googletagmanager|doubleclick|google\.com\/(maps|tag)|wa\.me|mailto:|pbs\.twimg|\.(jpe?g|png|webp|gif)(\?|$))/i;
  const AD_PATH = /\/jobs\/[^/?#]+$/, NOT_AD = /\/jobs\/(archive|category)\/?$/;

  const section = (ls, labelRe, maxN = 30) => {
    const i = ls.findIndex((x) => labelRe.test(x)); if (i < 0) return [];
    const first = ls[i].replace(labelRe, "").replace(/^[\s:：\-–]+/, "").trim(), out = first ? [first] : [];
    for (let k = i + 1; k < ls.length && out.length < maxN; k++) { if (/[:：]\s*$/.test(ls[k]) && ls[k].length < 45) break; out.push(ls[k]); }
    return out;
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

  async function get(url) {
    const r = await fetch(url, { credentials: "omit", redirect: "follow", headers: { Accept: "text/html,application/xhtml+xml" } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const html = await r.text();
    if (/cf-browser-verification|Just a moment\.\.\.|g-recaptcha|hcaptcha/i.test(html.slice(0, 6000)) && html.length < 20000) throw new Error("captcha");
    return html;
  }

  /* the ads on a list page: [{source, announcement, url, title, company, snippet, posted}] */
  function parseList(platform, html, base) {
    const out = new Map();
    for (const art of String(html).split(/<article\b/i).slice(1)) {
      const body = art.split(/<\/article>/i)[0].replace(/^[^>]*>/, ""), ls = linesOf(body);
      if (/منتهي التقديم/.test(ls.join(" "))) continue;
      let url = "";
      for (const m of body.matchAll(/<a\b[^>]*\shref="([^"]+)"/gi)) { const u = absUrl(m[1], base).split("#")[0]; if (hostOf(u) === hostOf(base) && AD_PATH.test(new URL(u).pathname) && !NOT_AD.test(u) && !/\/jobs\/(category|archive)/.test(u)) { url = u; break; } }
      if (!url || out.has(url)) continue;
      const head = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i.exec(body), sub = /class="[^"]*jc-sub[^"]*"[^>]*>([\s\S]*?)<\/p>/i.exec(body);
      let title = clean((head ? head[1] : "").replace(/<[^>]+>/g, " ")) || (platform === "awamir" ? ls[1] : ls.find((x) => x.length > 14 && !/^(منذ|وظائف)/.test(x))) || "";
      const company = clean((sub ? sub[1] : "").replace(/<[^>]+>/g, " ")) || (platform === "awamir" && ls[0] && ls[0] !== title ? ls[0] : "");
      if (!title) continue;
      out.set(url, { source: platform, announcement: true, url, title, company, location: "", snippet: ls.slice(0, 6).join(" · ").slice(0, 400), posted: ls.find((x) => /^منذ/.test(x)) || ls.at(-1) || "" });
    }
    return [...out.values()];
  }

  /* one ad page: positions, city, the official apply link, e-mails, text */
  function parseDetail(html, pageUrl) {
    const main = /<main\b[\s\S]*?<\/main>/i.exec(html)?.[0] || html, ls = linesOf(main), own = hostOf(pageUrl);
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html), title = clean((h1 ? h1[1] : "").replace(/<[^>]+>/g, " "));
    let applyUrl = "", fallback = "";
    for (const m of String(html).matchAll(/<a\b[^>]*\shref="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const u = decode(m[1]); if (!hostOf(u) || hostOf(u) === own || SOCIAL.test(u)) continue;
      const before = clean(strip(html.slice(Math.max(0, m.index - 260), m.index)).replace(/<[^>]+>/g, " ")).slice(-110), label = clean(m[2].replace(/<[^>]+>/g, " "));
      if (/رابط التقديم|التقديم عبر|للتقديم|قدم|apply/i.test(`${label} ${before}`)) { applyUrl = u; break; }
      if (!fallback) fallback = u;
    }
    applyUrl = applyUrl || fallback;
    let loc = section(ls, /^مكان العمل\s*[:：]?/, 4).join(" ");
    if (!loc) { const i = ls.findIndex((x) => x === "المدينة"); if (i >= 0) loc = ls[i + 1] || ""; }
    loc = clean(loc).replace(/^[\s\-–•]+/, ""); if (/^حسب الإعلان$/.test(loc)) loc = "";
    const mails = [...String(html).matchAll(/href="mailto:([^"?]+)/gi)].map((m) => decode(m[1])).join(" ");
    const description = ls.join("\n").slice(0, 9000);
    return { announcement: true, title, titles: positionsOf(ls), location: loc, applyUrl, description, emails: HA.findEmails ? HA.findEmails(`${description} ${mails}`) : [] };
  }

  HA.listing = {
    parseList, parseDetail, linesOf,
    async list(platform, url) {                                    // the first two pages of the list
      const all = new Map();
      for (let pg = 1; pg <= 2; pg++) {
        let jobs = [];
        try { jobs = parseList(platform, await get(pg === 1 ? url : url + (url.includes("?") ? "&" : "?") + "page=" + pg), url); } catch (e) { if (pg === 1) throw e; }
        const before = all.size; for (const j of jobs) if (!all.has(j.url)) all.set(j.url, j);
        if (all.size === before) break;
      }
      return [...all.values()];
    },
    async detail(url) { const html = await get(url); const d = parseDetail(html, url); d.url = url; return d; },
  };
})();
