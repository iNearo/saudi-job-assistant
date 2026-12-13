/* Gmail via OAuth (launchWebAuthFlow — works in Chrome, Edge, Brave, Opera, Firefox).
   Scopes: gmail.send (send applications) + gmail.readonly (read replies to track status). The extra gmail.compose scope (Gmail drafts) is asked
   only if the person chooses «save as a Gmail draft». Tokens live only on this device. */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  const SCOPES = ["https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly"];
  const COMPOSE = "https://www.googleapis.com/auth/gmail.compose";
  const API = "https://gmail.googleapis.com/gmail/v1/users/me";
  const redirectUrl = () => ext.identity.getRedirectURL();

  async function authFlow(clientId, interactive, scopes = SCOPES) {
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUrl(), response_type: "token", scope: scopes.join(" "), include_granted_scopes: "true", prompt: interactive ? "select_account consent" : "none" }).toString();
    const back = await ext.identity.launchWebAuthFlow({ url: u.toString(), interactive });
    if (!back) throw new Error("ما رجع رد من Google.");
    const p = new URLSearchParams(new URL(back).hash.replace(/^#/, ""));
    if (p.get("error")) throw new Error("Google: " + p.get("error"));
    const token = p.get("access_token");
    if (!token) throw new Error("ما وصل رمز الوصول.");
    return { token, exp: Date.now() + (Number(p.get("expires_in")) || 3600) * 1000 - 60000, scope: p.get("scope") || "" };
  }
  /* optional ready-made Google Client ID shipped with the package (the owner who publishes the extension creates ONE Google Cloud OAuth client for the fixed extension ID,
     and the build writes it to data/gmail-client.json) → the client never types a Client ID. A Client ID typed in Settings always wins. */
  let bundled;
  async function bundledClientId() {
    if (bundled !== undefined) return bundled;
    try { const r = await fetch(ext.runtime.getURL("data/gmail-client.json")); const j = r.ok ? await r.json() : null; bundled = /^[\w.-]+\.apps\.googleusercontent\.com$/.test(j?.clientId || "") ? j.clientId : ""; } catch { bundled = ""; }
    return bundled;
  }
  const clientIdOf = async (s) => String(s.gmail?.clientId || "").trim() || (await bundledClientId());
  async function getToken(interactive = false) {
    const s = await HA.store.get("settings", {}), clientId = await clientIdOf(s);
    if (!clientId) throw new Error("أدخل Google Client ID أولاً من الإعدادات.");
    const cur = await HA.store.get("gmailAuth", null);
    if (cur?.token && cur.exp > Date.now()) return cur.token;
    let r;
    try { r = await authFlow(clientId, false); }
    catch (e) { if (!interactive) throw new Error("انتهت جلسة Gmail. اربط الحساب من جديد من الإعدادات."); r = await authFlow(clientId, true); }
    await HA.store.set("gmailAuth", { ...(cur || {}), token: r.token, exp: r.exp });
    return r.token;
  }
  async function api(path, init = {}, retry = true) {
    const token = await getToken(false);
    const res = await fetch(API + path, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}`, "content-type": "application/json" } });
    if (res.status === 401 && retry) { await HA.store.patch("gmailAuth", (a) => { delete a.token; return a; }, {}); return api(path, init, false); }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Gmail ${res.status}: ${body?.error?.message || res.statusText}`);
    return body;
  }

  const REJECT = /(unfortunately|regret to inform|not (?:be )?moving forward|will not be proceeding|other candidates|position has been filled|نأسف|للأسف|غير مناسب|لم يتم اختيار|تم اختيار مرشح|اعتذر)/i;
  const INTERVIEW = /(interview|schedule a (?:call|meeting)|invite you|assessment|online test|مقابلة|نود دعوتك|موعد|اختبار|تقييم)/i;
  const OFFER = /(offer letter|pleased to offer|job offer|عرض وظيفي|يسعدنا ان نعرض|يسعدنا أن نعرض)/i;
  const classify = (txt) => (OFFER.test(txt) ? "offer" : REJECT.test(txt) ? "rejected" : INTERVIEW.test(txt) ? "interview" : "replied");

  /* ---- the code / link a company site e-mails while the person signs up there (Settings → «رموز التحقق من Gmail», off by default).
     Only an e-mail of these minutes that names the employer or the site — never one that looks like a bank, Nafath / Absher, payment or
     account-security message (those are never typed into a job site). Nothing is kept; the code never goes to the log.
     The rules come from the earlier version (git 1072117). Reads with the gmail.readonly scope the person already gave. ---- */
  const V_WORD = /code|verification|verify|otp|passcode|one[- ]time|confirm|activat|رمز|كود|التحقق|تحقق|تفعيل|تأكيد|تاكيد/i;
  const V_PRIVATE = /\bbank\b|banking|بنك|مصرف|nafath|نفاذ|absher|أبشر|ابشر|tawakkalna|توكلنا|sadad|سداد|\bmada\b|مدى|stc ?pay|paypal|apple ?id|google account|microsoft account|transaction|payment|purchase|credit card|بطاقة|عملية شراء|الدفع|security alert|sign-?in attempt|new sign-?in|تسجيل دخول جديد/i;
  const vCode = (t) => { const m = t.match(/(?:code|رمز|كود|otp|passcode|pin)[^0-9]{0,60}?(?<!\d)(\d{4,8})(?!\d)/i) || t.match(/(?<!\d)(\d{4,8})(?!\d)[^0-9]{0,40}(?:is your|هو رمز|رمز التحقق)/i); return m ? m[1] : ""; };
  const vLink = (hrefs, keys) => hrefs.find((u) => { try { const x = new URL(u); return x.protocol === "https:" && /verif|confirm|activat|validat|register|token=|تفعيل/i.test(x.pathname + x.search) && !/unsubscribe|optout|opt-out|privacy|preferences/i.test(u) && keys.some((k) => x.hostname.toLowerCase().includes(k)); } catch { return false; } }) || "";
  /* one e-mail (sender + subject + body text, its links) → { code } / { link } / null */
  function verifyIn(text, hrefs, keys) {
    const t = String(text || ""), low = t.toLowerCase(), ks = (keys || []).map((k) => String(k).toLowerCase()).filter((k) => k.length >= 3);
    if (!ks.length || !V_WORD.test(t) || V_PRIVATE.test(t) || !ks.some((k) => low.includes(k))) return null;
    const code = vCode(t); if (code) return { code };
    const link = vLink(hrefs || [], ks); return link ? { link } : null;
  }
  const b64u = (s) => { try { const b = atob(String(s || "").replace(/-/g, "+").replace(/_/g, "/")); return new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))); } catch { return ""; } };
  function partsOf(p, out = { text: "", html: "" }) {
    if (!p) return out;
    if (p.mimeType === "text/plain" && p.body?.data) out.text += b64u(p.body.data) + "\n";
    if (p.mimeType === "text/html" && p.body?.data) out.html += b64u(p.body.data) + "\n";
    for (const c of p.parts || []) partsOf(c, out);
    return out;
  }
  HA.gmail = {
    verifyIn,
    /* the newest matching e-mail since `since` (ms) → { code } / { link } (+ from: the sender domain) / null */
    async findVerify({ keys, since }) {
      const q = encodeURIComponent("newer_than:1d (code OR verification OR verify OR confirm OR activate OR activation OR otp OR رمز OR تحقق OR تفعيل OR تأكيد)");
      const l = await api(`/messages?q=${q}&maxResults=10`);
      for (const { id } of l.messages || []) {
        const m = await api(`/messages/${id}?format=full`).catch(() => null); if (!m || +m.internalDate < since) continue;
        const H = (n) => (m.payload?.headers || []).find((x) => x.name.toLowerCase() === n)?.value || "", from = H("from"), body = partsOf(m.payload);
        const hrefs = [...body.html.matchAll(/href=["']([^"']+)["']/gi)].map((x) => x[1].replace(/&amp;/g, "&")).concat([...body.text.matchAll(/https:\/\/[^\s<>"')]+/g)].map((x) => x[0]));
        const text = `${from}\n${H("subject")}\n${body.text || body.html.replace(/<style[\s\S]*?<\/style>|<[^>]+>/gi, " ").replace(/&nbsp;/g, " ")}`;
        const r = verifyIn(text, hrefs, keys); if (r) return { ...r, from: (from.match(/@([\w.-]+)/) || [])[1] || "" };
      }
      return null;
    },
    redirectUrl, bundledClientId, clientIdOf,
    SCOPES,
    classify,
    async connect() {
      const s = await HA.store.get("settings", {}), clientId = await clientIdOf(s);
      if (!clientId) throw new Error("أدخل Google Client ID أولاً.");
      const r = await authFlow(clientId, true);
      await HA.store.set("gmailAuth", { token: r.token, exp: r.exp, scope: r.scope });
      const p = await api("/profile");
      await HA.store.set("gmailAuth", { token: r.token, exp: r.exp, scope: r.scope, email: p.emailAddress });
      return p.emailAddress;
    },
    async disconnect() {
      const a = await HA.store.get("gmailAuth", null);
      if (a?.token) await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(a.token), { method: "POST" }).catch(() => {});
      await HA.store.remove("gmailAuth");
    },
    async status() { const a = await HA.store.get("gmailAuth", null); return { connected: !!a?.email, email: a?.email || "" }; },
    async send({ to, subject, text, attachments, fromName }) {
      const a = await HA.store.get("gmailAuth", null);
      if (!a?.email) throw new Error("حساب Gmail غير مربوط.");
      const raw = HA.buildRaw({ from: a.email, fromName, to, subject, text, attachments });
      const r = await api("/messages/send", { method: "POST", body: JSON.stringify({ raw }) });
      return { id: r.id, threadId: r.threadId };
    },
    /* save the message as a draft in the person's Gmail (they review and send it from Gmail). Needs gmail.compose: asked once, here. */
    async draft({ to, subject, text, attachments, fromName }) {
      const a = await HA.store.get("gmailAuth", null);
      if (!a?.email) throw new Error("حساب Gmail غير مربوط.");
      if (!String(a.scope || "").includes("gmail.compose")) {
        const s = await HA.store.get("settings", {}), clientId = await clientIdOf(s);
        if (!clientId) throw new Error("أدخل Google Client ID أولاً من الإعدادات.");
        const r = await authFlow(clientId, true, [COMPOSE]);
        await HA.store.set("gmailAuth", { ...a, token: r.token, exp: r.exp, scope: r.scope });
      }
      const raw = HA.buildRaw({ from: a.email, fromName, to, subject, text, attachments });
      const r = await api("/drafts", { method: "POST", body: JSON.stringify({ message: { raw } }) });
      return { id: r.id };
    },
    /* ---------- the inbox: replies, interviews, offers and recruiter messages that did NOT come through an application we sent by e-mail ----------
       (LinkedIn messages and «interview invitation» mails reach the inbox as notifications, so they are caught here too.) Rules only — no AI, no body text, just From/Subject/snippet. */
    async inbox(known = {}, days = 14) {
      const a = await HA.store.get("gmailAuth", null), me = (a?.email || "").toLowerCase();
      const q = encodeURIComponent(`in:inbox newer_than:${days}d -category:promotions -category:forums -category:social`);
      const l = await api(`/messages?q=${q}&maxResults=40`), ids = (l.messages || []).map((m) => m.id).filter((id) => !known[id]), out = [];
      const JOBY = /(application|applied|apply|candidate|recruit|hiring|interview|offer|position|vacanc|job|career|talent|assessment|وظيف|توظيف|تقديم|مقابلة|مرشح|عرض|سيرة|فرصة|اختبار)/i;
      for (let i = 0; i < ids.length; i += 8) {
        const part = await Promise.all(ids.slice(i, i + 8).map((id) => api(`/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`).catch(() => null)));
        for (const m of part) {
          if (!m) continue;
          const hdr = (n) => (m.payload?.headers || []).find((h) => h.name.toLowerCase() === n)?.value || "";
          const from = hdr("from"), subject = hdr("subject"), snippet = m.snippet || "";
          if (me && from.toLowerCase().includes(me)) continue;
          const li = /@(?:e\.)?linkedin\.com/i.test(from), liMsg = li && /messages-noreply|inmail|sent you a message|messaged you|new message|أرسل لك رسالة|رسالة جديدة/i.test(`${from} ${subject} ${snippet}`);
          if (!liMsg && !JOBY.test(`${subject} ${snippet}`)) continue;
          if (li && !liMsg && !/(interview|offer|viewed your application|application was|مقابلة|عرض)/i.test(`${subject} ${snippet}`)) continue;     // LinkedIn digests / «jobs you may like» are not replies
          const kind = liMsg ? "message" : classify(`${subject} ${snippet}`);
          if (kind === "replied" && !/(your application|your resume|your cv|thank you for (?:applying|your interest)|طلبك|سيرتك|شكراً لتقديمك|شكرا لتقديمك)/i.test(`${subject} ${snippet}`) && !li) continue;
          out.push({ id: m.id, threadId: m.threadId, from: from.replace(/<.*>/, "").replace(/"/g, "").trim().slice(0, 60), subject: subject.slice(0, 120), snippet: snippet.slice(0, 160), kind, at: Number(m.internalDate) || Date.now(), via: liMsg ? "linkedin" : "mail" });
        }
      }
      return { items: out, scanned: ids.length };
    },
    /* a star in Gmail itself needs the «modify» permission (asked once, from a click) — without it the star lives in the app only */
    hasModify: async () => String((await HA.store.get("gmailAuth", null))?.scope || "").includes("gmail.modify"),
    async grantModify() {
      const a = await HA.store.get("gmailAuth", null); if (!a?.email) throw new Error("حساب Gmail غير مربوط.");
      const s = await HA.store.get("settings", {}), clientId = await clientIdOf(s); if (!clientId) throw new Error("أدخل Google Client ID أولاً.");
      const r = await authFlow(clientId, true, ["https://www.googleapis.com/auth/gmail.modify"]);
      await HA.store.set("gmailAuth", { ...a, token: r.token, exp: r.exp, scope: `${a.scope || ""} ${r.scope || ""}`.trim() });
    },
    async star(ids) {
      if (!(await HA.gmail.hasModify())) return 0;
      let n = 0; for (const id of ids) { try { await api(`/messages/${id}/modify`, { method: "POST", body: JSON.stringify({ addLabelIds: ["STARRED"] }) }); n++; } catch { /* */ } }
      return n;
    },
    /* look at the threads of applications sent by e-mail; return [{jobId,status,snippet,subject}] for threads with a reply */
    async sync(apps) {
      const a = await HA.store.get("gmailAuth", null), me = (a?.email || "").toLowerCase(), out = [];
      for (const [jobId, app] of Object.entries(apps)) {
        if (!app.threadId || ["rejected", "offer"].includes(app.status)) continue;
        const t = await api(`/threads/${app.threadId}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`);
        const replies = (t.messages || []).filter((m) => {
          const from = (m.payload?.headers || []).find((h) => /^from$/i.test(h.name))?.value || "";
          return !from.toLowerCase().includes(me);
        });
        if (!replies.length) continue;
        const last = replies[replies.length - 1];
        const hdr = (n) => (last.payload?.headers || []).find((h) => h.name.toLowerCase() === n)?.value || "";
        const bounce = /mailer-daemon|postmaster/i.test(hdr("from"));
        const snippet = last.snippet || "", subject = hdr("subject");
        out.push({ jobId, status: bounce ? "failed" : classify(`${subject} ${snippet}`), snippet, subject, count: replies.length, lastId: last.id });
      }
      return out;
    },
  };
})(globalThis);
