/* A wave on the toolbar icon: rings spread out from the icon for a few seconds, every half minute, while something needs the person
   (setup not finished, e-mails waiting for review, a page waiting for them). The badge text stays as it is. */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  let timer = null, base = null, busy = false;
  const ALARM = "ha-pulse";

  async function loadBase() {
    if (base) return base;
    try { const r = await fetch(ext.runtime.getURL("icons/icon128.png")); base = await createImageBitmap(await r.blob()); } catch { /* no canvas support */ }
    return base;
  }
  /* t: 0..1 through one wave */
  function frame(size, t) {
    const c = new OffscreenCanvas(size, size), x = c.getContext("2d");
    const s = size * (0.74 + 0.05 * Math.sin(t * Math.PI * 2));
    x.drawImage(base, (size - s) / 2, (size - s) / 2, s, s);
    for (const off of [0, 0.5]) {
      const k = (t + off) % 1;
      x.beginPath(); x.arc(size / 2, size / 2, size * 0.3 + size * 0.2 * k, 0, Math.PI * 2);
      x.lineWidth = Math.max(1, size * 0.08 * (1 - k)); x.strokeStyle = `rgba(245,158,11,${(0.95 * (1 - k)).toFixed(2)})`; x.stroke();
    }
    return x.getImageData(0, 0, size, size);
  }
  const restore = () => ext.action.setIcon({ path: { 16: "icons/icon16.png", 32: "icons/icon32.png", 48: "icons/icon48.png" } }).catch?.(() => {});

  async function burst(ms = 4500) {
    if (busy || typeof OffscreenCanvas === "undefined" || !ext.action?.setIcon) return false;
    const fx = (await HA.store.get("settings", {})).fx || {};
    if (fx.icon === false || !(await loadBase())) return false;
    busy = true;
    const t0 = Date.now();
    await new Promise((done) => {
      timer = setInterval(() => {
        const e = Date.now() - t0;
        if (e >= ms) { clearInterval(timer); timer = null; return done(); }
        try { ext.action.setIcon({ imageData: { 16: frame(16, (e % 1500) / 1500), 32: frame(32, (e % 1500) / 1500) } }); } catch { clearInterval(timer); done(); }
      }, 110);
    });
    await restore(); busy = false;
    return true;
  }
  /* alerting = true → wave now and every 30 s; false → stop */
  async function sync(alerting) {
    if (alerting) {
      if (!(await ext.alarms.get(ALARM))) await ext.alarms.create(ALARM, { periodInMinutes: 0.5 });
      burst();
    } else { await ext.alarms.clear(ALARM); if (timer) { clearInterval(timer); timer = null; } if (busy) { busy = false; restore(); } }
  }
  ext.alarms.onAlarm.addListener(async (a) => { if (a.name === ALARM) { if (HA.pulse.alerting) burst(); else ext.alarms.clear(ALARM); } });
  HA.pulse = { alerting: false, burst, set(on) { HA.pulse.alerting = !!on; return sync(!!on); } };
})(globalThis);
