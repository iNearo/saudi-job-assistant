/* Built-in Rust; Native Messaging only for optional backups. Chrome storage is authoritative, including when the host disappears. */
(function (g) {
  const HA = g.HA, ext = HA.ext, HOST = 'com.inearo.tawzeef';
  let core = null;
  const embedded = (async () => {
    try {
      const url = ext.runtime.getURL('lib/tawzeef.wasm');
      if (!/^(chrome|moz)-extension:\/\//.test(url)) return null;
      const res = await fetch(url);
      if (!res.ok) return null;
      const {instance} = await WebAssembly.instantiate(await res.arrayBuffer(), {});
      core = instance.exports;
      return core;
    } catch { return null; }
  })();
  async function call(op, args = {}) {
    await embedded;
    return sync(op, args);
  }
  // Synchronous consumers keep their browser fallback until the module is ready.
  function sync(op, args = {}) {
    if (!['ping','analyze','ats','guard','dedupe','skills','rules','profile','score','tailor','readiness'].includes(op)) return null;
    if (!core) return null;
    try {
      const bytes = new TextEncoder().encode(JSON.stringify({...args, op, v:1}));
      // No awaits while using the shared buffer. Rust may grow memory during processing.
      const ptr = core.reserve_input(bytes.length);
      if (!ptr) return null;
      new Uint8Array(core.memory.buffer, ptr, bytes.length).set(bytes);
      const size = core.process_input();
      if (!size) return null;
      const output = new Uint8Array(core.memory.buffer, core.output_ptr(), size);
      const text = new TextDecoder().decode(output);
      output.fill(0);
      const reply = JSON.parse(text);
      return reply?.ok === true && reply.v === 1 ? reply : null;
    } catch { return null; }
  }
  async function backup(op, args = {}, probe = false) {
    if (!['ping','save','load'].includes(op)) return null;
    let timer;
    try {
      if (!ext.runtime.sendNativeMessage || (!probe && !(await HA.store.get('settings', {})).nativeEnabled)) return null;
      const reply = await Promise.race([ext.runtime.sendNativeMessage(HOST, { ...args, op, v: 1 }), new Promise(resolve => { timer = setTimeout(() => resolve(null), 5000); })]);
      return reply?.ok === true && reply.v === 1 ? reply : null;
    } catch { return null; } finally { clearTimeout(timer); }
  }
  function workers(count, slots, sim) {
    const max = sim ? Math.min(4, count) : count;
    return Math.max(1, Math.min(max, Math.floor(Number(slots)) || max));
  }
  function snapshot(values) {
    const pick = (x, keys) => Object.fromEntries(keys.filter(k => ['string','boolean','number'].includes(typeof x?.[k])).map(k => [k, x[k]]));
    const map = (m, fn) => Object.fromEntries(Object.entries(m || {}).map(([key,v]) => [key,fn(v)]));
    const role = r => pick(r, ['at','jobId']);
    return { apps: map(values.apps, a => pick(a,['title','company','status','appliedAt','at','site'])),
      companySites: map(values.companySites, a => pick(a,['has','name','at'])),
      roles: map(values.appliedRoles, a => ({...role(a), ...(Array.isArray(a?.list) ? {list:a.list.map(role)} : {})})) };
  }
  let queue = Promise.resolve();
  function mirror() {
    queue = queue.catch(() => false).then(async () => {
      if (!(await HA.store.get('settings', {})).nativeEnabled) return false;
      const data = snapshot(await ext.storage.local.get(['apps','companySites','appliedRoles']));
      if (Object.values(data).every(v => !Object.keys(v).length)) return false;
      const ok = !!await backup('save',{data});
      await HA.store.set('nativeBackup', {at:Date.now(),ok}); return ok;
    });
    return queue;
  }
  async function allowFinal(dry) {
    if (dry) return false; // a native response can veto but never override a browser safeguard
    const r = await call('guard',{dry:false,final:true}); return r === null || r.allow === true;
  }
  HA.native = {call,sync,backup,workers,snapshot,mirror,allowFinal};
})(globalThis);