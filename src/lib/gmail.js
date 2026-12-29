/* Gmail without any setup: the person's own signed-in Gmail in this browser, read through Gmail's built-in feed
   (mail.google.com/mail/feed/atom — new unread inbox mail: sender, subject, the first lines). No Google Cloud, no Client ID, no token kept.
   Verification is separate from opt-in read-only job signals (only aggregate counts and timestamps persisted).
   Verification reads the code (or activation link) a company careers site e-mails during a sign-up
   («رموز التحقق من Gmail», off by default). Nothing is sent, nothing is stored, the code never goes to the log. */
(function (g) {
  const HA = g.HA;
  const FEED = "https://mail.google.com/mail/u/0/feed/atom";
  const unx = (s) => String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
  const tag = (x, t) => unx((x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || "").trim();
  async function feed() {
    const r = await fetch(FEED + "?t=" + Date.now(), { credentials: "include", cache: "no-store" });
    const x = r.ok ? await r.text() : "";
    if (!/<feed[\s>]/.test(x)) return null;                        // signed out → Google answers with a sign-in page (or 401)
    const email = ((tag(x, "title").match(/[\w.+-]+@[\w.-]+/) || [])[0]) || "";
    const entries = [...x.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
      title: tag(e, "title"), summary: tag(e, "summary"), at: Date.parse(tag(e, "modified") || tag(e, "issued")) || 0,
      from: `${tag(e, "name")} <${tag(e, "email")}>`, link: unx((e.match(/<link[^>]*href="([^"]+)"/) || [])[1] || ""),
    }));
    return { email, entries };
  }

  const V_WORD = /code|verification|verify|otp|passcode|one[- ]time|confirm|activat|رمز|كود|التحقق|تحقق|تفعيل|تأكيد|تاكيد/i;
  const V_PRIVATE = /\bbank\b|banking|بنك|مصرف|nafath|نفاذ|absher|أبشر|ابشر|tawakkalna|توكلنا|sadad|سداد|\bmada\b|مدى|stc ?pay|paypal|apple ?id|google account|microsoft account|transaction|payment|purchase|credit card|بطاقة|عملية شراء|الدفع|security alert|sign-?in attempt|new sign-?in|تسجيل دخول جديد/i;
  const vCode = (t) => { const m = t.match(/(?:code|رمز|كود|otp|passcode|pin)[^0-9]{0,60}?(?<!\d)(\d{4,8})(?!\d)/i) || t.match(/(?<!\d)(\d{4,8})(?!\d)[^0-9]{0,40}(?:is your|هو رمز|رمز التحقق)/i); return m ? m[1] : ""; };
  const vLink = (hrefs, keys, host) => hrefs.find((u) => { try { const x = new URL(u); return x.protocol === "https:" && /verif|confirm|activat|validat|register|token=|تفعيل/i.test(x.pathname + x.search) && !/unsubscribe|optout|opt-out|privacy|preferences/i.test(u) && (x.hostname.toLowerCase() === host || keys.some((k) => x.hostname.toLowerCase().includes(k))); } catch { return false; } }) || "";
  /* one e-mail (sender + subject + body text, its links) → { code } / { link } / null */
  /* host: the very site the account was just made on — a link to exactly that address counts even when neither it nor the mail spells the company's name (Workday: cnx.wd1… = Concentrix) */
  function verifyIn(text, hrefs, keys, host = "") {
    const t = String(text || ""), low = t.toLowerCase(), ks = (keys || []).map((k) => String(k).toLowerCase()).filter((k) => k.length >= 3);
    host = String(host || "").toLowerCase(); if (host && V_WORD.test(t) && !V_PRIVATE.test(t)) { const own = vLink(hrefs || [], [], host); if (own) return { link: own }; }
    if (!ks.length || !V_WORD.test(t) || V_PRIVATE.test(t) || !ks.some((k) => low.includes(k))) return null;
    const code = vCode(t); if (code) return { code };
    const link = vLink(hrefs || [], ks); return link ? { link } : null;
  }
  /* the activation link is not in the feed's first lines: open that one message's plain print view (same signed-in session) and take its links */
  async function linksOf(entry) {
    const id = (entry.link.match(/message_id=([\w]+)/) || [])[1]; if (!id) return [];
    const r = await fetch(`https://mail.google.com/mail/u/0/?ui=2&view=pt&search=all&th=${id}`, { credentials: "include", cache: "no-store" }).catch(() => null);
    const html = r?.ok ? await r.text() : "";
    return [...html.matchAll(/href=["']([^"']+)["']/gi)].map((m) => unx(m[1])).filter((u) => /^https:/i.test(u) && !/^https:\/\/(mail|accounts|support)\.google\./i.test(u));
  }

  /* a site that sends every new code into the SAME conversation (Oracle / Wood: «Confirm your identity» ×6): the feed shows one summary for the whole
     conversation, which can be an OLD code — so the conversation itself is opened and its LAST code is the one used */
  async function lastCode(entry) {
    const id = (entry.link.match(/message_id=([\w]+)/) || [])[1]; if (!id) return "";
    const r = await fetch(`https://mail.google.com/mail/u/0/?ui=2&view=pt&search=all&th=${id}`, { credentials: "include", cache: "no-store" }).catch(() => null);
    const text = r?.ok ? unx((await r.text()).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ") : "";
    const all = [...text.matchAll(/(?:code|رمز|كود|otp|passcode|pin)[^0-9]{0,60}?(?<!\d)(\d{4,8})(?!\d)/gi)].map((m) => m[1]);
    return all.at(-1) || "";
  }

  function signals(entries) {
    const result = [];
    for (const e of entries) {
      const subject = e.title || "";
      if (V_PRIVATE.test(subject) || /otp|password|passcode|verification|رمز|كود|تحقق|تفعيل|كلمة المرور/i.test(subject)) continue;
      const kind = /interview|مقابلة|مقابله/i.test(subject) ? "interview" : /application (?:status|update|for)|your application|طلب التوظيف|طلب التقديم|بخصوص طلبك/i.test(subject) ? "reply" : null;
      if (kind) result.push({kind, at:e.at});
    }
    return result;
  }
  HA.gmail = {
    signals,
    digest(settings, hits, since) {
      if (settings.mailWatch !== true) return null;
      return {latest:hits.reduce((n,x)=>Math.max(n,x.at),since), replies:hits.filter(x=>x.kind==='reply').length,
        interviews:hits.filter(x=>x.kind==='interview').length, newCount:hits.filter(x=>x.at>since).length};
    },
    async jobSignals() { const f = await feed(); if (!f) throw new Error("سجّل دخولك في Gmail أول"); return signals(f.entries); },
    verifyIn,
    /* the newest matching e-mail since `since` (ms) → { code } / { link } (+ from: the sender domain) / null */
    async findVerify({ keys, since, host = "" }) {
      const f = await feed(); if (!f) throw new Error("مو مسجّل دخول في Gmail بهذا المتصفح");
      for (const e of f.entries.filter((x) => x.at >= since).sort((a, b) => b.at - a.at)) {
        const text = `${e.from}\n${e.title}\n${e.summary}`;
        const from = (e.from.match(/@([\w.-]+)/) || [])[1] || "";
        const r = verifyIn(text, [], keys);
        if (r?.code) { const last = await lastCode(e).catch(() => ""); return { code: last || r.code, from, at: e.at }; }
        if (r) return { ...r, from, at: e.at };
        if (!V_WORD.test(text) || V_PRIVATE.test(text)) continue;          // only a code / activation mail is ever opened, never a bank / Nafath / payment one
        const hrefs = await linksOf(e); const r2 = hrefs.length ? verifyIn(text, hrefs, keys, host) : null; if (r2) return { ...r2, from, at: e.at };
      }
      return null;
    },
    /* «connected» = signed in to Gmail in this browser — nothing to set up */
    async status() { try { const f = await feed(); return { connected: !!f, email: f?.email || "" }; } catch { return { connected: false, email: "" }; } },
  };
})(globalThis);
