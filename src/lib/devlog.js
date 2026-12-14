/* Dev & Live Logs — structured, timestamped events for the «المطوّر والسجل الحي» view.
   One writer: the background keeps the list (`devLog` in storage.local, the last MAX events) and batches its writes; every other context
   (content scripts, the app) sends its events to the background. Values are cleaned before they are kept: anything that looks like a password,
   a one-time code, an ID / Iqama / passport number, an IBAN or a card number is never stored — only «[محجوب]».
   Also holds two switches, both ON unless the person turned them off: «Stop Before Final Submit» (settings.dev.dryRun — Live Debug / test runs only: the quick URL test
   and test-mode runs stop before the final submit; normal runs never read it and submit by themselves, except LinkedIn where the person presses Submit)
   and «Self-Debug Auto-Heal» (settings.dev.selfHeal — a value the page threw away is retried, re-found, or handed to the AI agent (lib/autofill.js); a missing Apply / Next button, a step that does not move, a pop-up in the way → the engineer in lib/apply.js tries safe fixes one by one, verifies each, and remembers what worked per site). */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  const KEY = "devLog", MAX = 300, HIDDEN = "[محجوب]";
  const SRC = ["AUTO", "APPLY", "FILL", "AGENT", "SAFETY"], KINDS = ["scan", "fill", "agent", "heal", "warn", "error", "info", "pause", "test", "click", "search"];      // click: which button was pressed and why (lib/apply.js findBtn); search: what each search page gave
  /* a label that names a secret → the value next to it is dropped */
  const SENS_LABEL = /pass(?:word|code|phrase)?\b|otp|one[- ]?time|verification|verify code|security code|\bpin\b|\bcvv|\bcvc|card number|credit card|iban|swift|bank account|national id|national number|\bid (?:number|no)|iqama|resident id|passport|ssn|social security|رمز|كلمة (?:ال)?(?:مرور|سر)|الرقم السري|هوية|الهويه|اقامة|إقامة|الإقامة|جواز|آيبان|ايبان|الآيبان|حساب بنكي|بطاقة|رقم السجل/i;
  /* values that are secrets whatever their label says */
  const SENS_VALUE = [
    /\bSA\d{2}[\s-]?(?:[0-9A-Z][\s-]?){18,22}\b/gi,          // Saudi / any IBAN-like
    /\b[A-Z]{2}\d{2}(?:[\s-]?[0-9A-Z]{4}){3,7}\b/g,             // other IBANs
    /\b(?:\d[ -]?){13,19}\b/g,                                   // card numbers
    /\b[12]\d{9}\b/g,                                            // Saudi national ID / Iqama (10 digits, starts with 1 or 2)
    /\b[A-Z]\d{7,8}\b/g,                                         // passport-like
  ];
  const clip = (s, n) => { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n) + "…" : s; };
  const cleanStr = (s, n = 300) => {
    let t = clip(s, n);
    for (const re of SENS_VALUE) t = t.replace(re, HIDDEN);
    if (/\bcode\b|\botp\b|رمز|verification/i.test(t)) t = t.replace(/\b\d{4,8}\b/g, HIDDEN);        // «your code is 482913»
    return t;
  };
  /* clean anything (string / array / {label: value} object); `label` is the field name the value belongs to */
  function clean(v, label = "", depth = 0) {
    if (v == null) return v;
    if (label && SENS_LABEL.test(String(label))) return HIDDEN;
    if (typeof v === "string") return cleanStr(v);
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return cleanStr(String(v)) === String(v) ? v : HIDDEN;
    if (depth > 3) return "…";
    if (Array.isArray(v)) return v.slice(0, 40).map((x) => clean(x, "", depth + 1));
    if (typeof v === "object") { const o = {}; for (const [k, x] of Object.entries(v).slice(0, 40)) o[k] = clean(x, k, depth + 1); return o; }
    return clip(String(v), 120);
  }
  /* a «question → answer» pair: the answer is hidden when the question asks for a secret */
  const pair = (q, a) => ({ q: clip(q, 90), a: SENS_LABEL.test(String(q || "")) ? HIDDEN : cleanStr(a, 120) });

  function shape(e) {
    const src = SRC.includes(e.src) ? e.src : "AUTO", kind = KINDS.includes(e.kind) ? e.kind : "info";
    return { id: HA.uid(), t: e.t || Date.now(), src, kind, msg: cleanStr(e.msg, 400), url: clip(e.url || "", 300), job: clip(e.job || "", 120), sees: clean(e.sees ?? null), did: clean(e.did ?? null) };
  }

  /* ---- background: the single writer (batched) ---- */
  /* Chromium: the service worker has no document; Firefox: the generated background page (an extension URL) */
  const isBg = typeof document === "undefined" || (/^(chrome|moz|safari-web)-extension:$/.test(location.protocol) && /_generated_background_page|\/background\//.test(location.pathname));
  let buf = [], timer = null, chain = Promise.resolve();
  const flush = () => { timer = null; const batch = buf; buf = []; if (!batch.length) return chain; bridge(batch); chain = chain.then(async () => { const l = (await HA.store.get(KEY, [])) || []; await HA.store.set(KEY, l.concat(batch).slice(-MAX)); }).catch(() => {}); return chain; };
  /* the local debug bridge (tools/debug-bridge.mjs, `npm run debug`): the same cleaned events also go to debug/log.jsonl on this computer.
     127.0.0.1 only; no setting and no permission (a plain text POST the bridge answers with CORS). Not running → skipped, and asked again after 20 s. */
  const BRIDGE = "http://127.0.0.1:47321/"; let bridgeDownUntil = 0, bridgeQ = [];
  function bridge(batch) {
    if (typeof fetch !== "function") return;
    bridgeQ = bridgeQ.concat(batch).slice(-300);
    if (Date.now() < bridgeDownUntil) return;
    const send = bridgeQ; bridgeQ = [];
    fetch(BRIDGE, { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify(send), cache: "no-store" })
      .then(async (r) => { if (r.status === 200) reloadIfNewer((await r.json().catch(() => null))?.version); })
      .catch(() => { bridgeDownUntil = Date.now() + 20e3; bridgeQ = send.concat(bridgeQ).slice(-300); });       // keep the last events: they arrive once the bridge starts
  }
  /* while the bridge runs (a developer's machine), the extension reloads itself when the folder the browser loads it from holds a NEWER
     version than the one running (after a git pull, a copy, an update), so nobody has to press ↻. The version compared is that folder's
     own manifest.json (an unpacked extension's files are read from disk), never the bridge's: the browser may load another folder than
     the repo's src/, and reloading toward a version that folder does not have would loop. At most once a minute, only to a HIGHER
     version, once per worker, and never in the middle of a search, an apply run or a test. `v` (the repo's version) only goes in the log line. */
  let reloading = false, lastLook = 0;
  async function reloadIfNewer(v) {
    try {
      if (reloading || Date.now() - lastLook < 60e3 || typeof ext.runtime.reload !== "function" || !HA.update?.compareVersions) return;
      lastLook = Date.now();
      const cur = ext.runtime.getManifest().version, cmp = HA.update.compareVersions;
      const disk = String((await (await fetch(ext.runtime.getURL("manifest.json"), { cache: "no-store" })).json())?.version || "");
      if (!disk || cmp(disk, cur) <= 0) return;
      for (const k of ["applyState", "searchState", "devTest"]) if ((await HA.store.get(k, null))?.running) return;
      reloading = true;
      push({ src: "AUTO", kind: "info", msg: `reloading: the extension folder holds v${disk}, running v${cur}${v && v !== disk ? ` (repo src/ is v${v})` : ""}` });
      await flush();
      setTimeout(() => ext.runtime.reload(), 500);
    } catch { /* a reload check never breaks the logging */ }
  }
  function push(e) {
    try {
      const x = shape(e || {});
      if (isBg) { buf.push(x); if (buf.length >= 40) flush(); else if (!timer) timer = setTimeout(flush, 350); }
      else ext.runtime.sendMessage({ type: "dev:log", e: x }).catch(() => {});
    } catch { /* logging never breaks the work */ }
  }
  const mk = (src) => (kind, msg, extra = {}) => push({ src, kind, msg, ...extra });

  /* ---- Dry-Run (stop before the final submit / send) — ON by default ---- */
  /* Test runs (started from the diagnostics page only): they skip the job filters (field / place / strict, duplicates, daily and hourly limits)
     and log each one they skipped. A test run is ALWAYS a dry run: it stops before every final submit, whatever the Dry-Run switch says. */
  /* a test run is one started from the diagnostics page (applyState.devRun) — the program's own runs are never test runs, whatever an old saved switch says */
  const testOn = async () => { const a = await HA.store.get("applyState", null); return !!(a?.running && a.devRun); };
  const dryOf = (settings) => settings?.dev?.dryRun !== false;
  const dry = async () => dryOf(await HA.store.get("settings", {}));
  const setDry = (on) => HA.store.patch("settings", (s) => { s.dev = { ...(s.dev || {}), dryRun: !!on }; return s; }, {});
  const PAUSE_MSG = "PAUSED BEFORE FINAL SUBMIT — Stop Before Final Submit is on, waiting for manual review";
  const healOf = (settings) => settings?.dev?.selfHeal !== false;
  const healOn = async () => healOf(await HA.store.get("settings", {}));
  const setHeal = (on) => HA.store.patch("settings", (s) => { s.dev = { ...(s.dev || {}), selfHeal: !!on }; return s; }, {});

  /* the background's own crashes go to the log too (content scripts: only what our code reports — a page's own errors are not ours) */
  if (isBg && typeof self !== "undefined" && self.addEventListener) {
    self.addEventListener("error", (e) => push({ src: "AUTO", kind: "error", msg: `runtime error: ${e.message || e.error || "?"}${e.filename ? ` (${String(e.filename).split("/").slice(-2).join("/")}:${e.lineno})` : ""}` }));
    self.addEventListener("unhandledrejection", (e) => push({ src: "AUTO", kind: "error", msg: `unhandled promise rejection: ${String(e.reason?.stack || e.reason?.message || e.reason || "?").slice(0, 300)}` }));
    setTimeout(() => { try { push({ src: "AUTO", kind: "info", msg: `extension started v${ext.runtime.getManifest().version}` }); } catch { /* */ } }, 0);
  }

  HA.devlog = {
    KEY, MAX, SRC, PAUSE_MSG, clean, pair, push, flush, dry, dryOf, setDry, healOf, healOn, setHeal, testOn, reloadIfNewer,
    /* one line per filter a test run skipped: what a normal run would have rejected, and why. Returns true (used inside .filter) */
    test: (msg, job) => { push({ src: "AUTO", kind: "test", msg: `[TEST MODE] ${msg}`, job: job?.title || "", url: job?.url || "" }); return true; },
    auto: mk("AUTO"), apply: mk("APPLY"), fill: mk("FILL"), agent: mk("AGENT"), safety: mk("SAFETY"),
    clear: async () => { buf = []; await chain; await HA.store.set(KEY, []); },
    get: () => HA.store.get(KEY, []),
    handlers: {
      "dev:log": async ({ e }, sender) => { if (e) push({ ...e, url: e.url || sender?.tab?.url || "" }); return {}; },
      "dev:clear": async () => { await HA.devlog.clear(); return {}; },
      "dev:dry": async ({ on }) => { if (on != null) await setDry(on); return { on: await dry() }; },
    },
  };
})(globalThis);
