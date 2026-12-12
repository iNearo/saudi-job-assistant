/* On-page effects for the smart agent (and the page filler): a flowing "wave" frame around the page while it works, an orange box on the element it is acting on,
   a ripple where it clicks, and a small control panel (status, Stop, questions with buttons). Everything lives in a closed shadow root, never touches the page's own DOM/CSS,
   and only the panel takes mouse input — the frame and the boxes let every click through. */
(function (g) {
  if (g.__haFx) return;
  const HA = (g.HA = g.HA || {}), ext = g.browser ?? g.chrome;
  const cfg = { frame: true, highlight: true, ripple: true };
  let host, root, frameEl, hlEl, hlTimer, hlRaf, panelEl, dock = null;

  const CSS = `
  :host{all:initial}
  *{box-sizing:border-box}
  .frame{position:fixed;inset:0;padding:5px;pointer-events:none;opacity:0;transition:opacity .35s;
    background:linear-gradient(90deg,#f59e0b,#f43f5e,#8b5cf6,#06b6d4,#10b981,#f59e0b);background-size:300% 100%;animation:flow 5s linear infinite;
    -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0)}
  .frame.on{opacity:.95}
  .glow{position:fixed;inset:0;pointer-events:none;opacity:0;transition:opacity .35s;box-shadow:inset 0 0 70px 8px rgba(245,158,11,.32);animation:breathe 3s ease-in-out infinite}
  .glow.on{opacity:1}
  @keyframes flow{to{background-position:300% 0}}
  @keyframes breathe{0%,100%{box-shadow:inset 0 0 50px 4px rgba(245,158,11,.22)}50%{box-shadow:inset 0 0 90px 14px rgba(244,63,94,.30)}}
  .hl{position:fixed;pointer-events:none;border:2px solid #f59e0b;border-radius:6px;background:rgba(245,158,11,.13);box-shadow:0 0 0 4px rgba(245,158,11,.22);transition:left .18s,top .18s,width .18s,height .18s,opacity .2s;opacity:0}
  .hl.on{opacity:1}
  .hl b{position:absolute;inset-block-end:100%;inset-inline-start:-2px;margin-bottom:4px;max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font:600 11px/1.5 system-ui,'Segoe UI',Tahoma,sans-serif;background:#f59e0b;color:#1f1300;padding:1px 8px;border-radius:6px}
  .rp{position:fixed;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;border:2px solid #f59e0b;pointer-events:none;animation:rp .75s ease-out forwards}
  .rp.b{animation-delay:.14s;border-color:#f43f5e}
  @keyframes rp{from{transform:scale(.4);opacity:.95}to{transform:scale(5.5);opacity:0}}
  .panel{position:fixed;inset-inline:0;inset-block-end:18px;margin-inline:auto;width:min(540px,calc(100vw - 20px));pointer-events:auto;direction:rtl;text-align:right;
    font:14px/1.65 'IBM Plex Sans Arabic','Segoe UI',Tahoma,system-ui,sans-serif;color:#ecf2ef;background:#121816;border:1px solid #2c3834;border-radius:14px;padding:14px 16px;box-shadow:0 16px 40px -10px rgba(0,0,0,.7);animation:pop .26s cubic-bezier(.2,.8,.2,1) both}
  @keyframes pop{from{opacity:0;transform:translateY(8px) scale(.97)}to{opacity:1;transform:none}}
  .panel.up{inset-block-end:auto;inset-block-start:18px}
  @media (min-width:900px){.panel{margin:0;left:auto;right:18px}}          /* wide screens: right side, so it never sits on the run log in the left corner */
  .hd{display:flex;align-items:center;gap:10px}
  .dot{width:10px;height:10px;border-radius:50%;background:#f59e0b;box-shadow:0 0 0 0 rgba(245,158,11,.7);animation:ping 1.4s infinite;flex:none}
  .dot.idle{animation:none;background:#64748b}.dot.ok{animation:none;background:#10b981}.dot.bad{animation:none;background:#f43f5e}
  @keyframes ping{70%{box-shadow:0 0 0 10px rgba(245,158,11,0)}100%{box-shadow:0 0 0 0 rgba(245,158,11,0)}}
  .ttl{font-weight:700;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .sub{color:#8a9993;font-size:12px}
  .msg{margin:8px 0 0;white-space:pre-wrap}
  .btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
  button,input{font:inherit}
  button{cursor:pointer;border-radius:10px;border:1px solid #2c3834;background:#18201d;color:#ecf2ef;padding:7px 14px;font-weight:600;transition:background .15s,transform .15s}button:active{transform:scale(.98)}
  button:hover{background:#1f2926}button:focus-visible,input:focus-visible{outline:2px solid #2bb98a;outline-offset:2px}
  button.p{background:#2bb98a;border-color:transparent;color:#04281d;font-weight:700}button.p:hover{background:#3fcb9b}
  button.stop{border-color:#5c2a22;background:#2b1512;color:#ff9d8c;padding:3px 10px;font-size:12px}
  input{width:100%;margin-top:10px;padding:8px 12px;border-radius:10px;border:1px solid #2c3834;background:#0f1513;color:#ecf2ef}input:focus{border-color:#2bb98a}
  @media (prefers-reduced-motion:reduce){.frame,.glow,.dot,.rp,.panel{animation:none}.frame{background-size:100% 100%}}
  :host(.lt) .panel{color:#0f1714;background:#fff;border-color:#d5dcd9;box-shadow:0 12px 32px -8px rgba(15,23,20,.22)}
  :host(.lt) .sub{color:#66736e}
  :host(.lt) button{border-color:#d5dcd9;background:#fff;color:#0f1714}:host(.lt) button:hover{background:#f1f4f3}
  :host(.lt) button.p{background:#0b6b4f;border-color:transparent;color:#fff}:host(.lt) button.p:hover{background:#095c44}:host(.lt) input{background:#fff;border-color:#d5dcd9;color:#0f1714}
  :host(.lt) button.stop{border-color:#f3b4a8;background:#fbdcd6;color:#9a2a18}
  :host(.lt) input{border-color:#cdd8d3;background:#fff;color:#14201c}
  `;
  function ensure() {
    if (host?.isConnected) return;
    host = document.createElement("div"); host.id = "ha-fx-host";
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none";
    root = host.attachShadow({ mode: "closed" });
    const st = document.createElement("style"); st.textContent = CSS; root.append(st);
    frameEl = document.createElement("div"); frameEl.className = "frame";
    const glow = document.createElement("div"); glow.className = "glow"; frameEl.glow = glow;
    hlEl = document.createElement("div"); hlEl.className = "hl";
    root.append(glow, frameEl, hlEl);
    (document.documentElement || document.body).append(host);
    themeNow();
  }
  /* Light / Dark / Automatic (Settings → المظهر واللغة); without the setting the panel stays dark as before */
  const themeNow = () => { try { HA.theme?.isDark().then((d) => host?.classList.toggle("lt", !d)).catch(() => {}); } catch { /* */ } };
  try { ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c.settings) themeNow(); }); } catch { /* */ }
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const send = (m) => { try { return ext.runtime.sendMessage(m).catch(() => {}); } catch { return Promise.resolve(); } };

  const FX = {
    cfg(c) { Object.assign(cfg, c || {}); if (!cfg.frame) FX.frame(false); },
    frame(on) { if (on && !cfg.frame) return; ensure(); frameEl.classList.toggle("on", !!on); frameEl.glow.classList.toggle("on", !!on); },
    /* orange box on an element (like a "this is what I'm touching" marker) */
    highlight(el, label, ms = 1400) {
      if (!cfg.highlight || !el?.isConnected) return; ensure();
      clearTimeout(hlTimer); cancelAnimationFrame(hlRaf);
      hlEl.replaceChildren(...(label ? [mk("b", "", String(label).slice(0, 60))] : []));
      const place = () => {
        if (!el.isConnected) return;
        const r = el.getBoundingClientRect();
        Object.assign(hlEl.style, { left: r.left - 3 + "px", top: r.top - 3 + "px", width: r.width + 6 + "px", height: r.height + 6 + "px" });
        { const p = root.querySelector(".panel"); if (p) p.classList.toggle("up", r.bottom > innerHeight - (p.getBoundingClientRect().height + 36)); }          // never cover the field being filled: the panel moves to the top while the field is in its zone
        hlRaf = requestAnimationFrame(place);
      };
      place(); hlEl.classList.add("on");
      hlTimer = setTimeout(() => { cancelAnimationFrame(hlRaf); hlEl.classList.remove("on"); }, ms);
    },
    ripple(el) {
      if (!cfg.ripple || !el?.isConnected) return; ensure();
      const r = el.getBoundingClientRect(), x = r.left + Math.min(r.width / 2, 60), y = r.top + r.height / 2;
      for (const c of ["rp", "rp b"]) { const d = mk("div", c); d.style.left = x + "px"; d.style.top = y + "px"; root.append(d); setTimeout(() => d.remove(), 1100); }
    },
    /* panel({ title, status, body, tone: run|idle|ok|bad, buttons:[{id,label,primary}], input:{placeholder}, qid, stop:true }) */
    panel(o = {}) {
      ensure();
      panelEl?.remove();
      const p = (panelEl = mk("div", "panel")); p.setAttribute("role", "dialog"); p.setAttribute("aria-live", "polite"); p.setAttribute("lang", "ar");
      const hd = mk("div", "hd"), d = mk("span", "dot" + (o.tone && o.tone !== "run" ? " " + o.tone : ""));
      const t = mk("div", "ttl"); t.append(document.createTextNode(o.title || "مساعد التوظيف"));
      hd.append(d, t);
      if (o.stop !== false) { const s = mk("button", "stop", "إيقاف"); s.addEventListener("click", (e) => { if (e.isTrusted) send({ type: "agent:stop" }); }); hd.append(s); }
      p.append(hd);
      if (o.status) p.append(mk("div", "msg", o.status));
      if (o.body) p.append(mk("div", "msg sub", o.body));
      let inp = null;
      if (o.input) { inp = mk("input"); inp.placeholder = o.input.placeholder || ""; inp.setAttribute("aria-label", o.status || "إجابة"); inp.dir = "auto"; p.append(inp); }
      if (o.buttons?.length) {
        const row = mk("div", "btns");
        for (const b of o.buttons) {
          const bt = mk("button", b.primary ? "p" : "", b.label);
          bt.addEventListener("click", (e) => { if (!e.isTrusted) return; for (const x of row.querySelectorAll("button")) x.disabled = true; send({ type: "agent:answer", qid: o.qid, answer: b.id, text: inp ? inp.value.trim() : "" }); });
          row.append(bt);
        }
        p.append(row);
        if (inp) inp.addEventListener("keydown", (e) => { if (e.isTrusted && e.key === "Enter") row.querySelector("button.p")?.click(); });
      }
      root.append(p);
      if (inp) setTimeout(() => inp.focus(), 50);
      return p;
    },
    clearPanel() { panelEl?.remove(); panelEl = null; },
    destroy() { clearTimeout(hlTimer); cancelAnimationFrame(hlRaf); host?.remove(); host = root = frameEl = hlEl = panelEl = null; },
  };
  g.__haFx = FX;
  HA.fx = FX;
})(globalThis);
