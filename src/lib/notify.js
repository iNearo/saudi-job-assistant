/* Notifications: ONE helper for every notification the extension sends.
   Each one is kept in the in-app list («notices», the 🔔 in the top bar) — so nothing is lost when the browser blocks pop-ups — and is shown
   as a desktop notification when the person allows that type and it is not inside quiet hours. Many of one type within a minute become
   one grouped notification. Texts pass through the Live Debug cleaner, so no password, code, ID number or IBAN is ever in one.
   Settings: settings.notify = { on, types: {…}, quiet: { on, from, to }, group }. Background: sends. Pages: read, mark read, clear. */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  const KEY = "notices", MAX = 200;
  /* the kinds of moment, in the order Settings shows them; `on` = default */
  const TYPES = [
    { id: "wait", ar: "خطوة تنتظرك", sub: "تسجيل دخول، رمز، كابتشا، أو سؤال ما عرفنا جوابه", on: true },
    { id: "pause", ar: "وقفنا قبل الإرسال النهائي", sub: "طلب جاهز ينتظر تضغط «إرسال» بنفسك", on: true },
    { id: "result", ar: "نتيجة كل طلب", sub: "تم التقديم، أو فشل مع السبب", on: true },
    { id: "done", ar: "انتهى التشغيل", sub: "كم قدّمنا، كم ينتظرك، كم فشل", on: true },
    { id: "reply", ar: "ردود الشركات", sub: "مقابلة، اختبار، طلب مستندات، عرض، اعتذار", on: true },
    { id: "review", ar: "رسائل تنتظر مراجعتك", sub: "إيميلات ورسائل LinkedIn قبل الإرسال", on: true },
    { id: "update", ar: "نسخة جديدة من الإضافة", sub: "", on: true },
    { id: "info", ar: "تنبيهات عامة", sub: "مثل: ما لقينا وظائف تطابق هدفك", on: true },
  ];
  const DEF = { on: true, types: Object.fromEntries(TYPES.map((t) => [t.id, t.on])), quiet: { on: false, from: "23:00", to: "07:00" }, group: true };
  const cfgOf = (s) => { const n = s?.notify || {}; return { ...DEF, ...n, types: { ...DEF.types, ...(n.types || {}) }, quiet: { ...DEF.quiet, ...(n.quiet || {}) } }; };
  /* the old notification ids → their kind and the place a click opens (#view of the dashboard) */
  const typeOf = (id) => (/^ha-(login|agent-wait|need)/.test(id) ? "wait" : /^ha-dry-pause/.test(id) ? "pause" : /^ha-(result|applied|failed)/.test(id) ? "result" : /^ha-(auto-done|run-done)/.test(id) ? "done"
    : /^ha-(inbox|reply)/.test(id) ? "reply" : /^ha-review/.test(id) ? "review" : /^ha-update/.test(id) ? "update" : "info");
  const TARGET = { wait: "apps", pause: "apps", result: "apps", done: "jobs", reply: "apps", review: "review", update: "settings", info: "jobs" };
  const mins = (hm) => { const [a, b] = String(hm || "0:0").split(":").map(Number); return (a || 0) * 60 + (b || 0); };
  /* quiet hours may cross midnight (23:00 → 07:00) */
  const inQuiet = (q, d = new Date()) => { if (!q?.on) return false; const n = d.getHours() * 60 + d.getMinutes(), a = mins(q.from), b = mins(q.to); return a === b ? false : a < b ? n >= a && n < b : n >= a || n < b; };
  const clean = (x) => String(HA.devlog?.clean ? HA.devlog.clean(String(x || "")) : x || "").slice(0, 300);
  const lastShown = {};          // type → { at, n, nid } for grouping

  /* send(id, title, message, sticky, opts): opts = { type, target, tabId } — the old 4-argument calls keep working */
  async function send(id, title, message, sticky = false, opts = {}) {
    const type = opts.type || typeOf(id), s = cfgOf(await HA.store.get("settings", {})), now = Date.now();
    const n = { id: HA.uid ? HA.uid() : String(now) + Math.random().toString(36).slice(2, 7), nid: id, t: now, type, title: clean(title), message: clean(message), target: opts.target || TARGET[type] || "", tabId: opts.tabId ?? null, read: false };
    await HA.store.patch(KEY, (l) => [n, ...(Array.isArray(l) ? l : [])].slice(0, MAX), []);
    if (!s.on || s.types[type] === false || inQuiet(s.quiet) || !ext.notifications) return n;
    try {
      let shownId = id, msg = n.message, ttl = n.title;
      const last = lastShown[type];
      if (s.group && last && now - last.at < 60e3 && type !== "wait") {          // a long run: one notification that counts, not dozens
        last.n++; last.at = now; shownId = last.nid;
        ttl = `${TYPES.find((x) => x.id === type)?.ar || "تنبيهات"} (${last.n})`; msg = `${n.title} — ${n.message}`.slice(0, 240);
      } else lastShown[type] = { at: now, n: 1, nid: id };
      const o = { type: "basic", iconUrl: ext.runtime.getURL("icons/icon128.png"), title: ttl, message: msg, priority: type === "wait" || type === "reply" ? 2 : 1 };
      try { await ext.notifications.create(shownId, sticky ? { ...o, requireInteraction: true } : o); } catch { await ext.notifications.create(shownId, o); }
    } catch { /* notifications blocked: the list in the dashboard still has it */ }
    return n;
  }
  /* the newest notice behind a desktop notification id (for its click) */
  const byNid = async (nid) => ((await HA.store.get(KEY, [])) || []).find((x) => x.nid === nid) || null;
  const markRead = (ids) => HA.store.patch(KEY, (l) => (l || []).map((x) => (!ids || ids.includes(x.id) ? { ...x, read: true } : x)), []);
  /* the page a notice is about was opened: its notices are seen (apps, jobs, review…) */
  const markTarget = (view) => HA.store.patch(KEY, (l) => { l = Array.isArray(l) ? l : []; return l.some((x) => !x.read && String(x.target || "").split("/")[0] === view) ? l.map((x) => (!x.read && String(x.target || "").split("/")[0] === view ? { ...x, read: true } : x)) : l; }, []);
  /* a notice nobody opened in 3 days is old news: it stays in the list but stops counting on the bell / the icon */
  const STALE = 3 * 864e5;
  const expire = (now = Date.now()) => HA.store.patch(KEY, (l) => { l = Array.isArray(l) ? l : []; return l.some((x) => !x.read && now - (x.t || 0) > STALE) ? l.map((x) => (!x.read && now - (x.t || 0) > STALE ? { ...x, read: true } : x)) : l; }, []);
  /* the number on a badge: nothing at 0, «99+» above 99 */
  const badge = (n) => (n > 99 ? "99+" : n > 0 ? String(n) : "");
  const clear = () => HA.store.set(KEY, []);
  const unread = async () => ((await HA.store.get(KEY, [])) || []).filter((x) => !x.read);
  /* can this browser show desktop notifications at all? (Chrome tells; others: assume yes) */
  const permission = async () => { try { if (ext.notifications?.getPermissionLevel) return await new Promise((r) => ext.notifications.getPermissionLevel((l) => r(l))); return ext.notifications ? "granted" : "unsupported"; } catch { return "unknown"; } };

  HA.notify = Object.assign(send, { KEY, MAX, TYPES, DEF, STALE, cfgOf, typeOf, inQuiet, byNid, markRead, markTarget, expire, badge, clear, unread, permission, TARGET });
})(globalThis);
