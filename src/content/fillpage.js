/* One-shot page filler: injected on demand (right-click → «عبّي بياناتي في هذه الصفحة») into the tab the person chose.
   Fills what we can answer; never passwords / ID numbers / OTP; never ticks consent boxes; never submits. Files go only into
   inputs whose label clearly asks for that kind of file (photo, graduation document, certificate…). */
(async function (g) {
  const HA = g.HA;
  if (!HA?.autofill || g.__haFillBusy) return;
  g.__haFillBusy = true;
  const P = HA.theme ? HA.theme.pal(await HA.theme.isDark().catch(() => false)) : null;          // Light / Dark / Automatic
  const toast = (text, ok) => {
    try {
      document.getElementById("ha-fillpage-toast")?.remove();
      const host = document.createElement("div"); host.id = "ha-fillpage-toast";
      host.style.cssText = "all:initial;position:fixed;z-index:2147483647;inset-block-end:18px;inset-inline-start:18px";
      const root = host.attachShadow({ mode: "open" });
      const box = document.createElement("div");
      box.setAttribute("dir", "rtl"); box.setAttribute("role", "status");
      box.style.cssText = `font:14px/1.6 system-ui,'Segoe UI',Tahoma,sans-serif;max-width:340px;padding:12px 14px;border-radius:12px;color:${P ? (ok ? P.good : P.weak) : "#fff"};background:${P ? (ok ? P.goodBg : P.weakBg) : ok ? "#0b6b4a" : "#7a2a2a"};border:1px solid ${P ? P.line : "transparent"};box-shadow:0 6px 24px rgba(0,0,0,.25)`;
      box.textContent = text; root.append(box); document.documentElement.append(host);
      setTimeout(() => host.remove(), 9000);
    } catch { /* */ }
  };
  try {
    const d = await HA.ext.runtime.sendMessage({ type: "fill:data" });
    if (!d?.ok || !d.profile) return toast("ما فيه بيانات محفوظة — أكمل الإعداد في مساعد التوظيف أولاً.", false);
    const r = await HA.autofill.run({ ...d, strictFiles: true });
    const n = r.filled.length, f = r.files || [];
    HA.devlog?.fill("fill", `page filler: filled ${n}${r.skipped?.length ? `, ${r.skipped.length} left` : ""}`, { url: location.href, did: { filledLabels: r.filled.slice(0, 40), files: f, unanswered: (r.skipped || []).slice(0, 20), stuck: (r.stuck || []).map((x) => `${x.q} — ${x.why}`) } });
    if (!n && !f.length) return toast("ما لقينا حقول نقدر نعبّيها في هذه الصفحة.", false);
    toast(`عبّينا ${n} حقل${f.length ? " وأرفقنا: " + f.join("، ") : ""}. راجع الحقول المظللة بالأخضر. كلمة المرور والموافقات والإرسال عليك.${r.skipped?.length ? ` (بقي ${r.skipped.length} حقل بدون إجابة)` : ""}${r.stuck?.length ? ` ⚠ ${r.stuck.length} حقل رفض الموقع قيمته — عبّه بنفسك: ${r.stuck.map((x) => x.q).slice(0, 3).join("، ")}` : ""}`, true);
  } catch (e) { toast("تعذّر التعبئة: " + String(e.message || e).slice(0, 80), false); }
  finally { g.__haFillBusy = false; }
})(globalThis);
