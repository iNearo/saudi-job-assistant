/* Outreach to recruiters from the imported list: e-mail (through the person's own Gmail) and LinkedIn messages (in the person's own logged-in tab).
   Two modes per channel — «review» (the person edits/sends each one) or «direct» (we send, with daily caps and random delays between messages).
   Review items use the same popup queue as application e-mails, so only ONE window is open at a time and the next opens after the previous is closed.
   Recruiters' personal data never leaves this device except inside the messages the person sends. */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  const REC = "recruiters", CHANNELS = ["email", "li"];
  const ST = { email: "outreachState:email", li: "outreachState:li" }, ALARM = { email: "ha-outreach-email", li: "ha-outreach-li" };
  const FILES = ["lib/util.js", "lib/guard.js", "content/fx.js", "content/linkedin.js"];
  /* e-mail and LinkedIn are two independent lanes: both can run at the SAME time (each with its own state, alarm, caps and gaps) */
  const busy = { email: false, li: false };
  const recs = () => HA.store.get(REC, {});
  const getSt = (ch) => HA.store.get(ST[ch], null);
  const setSt = (ch, s) => HA.store.set(ST[ch], s);

  /* the ready list that ships with the extension: added once (and again only when a newer list ships); statuses and the person's own additions are never touched */
  async function seed(force) {
    const mark = await HA.store.get("recruitersSeed", null);
    let pack; try { pack = await (await fetch(ext.runtime.getURL("data/recruiters.json"))).json(); } catch { return { added: 0, total: 0 }; }
    if (!force && mark && mark.v >= pack.v) return { added: 0, total: pack.list.length };
    let added = 0;
    await HA.store.patch(REC, (all) => { for (const r of pack.list) if (!all[r.id]) { all[r.id] = { ...r, phone: "", notes: "", city: r.state || "", st: {}, addedAt: Date.now(), src: "ready" }; added++; } return all; }, {});
    await HA.store.set("recruitersSeed", { v: pack.v, at: Date.now() });
    return { added, total: pack.list.length };
  }
  const todayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const rand = (a, b) => (a + Math.random() * Math.max(0, b - a)) * 1000;
  const oSettings = async () => HA.outreach.cfg((await HA.store.get("settings", {})).outreach);
  async function setRec(id, patch) { await HA.store.patch(REC, (all) => { if (all[id]) all[id] = { ...all[id], ...patch, st: { ...(all[id].st || {}), ...(patch.st || {}) } }; return all; }, {}); }
  const sentToday = (all, ch) => Object.values(all).filter((r) => (ch === "email" ? r.st?.email === "sent" && r.st.emailAt >= todayStart() : ["sent", "requested"].includes(r.st?.li) && r.st.liAt >= todayStart())).length;
  const fromName = (p) => `${p.firstNameEn || p.firstName} ${p.lastNameEn || p.lastName}`.trim();
  const mailOk = (to) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to || "");

  async function context() {
    const [profile, goals, settings, file] = [await HA.store.get("profile", null), await HA.store.get("goals", {}), await oSettings(), await HA.store.get("cvFile", null)];
    const gm = await HA.gmail.status().catch(() => ({}));
    if (profile && !profile.email && gm.email) profile.email = gm.email;
    return { profile, goals, settings, file, gm };
  }

  /* ---------- e-mail ---------- */
  async function sendReviewed(rid, { to, subject, body, draftDate }, asDraft) {
    const { profile, file, settings } = await context();
    if (!profile) throw new Error("أكمل بياناتك أولاً.");
    if (settings.email.attachCv && !file) throw new Error("ارفع السيرة أولاً (أو أوقف إرفاقها من إعدادات المراسلة).");
    if (!mailOk(to)) throw new Error("الإيميل غير صحيح.");
    const today = HA.mail.fmtDate(), fix = (t) => (draftDate && draftDate !== today ? String(t).split(draftDate).join(today) : t);
    subject = fix(subject); body = fix(body);
    const bad = HA.mail.unresolved(`${subject}\n${body}`); if (bad.length) throw new Error("في الرسالة متغيّرات ما انحلّت: " + bad.join(" "));
    const msg = { to, subject, text: body, fromName: fromName(profile), attachments: settings.email.attachCv && file ? [{ name: file.name, type: file.type, b64: file.b64 }] : [] };
    const r = asDraft ? await HA.gmail.draft(msg) : await HA.gmail.send(msg);
    await setRec(rid, { st: asDraft ? { email: "draft", emailAt: Date.now() } : { email: "sent", emailAt: Date.now(), threadId: r?.threadId || "" } });
    return r;
  }
  async function queueEmail(ids, override) {
    const { profile, goals, settings } = await context(), all = await recs(); let n = 0;
    for (const id of ids) {
      const r = all[id]; if (!r?.email) continue;
      const m = HA.outreach.build("email", r, profile, goals, settings, override);
      await HA.rv.add({ id: "r:" + id, to: r.email, subject: m.subject, body: m.body, date: m.date, title: `رسالة إلى ${r.name || r.email}${r.title ? " — " + r.title : ""}`, company: r.company || "", by: "template", kind: "recruiter" });
      n++;
    }
    return n;
  }

  /* ---------- the loop of one lane (direct e-mail / LinkedIn one at a time) ---------- */
  const nextId = async (s) => { const all = await recs(); return s.queue.find((id) => !s.done.includes(id) && all[id]); };
  async function schedule(ch, ms) { await ext.alarms.create(ALARM[ch], { when: Date.now() + Math.max(1500, ms) }); }
  async function finishRun(ch, msg) { const s = await getSt(ch); if (s) { s.running = false; s.msg = msg; s.endedAt = Date.now(); await setSt(ch, s); } await ext.alarms.clear(ALARM[ch]); }

  async function step(ch) {
    if (busy[ch]) return; busy[ch] = true;
    try {
      let s = await getSt(ch); if (!s?.running) return;
      if (s.cur) return;                                        // waiting for the popup of the current person
      if (Date.now() < (s.nextAt || 0)) return void (await schedule(ch, s.nextAt - Date.now()));
      const { profile, goals, settings } = await context(), all = await recs();
      const id = await nextId(s);
      if (!id) return void (await finishRun(ch, `انتهينا — ${s.counts.ok} تمّت، ${s.counts.skip} تخطّي/تعذّر`));
      const cap = ch === "email" ? settings.email.dailyCap : settings.li.dailyCap;
      if (sentToday(all, ch) >= cap) return void (await finishRun(ch, `وصلنا الحد اليومي (${cap}) — كمّل بكرة.`));
      const r = all[id];
      if (ch === "email") {
        const m = HA.outreach.build("email", r, profile, goals, settings, s.tpl);
        try { await sendReviewed(id, { to: r.email, subject: m.subject, body: m.body, draftDate: m.date }, false); s.counts.ok++; HA.log("outreach_email", {}); }
        catch (e) { s.counts.skip++; s.lastError = String(e.message || e).slice(0, 120); await setRec(id, { st: { email: "failed", emailAt: Date.now() } }); if (/Gmail|مربوط|صلاحي|401|403/.test(s.lastError)) { s.done.push(id); await setSt(ch, s); return void (await finishRun(ch, "وقفنا: " + s.lastError)); } }
        s.done.push(id); s.nextAt = Date.now() + rand(settings.email.delayMin, settings.email.delayMax); await setSt(ch, s);
        return void (await schedule(ch, s.nextAt - Date.now()));
      }
      /* LinkedIn: open the profile as a popup in the middle of the screen */
      s.cur = { id, at: Date.now() }; await setSt(ch, s);
      await HA.popups.enqueue({ kind: "li", key: "li:" + id, url: r.linkedin, w: 1000, h: 860, data: { id } });
    } catch (e) { HA.log("outreach_error", { why: String(e.message || e).slice(0, 120) }); await finishRun(ch, "خطأ: " + String(e.message || e).slice(0, 100)); }
    finally { busy[ch] = false; }
  }

  async function tabReady(tabId) { for (let i = 0; i < 80; i++) { const t = await ext.tabs.get(tabId).catch(() => null); if (!t) return false; if (t.status === "complete") return true; await HA.sleep(300); } return false; }
  HA.popups.handlers.li = {
    async onShown(cur) {
      const s = await getSt("li"); if (!s?.cur || s.cur.id !== cur.data?.id) return;
      s.cur.tabId = cur.tabId; await setSt("li", s);
      if (!(await tabReady(cur.tabId))) return;
      await HA.sleep(1500);
      const { profile, goals, settings } = await context(), r = (await recs())[cur.data.id], m = HA.outreach.build("li", r, profile, goals, settings, s.tpl);
      try {
        await ext.scripting.executeScript({ target: { tabId: cur.tabId }, files: FILES });
        const fx = { ...((await HA.store.get("settings", {})).fx || {}) };
        await ext.tabs.sendMessage(cur.tabId, { type: "li:run", job: { id: r.id, name: r.name, text: m.text, note: m.text, mode: s.mode, fx } });
      } catch (e) { await patchCur({ result: "failed", detail: "ما قدرت أتحكم بصفحة LinkedIn — تأكد من صلاحية المواقع." }); }
    },
    async onClosed(cur) {
      const s = await getSt("li"); if (!s?.cur || s.cur.id !== cur.data?.id) return;
      const res = s.cur.result || "opened", id = s.cur.id;
      const map = { sent: "sent", requested: "requested", typed: "opened", opened: "opened", unsure: "opened", skipped: "skipped", nomessage: "nomessage", notfound: "notfound", failed: "failed", login: "", checkpoint: "" };
      if (map[res]) await setRec(id, { st: { li: map[res], liAt: Date.now() } });
      const ok = ["sent", "requested"].includes(res);
      s.counts[ok ? "ok" : "skip"]++; s.done.push(id); s.cur = null; s.lastResult = res;
      if (["login", "checkpoint"].includes(res)) { await setSt("li", s); return void (await finishRun("li", res === "login" ? "لازم تسجّل دخولك في LinkedIn أولاً." : "LinkedIn طلب تحقق أمني — أكمله بنفسك ثم أعد التشغيل.")); }
      const { settings } = await context();
      s.nextAt = Date.now() + (s.mode === "auto" ? rand(settings.li.delayMin, settings.li.delayMax) : 800);
      await setSt("li", s); step("li");
    },
  };
  async function patchCur(p) { const s = await getSt("li"); if (!s?.cur) return; Object.assign(s.cur, p); await setSt("li", s); }
  async function onResult({ id, status, detail }, sender) {
    const s = await getSt("li"); if (!s?.cur || s.cur.id !== id || sender?.tab?.id !== s.cur.tabId) return {};
    s.cur.result = status; s.cur.detail = detail || ""; await setSt("li", s);
    /* auto mode closes by itself after a moment; review mode waits for the person's button / closing the window */
    if (s.mode === "auto" && ["sent", "requested", "nomessage", "notfound"].includes(status)) setTimeout(() => HA.popups.closeByKey("li:" + id), 3500);
    return {};
  }
  /* the panel buttons inside the LinkedIn page */
  HA.liPanel = async ({ qid, answer }, sender) => {
    const s = await getSt("li"); const id = String(qid).slice(3);
    if (!s?.cur || s.cur.id !== id || sender?.tab?.id !== s.cur.tabId) return {};
    if (answer === "copy") { await ext.tabs.sendMessage(s.cur.tabId, { type: "li:copy" }).catch(() => {}); return {}; }
    if (answer === "sent" || answer === "requested") s.cur.result = answer;
    else if (answer === "skip") s.cur.result = s.cur.result && s.cur.result !== "typed" ? s.cur.result : "skipped";
    await setSt("li", s);
    if (["sent", "requested", "skip", "close"].includes(answer)) setTimeout(() => HA.popups.closeByKey("li:" + id), 400);
    return {};
  };

  /* ---------- public ---------- */
  /* msg: the ONE message for this batch ({subject, body} or {text}); mode: "review" (the person confirms each) or "direct" (e-mail) / "auto" (LinkedIn).
     perCompany: at most N people from the same company in this batch.  ackGeneric: the person knowingly sends the same text to everyone. */
  async function start({ channel, ids, msg, mode: wantMode, perCompany, ackGeneric }) {
    if (!CHANNELS.includes(channel)) throw new Error("قناة غير معروفة");
    /* LinkedIn messages always wait for the person; a Live Debug test run sends nothing by itself either */
    if (channel === "li") wantMode = "review";
    if (await HA.devlog?.testOn?.() && wantMode !== "review") { wantMode = "review"; HA.devlog.safety("pause", `${HA.devlog.PAUSE_MSG} (${channel === "li" ? "LinkedIn messages" : "recruiter e-mails"} go to review, not sent)`, {}); }
    const [{ profile, goals, settings, file, gm }, all, cur] = [await context(), await recs(), await getSt(channel)];
    if (cur?.running) throw new Error(`فيه مراسلة ${channel === "li" ? "LinkedIn" : "إيميل"} شغّالة — أوقفها أولاً.`);
    if (!profile) throw new Error("أكمل بياناتك أولاً.");
    let list = [...new Set(ids)].filter((id) => all[id] && (channel === "email" ? all[id].email && all[id].st?.email !== "sent" : all[id].linkedin && !["sent", "requested"].includes(all[id].st?.li)));
    if (!list.length) throw new Error(channel === "email" ? "ما فيه مسؤولين بإيميل (أو كلهم انراسلوا)." : "ما فيه مسؤولين برابط LinkedIn (أو كلهم انراسلوا).");
    const before = list.length;
    if (perCompany > 0) list = HA.outreach.limitPerCompany(list, all, perCompany);
    const sameCompany = before - list.length;
    const bad = HA.outreach.guard(channel, list.map((id) => all[id]), profile, goals, settings, msg);
    if (bad && !ackGeneric) throw new Error(bad);
    if (channel === "email") {
      if (!gm.connected) throw new Error("اربط Gmail أولاً (من اللوحة اليمين).");
      if (settings.email.attachCv && !file) throw new Error("ارفع السيرة أولاً.");
      if ((wantMode || settings.email.mode) === "review") { const n = await queueEmail(list, msg); return { queued: n, mode: "review", sameCompany }; }
    }
    const mode = channel === "email" ? "direct" : (wantMode || settings.li.mode) === "auto" ? "auto" : "review";
    await setSt(channel, { running: true, channel, mode, tpl: msg || null, queue: list, done: [], cur: null, nextAt: 0, counts: { ok: 0, skip: 0 }, startedAt: Date.now(), msg: "شغّالة…" });
    step(channel);
    return { queued: list.length, mode, sameCompany };
  }
  async function stop(channel) {
    for (const ch of channel ? [channel] : CHANNELS) {
      const s = await getSt(ch); if (!s) continue;
      const cur = s.cur; s.running = false; s.msg = "أوقفتها أنت."; s.cur = null; await setSt(ch, s); await ext.alarms.clear(ALARM[ch]);
      if (cur) await HA.popups.closeByKey("li:" + cur.id);
    }
    return {};
  }
  ext.alarms.onAlarm.addListener((a) => { for (const ch of CHANNELS) if (a.name === ALARM[ch]) step(ch); });
  HA.outreachBg = Object.assign(HA.outreachBg || {}, {
    start, stop, step, sendReviewed, seed,
    skipReview: (rid) => setRec(rid, { st: { email: "skipped", emailAt: Date.now() } }),
    resume: async () => { for (const ch of CHANNELS) { const s = await getSt(ch); if (s?.running && !s.cur) step(ch); } },
    states: async () => ({ email: await getSt("email"), li: await getSt("li") }),
    handlers: {
      "outreach:start": async (m) => start(m),
      "outreach:stop": async (m) => stop(m?.channel),
      "outreach:state": async () => { const st = await HA.outreachBg.states(); return { states: st, state: [st.email, st.li].filter(Boolean).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))[0] || null }; },
      "recruiters:seed": async (m) => seed(!!m?.force),
      "li:result": async (m, sender) => onResult(m, sender),
    },
  });
})(globalThis);
