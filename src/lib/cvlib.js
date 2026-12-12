/* سيراتي: every CV the person uploaded stays as a numbered version (kept on this device only), and every application remembers WHICH version it was sent with.
   The program never edits the CV by itself — «modified» means a newer file the person uploaded after changing it. */
(function (g) {
  const HA = g.HA, MAX = 12;
  const KEY = "cvVersions", BK = (id) => "cvv:" + id;
  const idOf = (b64) => "c" + HA.hash(`${String(b64 || "").length}:${String(b64 || "").slice(0, 3000)}:${String(b64 || "").slice(-3000)}`);
  const list = () => HA.store.get(KEY, []);
  /* the file in use now is always in the list (older installs get their first version from the CV that was already saved) */
  async function ensure() {
    const f = await HA.store.get("cvFile", null); if (!f?.b64) return null;
    const id = idOf(f.b64), L = await list();
    if (L.some((v) => v.id === id)) return id;
    const cv = await HA.store.get("cv", null);
    await save({ name: f.name, type: f.type, size: Math.round(f.b64.length * 0.75), b64: f.b64, text: cv?.text || "", ats: cv?.ats ?? null, at: cv?.at || Date.now() });
    return id;
  }
  async function save({ name, type, size, b64, text, ats, at }) {
    const id = idOf(b64);
    await HA.store.set(BK(id), { b64, text: String(text || "").slice(0, 60000) });
    let drop = [];
    await HA.store.patch(KEY, (L) => {
      const old = L.find((v) => v.id === id), n = old?.n || Math.max(0, ...L.map((v) => v.n || 0)) + 1;
      const rest = L.filter((v) => v.id !== id), nv = { id, n, name, type, size, ats: ats ?? null, at: at || Date.now(), seen: Date.now() };
      const out = [nv, ...rest].sort((a, b) => b.at - a.at);
      drop = out.slice(MAX).map((v) => v.id);
      return out.slice(0, MAX);
    }, []);
    for (const d of drop) await HA.store.remove(BK(d));
    return id;
  }
  async function use(id) {
    const v = (await list()).find((x) => x.id === id), b = await HA.store.get(BK(id), null);
    if (!v || !b?.b64) throw new Error("هذي النسخة غير موجودة.");
    await HA.store.set("cvFile", { name: v.name, type: v.type, b64: b.b64 });
    await HA.store.set("cv", { name: v.name, size: v.size, text: b.text || "", at: Date.now(), ats: v.ats });
    await HA.store.patch(KEY, (L) => L.map((x) => (x.id === id ? { ...x, seen: Date.now() } : x)), []);
    return v;
  }
  async function remove(id) {
    const cur = await ensure(); if (id === cur) throw new Error("هذي هي السيرة الحالية — ارفع غيرها أول.");
    await HA.store.patch(KEY, (L) => L.filter((v) => v.id !== id), []); await HA.store.remove(BK(id));
  }
  HA.cvlib = { idOf, list, ensure, save, use, remove, blob: (id) => HA.store.get(BK(id), null), currentId: ensure };
})(globalThis);
