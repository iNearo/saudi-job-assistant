/* One popup at a time, in one small frame in the screen's corner (the person can move / resize it; remembered).
   Everything that needs the person's eyes (a drafted e-mail, a sign-in page, a page to finish by hand, the smart agent's page) is queued here;
   the next window opens only after the person closes the current one. The queue is kept in storage so it survives a suspended worker. */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  const Q = "popupQ", CUR = "popupCur", GAP_MS = 700;
  const handlers = {};                   // kind → { onShown(item), onClosed(item, why) }   (registered by main.js / agent.js)
  const waiters = {};                    // key → resolve (in memory): enqueueAndWait()
  let pumping = false;
  const getQ = () => HA.store.get(Q, []), getCur = () => HA.store.get(CUR, null);

  /* «برواز صغير»: every pop-up page opens in one small frame, always in the bottom-right corner of the screen (the same corner and size as the
     work window in background/main.js), so pages never cover the screen and never turn up somewhere else */
  const FW = 560, FH = 720;
  async function place() {
    let b = null; try { b = await ext.windows.getLastFocused({ windowTypes: ["normal"] }); } catch { /* */ }          // the person's browser window (never a pop-up): its bottom-right corner
    const bw = b?.width || 1280, bh = b?.height || 800, bl = b?.left ?? 0, bt = b?.top ?? 0, w = Math.min(FW, bw - 40), h = Math.min(FH, bh - 40);
    return { width: w, height: h, left: Math.max(0, bl + bw - w - 16), top: Math.max(0, bt + bh - h - 16) };
  }
  /* Chrome refuses bounds that are less than half inside the screen (small or multi-monitor screens), so fall back step by step */
  async function open(item) {
    const b = await place(), base = { url: item.url, type: "popup", focused: true };
    const tries = [{ ...b, left: Math.max(0, b.left), top: Math.max(0, b.top) }, { width: b.width, height: b.height }, { width: Math.min(b.width, 640), height: Math.min(b.height, 520) }, {}];
    let err; for (const t of tries) { try { return HA.trackWin(await ext.windows.create({ ...base, ...t })); } catch (e) { err = e; } }
    throw err;
  }
  async function finish(cur, why) {
    await HA.store.remove(CUR);
    try { await handlers[cur.kind]?.onClosed?.(cur, why); } catch { /* */ }
  }
  async function pump() {
    if (pumping) return; pumping = true;
    try {
      for (;;) {
        const cur = await getCur();
        if (cur) { if (await ext.windows.get(cur.windowId).catch(() => null)) return; await finish(cur, "gone"); }
        const q = await getQ(); if (!q.length) return;
        const item = q[0]; await HA.store.set(Q, q.slice(1));
        try {
          const w = await open(item);
          const c = { ...item, windowId: w.id, tabId: w.tabs?.[0]?.id, shownAt: Date.now() };
          await HA.store.set(CUR, c);
          try { await handlers[item.kind]?.onShown?.(c); } catch (e) { HA.log("popup_error", { why: String(e.message || e).slice(0, 100) }); }
          waiters[item.key]?.(c); delete waiters[item.key];
          return;                                          // the next one waits until this window is closed
        } catch (e) { HA.log("popup_error", { why: String(e.message || e).slice(0, 100) }); waiters[item.key]?.(null); delete waiters[item.key]; }
      }
    } finally { pumping = false; }
  }
  ext.windows?.onRemoved?.addListener(async (id) => {
    const cur = await getCur();
    if (cur && cur.windowId === id) { await finish(cur, "closed"); await HA.sleep(GAP_MS); pump(); }
  });

  HA.popups = {
    handlers,
    /* item: { kind, key, url, w?, h?, data? } — the same key replaces a queued item and only refocuses a shown one */
    async enqueue(item) {
      if (!item?.url || !item.key) return null;
      const cur = await getCur();
      if (cur?.key === item.key) { await ext.windows.update(cur.windowId, { focused: true }).catch(() => {}); return cur; }
      const q = (await getQ()).filter((x) => x.key !== item.key);
      await HA.store.set(Q, [...q, item]);
      /* a window already shown blocks this one: if it is a job that is already done (e.g. a sign-in window of a site the person is now signed in to), it closes first */
      if (cur && (await ext.windows.get(cur.windowId).catch(() => null))) {
        let done = false; try { done = !!(await handlers[cur.kind]?.isDone?.(cur)); } catch { /* */ }
        if (done) await ext.windows.remove(cur.windowId).catch(() => {});
        else HA.devlog?.auto("info", `pop-up «${item.key.split(":")[0]}» waits behind the open «${cur.key}» window — it opens when that one is closed`);
      }
      await pump();
      return null;
    },
    /* resolves with {windowId, tabId} when the window is actually shown (null if it could not be) */
    enqueueAndWait(item, ms = 600000) {
      return new Promise((res) => {
        const t = setTimeout(() => { delete waiters[item.key]; res(null); }, ms);
        waiters[item.key] = (v) => { clearTimeout(t); res(v); };
        this.enqueue(item).then((c) => { if (c) { clearTimeout(t); delete waiters[item.key]; res(c); } });
      });
    },
    async closeByKey(key) {
      await HA.store.set(Q, (await getQ()).filter((x) => x.key !== key));
      const cur = await getCur();
      if (cur?.key === key) await ext.windows.remove(cur.windowId).catch(() => {});
    },
    /* closes (or drops from the queue) every popup whose key starts with prefix, e.g. "login:" */
    async closeByPrefix(prefix) {
      await HA.store.set(Q, (await getQ()).filter((x) => !String(x.key).startsWith(prefix)));
      const cur = await getCur();
      if (cur && String(cur.key).startsWith(prefix)) await ext.windows.remove(cur.windowId).catch(() => {});
    },
    async state() { return { current: await getCur(), queued: (await getQ()).length }; },
    pump,
  };
  /* a worker that woke up in the SAME browser session shows whatever was waiting. A NEW session (Chrome opened again, the extension reloaded:
     storage.session is empty) drops the queue of the past one: its run was stopped at start (background/main.js startup), so nothing opens by itself */
  (async () => {
    let fresh = false; try { const s = ext.storage?.session; if (s && !(await s.get("haPopups"))?.haPopups) { fresh = true; await s.set({ haPopups: Date.now() }); } } catch { /* */ }
    if (!fresh) return pump();
    const n = (await getQ()).length; await HA.store.set(Q, []);
    const cur = await getCur(); if (cur) await finish(cur, "gone");          // its window id belonged to the past session (never closed by id here)
    if (n || cur) HA.devlog?.auto("info", `new browser session: ${n + (cur ? 1 : 0)} pop-up(s) of the past session dropped — nothing opens by itself`);
  })();
})(globalThis);
