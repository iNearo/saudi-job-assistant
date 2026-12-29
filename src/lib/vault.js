/* Company careers-site accounts the tool created itself (decided by the repo owner, 2026-12-17): a strong password, different for every site,
   made here, typed into the sign-up form, and kept ONLY on this device — encrypted (AES-GCM) with a key the browser keeps non-extractable in
   IndexedDB, so the stored text is useless outside this extension. Works in every browser (Chrome, Edge, Brave, Opera, Firefox).
   Never for job platforms (LinkedIn, Bayt, Jadarat, …), government / Nafath / Absher, banks or payments. Never logged, never sent anywhere. */
(function (g) {
  const HA = g.HA, KEY = "vault", DB = "ha-vault", ST = "k";
  const NEVER = /(^|\.)(linkedin\.com|bayt\.com|jadarat\.sa|gulftalent\.com|naukrigulf\.com|indeed\.com|hrdf\.org\.sa|awamirtawzif\.com|ejob3\.com|google\.com|microsoft\.com|live\.com|apple\.com|facebook\.com|gov\.sa|nafath\.sa|absher\.sa|iam\.gov\.sa|sadad\.com|[a-z]*bank[a-z]*\.[a-z.]+)$/i;
  const allowed = (host) => !!host && !NEVER.test(host) && !/(^|\.)(gov|bank|pay)[.-]/i.test(host);

  const idb = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  let keyP;
  function cryptoKey() {
    return (keyP ||= (async () => {
      const db = await idb();
      const got = await new Promise((res, rej) => { const q = db.transaction(ST).objectStore(ST).get("aes"); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      if (got) return got;
      const k = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await new Promise((res, rej) => { const t = db.transaction(ST, "readwrite"); t.objectStore(ST).put(k, "aes"); t.oncomplete = res; t.onerror = () => rej(t.error); });
      return k;
    })().catch((e) => { keyP = null; throw e; }));
  }
  const b64 = (u8) => btoa(String.fromCharCode(...u8)), unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  /* 18 characters, at least one lower, upper, digit and symbol — from the browser's secure random source */
  function gen(n = 18) {
    const sets = ["abcdefghijkmnpqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", "23456789", "!@#$%*-_=+?"], all = sets.join("");
    const r = (m) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % m; };
    const out = sets.map((s) => s[r(s.length)]);
    while (out.length < n) out.push(all[r(all.length)]);
    for (let i = out.length - 1; i > 0; i--) { const j = r(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return out.join("");
  }

  HA.vault = {
    allowed, gen,
    /* pending: the password was made and typed into a sign-up form, but the site has not taken the account yet (confirm() once the form is gone).
       A pending password is never used to SIGN IN — it is only typed again into the same site's sign-up form. */
    async set(host, { email, password, pending = false }) {
      if (!allowed(String(host).split("|")[0]) || String(host).endsWith("|?")) throw new Error("موقع ما نحفظ له حساب");
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cryptoKey(), new TextEncoder().encode(password)));
      await HA.store.patch(KEY, (m) => { m[host] = { host, email: email || "", iv: b64(iv), ct: b64(ct), at: Date.now(), ...(pending ? { pending: true } : {}) }; return m; }, {});
    },
    async get(host) {
      const e = (await HA.store.get(KEY, {}))[host]; if (!e) return null;
      try { const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(e.iv) }, await cryptoKey(), unb64(e.ct)); return { email: e.email, password: new TextDecoder().decode(pt), at: e.at, pending: !!e.pending }; }
      catch { return null; }      // the key is gone (browser data cleared): the person resets the password on the site
    },
    async has(host, confirmed = false) { const e = (await HA.store.get(KEY, {}))[host]; return !!e && (!confirmed || !e.pending); },
    async confirm(host) { let was = false; await HA.store.patch(KEY, (m) => { if (m[host]?.pending) { delete m[host].pending; was = true; } return m; }, {}); return was; },
    async del(host) { await HA.store.patch(KEY, (m) => { delete m[host]; return m; }, {}); },
  };
})(globalThis);
