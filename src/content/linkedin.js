/* Writes ONE message to ONE person on LinkedIn, in the person's own logged-in tab (opened as a popup by the outreach engine).
   Finds «Message» (or «Connect → Add a note» when the person is not a contact), types the text, and then either
   – review mode: stops and waits for the human to press Send, or
   – auto mode: presses Send itself.
   It never logs in, never touches passwords/verification, stops at LinkedIn checkpoints/captchas, and reports what happened to the extension.
   LinkedIn changes its page often: buttons are found by their visible/aria text (English + Arabic), and when anything is missing it says so
   and gives the person a «copy message» button instead of guessing. */
(function (g) {
  if (g.__haLi) return; g.__haLi = true;
  const HA = g.HA, ext = HA.ext, FX = g.__haFx || HA.fx, N = (s) => HA.norm(String(s || "")), sleep = HA.sleep;
  const vis = (e) => { if (!e || !e.isConnected) return false; const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden"; };
  const txt = (e) => N(`${e.getAttribute("aria-label") || ""} ${e.innerText || ""} ${e.value || ""}`);
  const all = (root, sel) => [...root.querySelectorAll(sel)].filter(vis);
  const byText = (root, sel, re) => all(root, sel).find((e) => re.test(txt(e)));
  async function until(fn, ms = 12000) { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(250); } }
  const report = (id, status, detail = "") => ext.runtime.sendMessage({ type: "li:result", id, status, detail }).catch(() => {});
  const R = { message: /^(send )?message\b|^message |\bmessage [^ ]+$|^مراسله|^رساله|^ارسال رساله/, connect: /\bconnect\b|invite .* to connect|^تواصل|^ربط|دعوه.*للتواصل|دعوه.*الاتصال/, more: /^more( actions)?$|^المزيد|^مزيد|^المزيد من الاجراءات/, note: /add a note|اضافه ملاحظه|اضف ملاحظه/, send: /^(send|send now|send invitation|ارسال|ارسل)$/ };

  const setText = (el, text) => {
    el.focus();
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, text); el.dispatchEvent(new Event("input", { bubbles: true })); return; }
    const sel = getSelection(), r = document.createRange(); r.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(r);
    if (!document.execCommand("insertText", false, text)) { el.textContent = text; el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text })); }
  };
  const composer = () => all(document, 'div[role="textbox"][contenteditable="true"], div.msg-form__contenteditable[contenteditable="true"], .msg-form [contenteditable="true"]').filter((e) => !e.closest("header,nav")).pop();

  async function run(job) {
    const { id, text, note, mode } = job;
    const panel = (o) => FX?.panel({ title: "LinkedIn — " + (job.name || ""), stop: false, qid: "li:" + id, ...o });
    FX?.cfg(job.fx || {}); if (job.fx?.frame !== false) FX?.frame(true);
    const fail = async (status, why) => {
      panel({ tone: "bad", status: why, body: "تقدر تنسخ الرسالة وتلصقها بنفسك.", buttons: [{ id: "copy", label: "انسخ الرسالة", primary: true }, { id: "skip", label: "تخطَّ" }] });
      await report(id, status, why);
    };
    panel({ tone: "run", status: "نجهّز الرسالة…" });
    if (/^\/(login|uas|checkpoint|authwall|signup)/.test(location.pathname) || (!document.querySelector("main") && document.querySelector('input[name="session_key"]'))) {
      panel({ tone: "bad", status: /checkpoint/.test(location.pathname) ? "LinkedIn طلب تحقق أمني — أكمله بنفسك." : "ما أنت مسجّل دخول في LinkedIn — سجّل دخولك بنفسك ثم أعد المحاولة.", buttons: [{ id: "skip", label: "تمام", primary: true }] });
      return report(id, /checkpoint/.test(location.pathname) ? "checkpoint" : "login");
    }
    const main = await until(() => document.querySelector("main"), 15000);
    if (!main) return fail("notfound", "ما فتحت صفحة الشخص.");
    await sleep(1200);
    if (/page (isn.t|is not) available|this page doesn.t exist|الصفحه غير متاحه/i.test(document.body.innerText.slice(0, 600))) return fail("notfound", "رابط الملف غير صالح.");

    let kind = null, btn = byText(main, 'button, a[role="button"], a[href*="/messaging/"]', R.message);
    if (btn) kind = "message";
    else {
      btn = byText(main, "button", R.connect);
      if (!btn) { const more = byText(main, "button", R.more); if (more) { more.click(); await sleep(700); btn = byText(document, '[role="menu"] [role="button"], [role="menu"] li, .artdeco-dropdown__content [role="button"], .artdeco-dropdown__content li, div[role=menuitem]', R.connect); } }
      if (btn) kind = "connect";
    }
    if (!btn) return fail("nomessage", "ما لقيت زر «رسالة» ولا «تواصل» — غالباً ما تقدر تراسله مباشرة (حساب مجاني أو يتابع فقط).");
    FX?.highlight(btn, kind === "message" ? "رسالة" : "تواصل", 1800); FX?.ripple(btn); await sleep(500); btn.click();

    let box, sendBtn;
    if (kind === "message") {
      box = await until(composer, 12000);
      if (!box) return fail("failed", "ما انفتح مربع الرسالة.");
      setText(box, text);
      await sleep(600);
      const form = box.closest("form") || box.closest(".msg-form") || box.closest('[role="dialog"]') || document;
      sendBtn = () => (form.querySelector("button.msg-form__send-button") && vis(form.querySelector("button.msg-form__send-button")) ? form.querySelector("button.msg-form__send-button") : byText(form, 'button[type="submit"], button', R.send));
    } else {
      const dlg = await until(() => document.querySelector('[role="dialog"], .artdeco-modal'), 8000);
      if (!dlg) return fail("failed", "ما انفتحت نافذة التواصل.");
      const addNote = byText(dlg, "button", R.note);
      if (!addNote) return fail("failed", "ما لقيت «إضافة ملاحظة» — تقدر ترسل الدعوة بنفسك.");
      addNote.click(); await sleep(600);
      box = await until(() => all(dlg, "textarea, #custom-message")[0], 6000);
      if (!box) return fail("failed", "ما ظهر مربع الملاحظة.");
      const short = (note || text).slice(0, 200);
      setText(box, short); await sleep(500);
      sendBtn = () => byText(dlg, "button", R.send);
    }
    FX?.highlight(box, "الرسالة جاهزة", 2500);

    if (mode === "auto") {
      const b = await until(() => { const x = sendBtn(); return x && !x.disabled && x.getAttribute("aria-disabled") !== "true" ? x : null; }, 6000);
      if (!b) return fail("typed", "كتبنا الرسالة لكن زر الإرسال ما اشتغل — اضغطه بنفسك.");
      FX?.ripple(b); b.click(); await sleep(1800);
      const gone = kind === "message" ? !(composer() && composer().innerText.trim()) : !document.querySelector('[role="dialog"] textarea');
      panel({ tone: gone ? "ok" : "bad", status: gone ? (kind === "message" ? "✔ أُرسلت الرسالة" : "✔ أُرسلت دعوة التواصل مع الملاحظة") : "ما أقدر أتأكد إنها انرسلت — راجع LinkedIn.", buttons: [{ id: "close", label: "تمام", primary: true }] });
      return report(id, gone ? (kind === "message" ? "sent" : "requested") : "unsure");
    }
    panel({ tone: "idle", status: kind === "message" ? "كتبنا الرسالة — راجعها واضغط «إرسال» في LinkedIn بنفسك." : "كتبنا ملاحظة التواصل — راجعها واضغط «إرسال» بنفسك.", body: "بعد ما ترسل اضغط «تم الإرسال» هنا، وإذا ما تبي تخطّه اضغط «تخطّ».", buttons: [{ id: kind === "message" ? "sent" : "requested", label: "تم الإرسال", primary: true }, { id: "copy", label: "انسخ الرسالة" }, { id: "skip", label: "تخطَّ" }] });
    return report(id, "typed");
  }

  /* clipboard: modern API first, then the old execCommand path (works from the person's click even when the API is blocked) */
  const copyText = async (t) => {
    try { await navigator.clipboard.writeText(t); return; } catch { /* fall through */ }
    const ta = document.createElement("textarea"); ta.value = t; ta.style.cssText = "position:fixed;top:0;left:0;opacity:0"; document.body.append(ta); ta.focus(); ta.select();
    const ok = document.execCommand("copy"); ta.remove(); if (!ok) throw new Error("copy failed");
  };

  /* «copy» is done here, with the person's own click */
  let last = null;
  ext.runtime.onMessage.addListener((m, s, reply) => {
    if (!m || s.id !== ext.runtime.id) return false;
    if (m.type === "li:run") { last = m.job; run(m.job).catch((e) => report(m.job.id, "failed", String(e.message || e).slice(0, 120))); reply({ ok: true }); return false; }
    if (m.type === "li:copy" && last) { copyText(last.text).then(() => FX?.panel({ title: "LinkedIn", stop: false, tone: "ok", status: "نسخنا الرسالة — الصقها في LinkedIn.", qid: "li:" + last.id, buttons: [{ id: "skip", label: "تمّ" }] })).catch(() => {}); reply({ ok: true }); return false; }
    return false;
  });
})(globalThis);
