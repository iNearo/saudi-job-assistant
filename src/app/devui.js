/* «Live Debug» — the live log + self-debug view of the dashboard (#dev).
   Reads `devLog` (written by lib/devlog.js in the background) and follows it live through chrome.storage.onChanged.
   Controls: «Self-Debug Auto-Heal» and «Stop Before Final Submit» (both ON by default), a one-URL test runner, type filter, auto-scroll, clear,
   «Copy Debug Report» (recent events + the active page + the last page snapshot, as plain text to paste into a chat), export (.json / .txt). */
(function (g) {
  const HA = g.HA, UI = HA.ui, h = UI.h, ext = HA.ext, send = UI.send, DL = HA.devlog;
  const FILTERS = [["all", "الكل (All)"], ["heal", "التشخيص الذاتي (Self-Debug)"], ["err", "أخطاء وتنبيهات (Errors)"], ["fill", "تعبئة (Fills)"], ["agent", "الوكيل (Agent)"], ["scan", "فحص الصفحة (Page Scan)"], ["search", "البحث (Search)"], ["click", "الضغطات (Clicks)"], ["test", "وضع الاختبار (Test mode)"]];
  const isHeal = (e) => e.kind === "heal" || /\[SELF-DEBUG\]/.test(e.msg || "");
  const inFilter = (e, f) => f === "all" || (f === "heal" ? isHeal(e) : f === "err" ? ["warn", "error", "pause"].includes(e.kind) : f === "agent" ? e.src === "AGENT" : f === "fill" ? e.kind === "fill" || e.src === "FILL" : e.kind === f);
  const st = { filter: "all", follow: true, rows: new Map(), list: [] };
  const time = (t) => { const d = new Date(t); return d.toTimeString().slice(0, 8) + "." + String(d.getMilliseconds()).padStart(3, "0"); };

  /* a value from the log (string / list / {key: value}) as compact text; long ones fold into <details> */
  const asText = (v, depth = 0) => {
    if (v == null || v === "") return "";
    if (typeof v !== "object") return String(v);
    if (Array.isArray(v)) return v.map((x) => (typeof x === "object" && x ? (x.q != null ? `${x.q} ← ${x.a}` : asText(x, depth + 1)) : "• " + x)).join("\n");
    return Object.entries(v).filter(([, x]) => x != null && !(Array.isArray(x) && !x.length) && x !== "").map(([k, x]) => (typeof x === "object" ? `${k}:\n${asText(x, depth + 1).replace(/^/gm, "  ")}` : `${k}: ${x}`)).join("\n");
  };
  const cell = (v) => { const t = asText(v); if (!t) return h("span", { class: "muted" }, "—"); const lines = t.split("\n"); return lines.length <= 3 && t.length < 220 ? h("pre", { class: "dv-pre", dir: "auto" }, t) : h("details", {}, h("summary", { dir: "auto" }, lines[0].slice(0, 90) + ` (+${lines.length - 1})`), h("pre", { class: "dv-pre", dir: "auto" }, t)); };
  const where = (e) => { let host = ""; try { host = e.url ? new URL(e.url).hostname + new URL(e.url).pathname.slice(0, 40) : ""; } catch { host = e.url.slice(0, 60); } return h("div", { class: "dv-where" }, e.job ? h("b", { dir: "auto" }, e.job) : null, host ? h("a", { href: e.url, target: "_blank", rel: "noopener", dir: "ltr", title: e.url }, host) : null); };
  const row = (e) => h("tr", { class: `dv-r k-${e.kind} s-${e.src}`, dataset: { id: e.id } },
    h("td", { class: "dv-t", dir: "ltr" }, time(e.t)),
    h("td", {}, h("span", { class: `dv-src ${e.src}` }, e.src), e.kind !== "info" ? h("div", { class: "dv-kind" }, e.kind) : null),
    h("td", {}, where(e), h("div", { class: "dv-msg", dir: "auto" }, e.msg)),
    h("td", {}, cell(e.sees)), h("td", {}, cell(e.did)));

  function paint(list) {
    const body = document.getElementById("dvBody"); if (!body) return false;
    st.list = list;
    const keep = new Set(list.filter((e) => inFilter(e, st.filter)).map((e) => e.id));
    for (const [id, tr] of st.rows) if (!keep.has(id)) { tr.remove(); st.rows.delete(id); }
    for (const e of list) if (keep.has(e.id) && !st.rows.has(e.id)) { const tr = row(e); st.rows.set(e.id, tr); body.append(tr); }
    const n = document.getElementById("dvCount"); if (n) n.textContent = `${keep.size} معروض • ${list.length} / ${DL.MAX} محفوظ`;
    document.getElementById("dvEmpty").hidden = keep.size > 0;
    if (st.follow) { const box = document.getElementById("dvScroll"); if (box) box.scrollTop = box.scrollHeight; }
    return true;
  }
  const redraw = () => { st.rows.forEach((tr) => tr.remove()); st.rows.clear(); paint(st.list); };

  function dryCard(on) {
    const sw = h("input", { type: "checkbox", id: "dvDry", role: "switch", checked: on || undefined, "aria-describedby": "dvDryHint" });
    const card = h("label", { class: `card dv-dry ${on ? "on" : "off"}`, for: "dvDry", id: "dvDryCard" }, sw,
      h("div", {}, h("b", {}, "Stop Before Final Submit — وقّف قبل الإرسال النهائي"),
        h("div", { class: "hint", id: "dvDryHint" }, on
          ? "لاختبارات Live Debug فقط: الاختبار يعبّي ويتنقل بين الخطوات ويوقف قبل زر الإرسال الأخير (يظلله ويخلي الصفحة مفتوحة). التشغيل العادي ما يتأثر — الأداة تقدّم بنفسها."
          : "⚠ مطفأ: اختبار الرابط في Live Debug يرسل الطلب فعلياً. التشغيل العادي ما يتأثر.")));
    sw.addEventListener("change", async () => {
      if (!sw.checked && !confirm("إطفاءه يعني إن اختبار الرابط في Live Debug يرسل الطلب فعلياً. متأكد؟")) { sw.checked = true; return; }
      await DL.setDry(sw.checked); UI.toast(sw.checked ? "وضع التجربة شغّال — ما ينضغط زر الإرسال النهائي" : "وضع التجربة مطفأ — الإرسال فعلي");
    });
    return card;
  }

  /* «Self-Debug Auto-Heal»: a value the page threw away is retried (native events), re-found by its label, then handed to the AI agent */
  function healCard(on) {
    const sw = h("input", { type: "checkbox", id: "dvHeal", role: "switch", checked: on || undefined });
    sw.addEventListener("change", async () => { await DL.setHeal(sw.checked); UI.toast(sw.checked ? "التشخيص الذاتي شغّال" : "التشخيص الذاتي مطفأ"); });
    return h("label", { class: `card dv-dry ${on ? "on" : "off"}`, for: "dvHeal", id: "dvHealCard" }, sw,
      h("div", {}, h("b", {}, "Self-Debug Auto-Heal — التشخيص والإصلاح الذاتي"),
        h("div", { class: "hint" }, on
          ? "شغّال: بعد كل تعبئة نتأكد إن القيمة ثبتت. إذا الموقع رماها: نعيد بأحداث المتصفح الكاملة ← ندوّر الحقل من جديد بعنوانه ← نسلّمه للوكيل الذكي. وإذا «التالي» ما حرّك النموذج نعيد بضغطة حقيقية."
          : "مطفأ: الحقل اللي ما يثبت يرجع لك كسؤال بدون إعادة محاولة.")));
  }
  /* plain text to paste straight into a chat: the setting, the page, the last snapshot, the last events */
  function report() {
    const list = st.list, last = (k) => [...list].reverse().find(k), snap = last((e) => e.sees && (e.sees.fields || e.sees.elements)), cur = last((e) => e.url);
    const line = (e) => `[${new Date(e.t).toISOString().slice(11, 23)}] ${e.src}/${e.kind} ${e.msg}${e.did ? "\n    did: " + asText(e.did).replace(/\n/g, "\n    ") : ""}`;
    return [`LIVE DEBUG REPORT — v${ext.runtime.getManifest().version} — ${new Date().toISOString()}`,
      `Stop Before Final Submit: ${document.getElementById("dvDry")?.checked ? "ON" : "OFF"} • Self-Debug Auto-Heal: ${document.getElementById("dvHeal")?.checked ? "ON" : "OFF"}`,
      `Active page: ${cur ? `${cur.job || ""} ${cur.url}` : "—"}`,
      "", "LAST PAGE SNAPSHOT:", snap ? `(${snap.src}, ${new Date(snap.t).toISOString().slice(11, 19)}) ${snap.msg}\n${asText(snap.sees)}` : "—",
      "", `SELF-DEBUG (${list.filter(isHeal).length}):`, ...list.filter(isHeal).slice(-15).map(line),
      "", `ERRORS / WARNINGS (${list.filter((e) => ["warn", "error"].includes(e.kind)).length}):`, ...list.filter((e) => ["warn", "error"].includes(e.kind)).slice(-15).map(line),
      "", "LAST 40 EVENTS:", ...list.slice(-40).map(line)].join("\n");
  }

  /* «اختبار بدون تقديم»: up to 3 saved jobs on every site, each filled step by step and stopped at its last step (nothing is sent, nothing goes to «طلباتي»).
     The ones that did not make it get one more try (smart agent, else the script). The result: per site, how many of 3 reached the last step, and why the others did not. */
  const RLAB = (r) => (r === "dry_run" ? "✔ وصل لآخر خطوة" : /^needs_user:login/.test(r || "") ? "يحتاج تسجيل دخولك" : /^needs_user:captcha/.test(r || "") ? "كابتشا — تحتاجك" : /^needs_user/.test(r || "") ? "ما كمّلت — تحتاج مراجعتك" : r === "failed" ? "✖ ما نجح" : r ? String(r) : "⏳ ينتظر دوره");
  /* «النشاط» — the old log look (v0.4): time · bold job · what happened · a coloured tag; newest first. Built from this run's Live Debug events */
  const ACT = [[/PAUSED BEFORE FINAL SUBMIT|وقفنا قبل زر/, "test", "تجربة", "وصل لآخر خطوة — وقف قبل الإرسال"], [/^applied|تم التقديم/i, "applied", "قدّمت", "تم التقديم"],
    [/^needs you: (\w+)/, "review", "راجعها", (m) => RLAB("needs_user:" + m[1]).replace(/^✔\s*/, "")], [/^agent finished: (stuck|stopped|failed)/, "review", "راجعها", "الوكيل الذكي وقف"], [/^login check.*signed OUT/, "review", "راجعها", "يحتاج تسجيل دخولك"]];
  async function activity() {
    const a = await HA.store.get("applyState", null), since = a?.startedAt || a?.at || 0, list = ((await HA.store.get("devLog", [])) || []).filter((e) => !since || Date.parse(e.at) >= since - 5000);
    const rows = [];
    for (const e of list) { const hit = ACT.find(([re]) => re.test(String(e.msg || ""))); if (!hit) continue; const m = String(e.msg).match(hit[0]), what = typeof hit[3] === "function" ? hit[3](m) : hit[3];
      rows.push(h("li", { class: hit[1] }, h("span", { class: "when" }, new Date(e.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })), h(/^https?:/.test(e.url || "") ? "a" : "span", { class: "what", ...(/^https?:/.test(e.url || "") ? { href: e.url, target: "_blank", rel: "noopener" } : {}) }, e.job ? h("b", {}, String(e.job).replace(/&amp;/g, "&").slice(0, 60)) : null, e.job ? " — " + what : what), h("span", { class: "tag" }, hit[2]))); }
    return rows.length ? h("div", {}, h("b", { style: "display:block;margin-top:12px" }, "النشاط"), h("ul", { class: "activity", id: "dvActivity" }, rows.reverse().slice(0, 60))) : null;
  }
  async function runResults() {
    const a = await HA.store.get("applyState", null), box = h("div", { id: "dvRunRes" });
    if (!a?.devRun || !a.queue?.length) return box;
    const shots = new Set(a.shots || []), pic = async (k) => (shots.has(k) ? (await HA.store.get("devShot:" + k, null))?.url : null);
    const thumb = (url, cap) => url ? h("img", { class: "dv-shot", src: url, alt: cap, title: "كبّر الصورة", onclick: () => UI.modal(cap, h("img", { src: url, alt: cap, style: "width:100%;border-radius:10px" })) }) : null;
    const jobs = await HA.store.get("jobs", {}), by = {}, okOf = (id) => a.results?.[id] === "dry_run" || a.retry?.[id]?.status === "dry_run";
    for (const id of a.queue) (by[a.siteOf?.[id] || jobs[id]?.source || "?"] ||= []).push(id);
    const done = a.queue.filter((id) => id in (a.results || {})).length, ok = a.queue.filter(okOf).length;
    const act = await activity().catch(() => null);
    /* the state of the whole test, in one clear line: testing now (and on what) / waiting for the person / finished */
    const now = Object.values(a.lanes || {}).filter(Boolean).slice(-1)[0] || a.msg || "", wait = a.running && a.waiting;
    box.append(h("div", { class: `dv-state ${!a.running ? "done" : wait ? "wait" : "run"}`, id: "dvState", role: "status" },
      h("b", {}, !a.running ? `■ الاختبار خلص — ${ok} من ${a.queue.length} وصلت لآخر خطوة` : wait ? `⏸ الاختبار ينتظرك — ${a.siteName?.[a.waiting.platform] || a.waiting.platform}` : `▶ يختبر الحين — خلص ${done} من ${a.queue.length}${a.retried ? " • المحاولة الثانية" : ""}`),
      a.running && now ? h("div", {}, String(now).slice(0, 140)) : null));
    if (act) box.append(act);          // «النشاط» right under the state, as the 0.x side panel had it
    for (const [k, ids] of Object.entries(by)) {
      const n = ids.filter(okOf).length;
      box.append(h("div", { class: "dv-site" },
        h("div", { class: "row space" }, h("b", {}, a.siteName?.[k] || k), h("span", { class: `tag ${n === ids.length ? "good" : n ? "maybe" : "weak"}` }, `${n} من ${ids.length}`)),
        h("ul", { class: "dv-res" }, await Promise.all(ids.map(async (id) => { const r = a.results?.[id], rt = a.retry?.[id], p1 = await pic(id), p2 = await pic("r:" + id);
          return h("li", {}, h("b", {}, String(jobs[id]?.title || id).slice(0, 60)), " — ", RLAB(r),
            r && r !== "dry_run" && a.why?.[id] && !/^[a-z_]+$/.test(a.why[id]) ? h("div", { class: "hint" }, "السبب: " + a.why[id]) : null,
            rt ? h("div", { class: "hint" }, `🔁 المحاولة الثانية (${rt.via === "agent" ? "الوكيل الذكي" : "السكربت"}): ${RLAB(rt.status)}${rt.why ? " — " + rt.why : ""}`) : null,
            p1 || p2 ? h("div", { class: "row", style: "gap:8px;margin-top:6px" }, thumb(p1, "آخر خطوة وصلها: " + String(jobs[id]?.title || "").slice(0, 50)), thumb(p2, "المحاولة الثانية: " + String(jobs[id]?.title || "").slice(0, 50))) : null); })))));
    }
    return box;
  }
  function runCard() {
    const go = h("button", { class: "btn p", id: "dvSiteRun", type: "button" }, "▶ اختبار بدون تقديم — ٣ لكل موقع");
    const find = h("button", { class: "btn", id: "dvSearch", type: "button" }, "🔍 بحث فقط");
    const stop = h("button", { class: "btn sm", id: "dvRunStop", type: "button" }, "■ إيقاف");
    go.addEventListener("click", () => UI.busy(go, async () => { try { const pics = await HA.ext.permissions.request({ origins: ["<all_urls>"] }).catch(() => false); if (!pics) UI.toast("بدون إذن «كل المواقع» ما نقدر نصوّر الصفحات — الاختبار يشتغل بدون صور", 6000); const r = await send({ type: "dev:siteRun" }); UI.toast(`بدأ الاختبار على ${r.count} وظيفة (${Object.entries(r.sites).map(([k, n]) => `${k}: ${n}`).join("، ")}) — ما نرسل شي`, 9000); } catch (e) { UI.toast(e.message, 7000); } }));
    find.addEventListener("click", () => UI.busy(find, async () => { try { await send({ type: "search:start" }); UI.toast("بدأ البحث — الخطوات تطلع في السجل، وما نقدّم على شي"); } catch (e) { UI.toast(e.message, 6000); } }));
    stop.addEventListener("click", async () => { await send({ type: "apply:stop" }).catch(() => {}); await send({ type: "search:stop" }).catch(() => {}); UI.toast("وقّفنا الاختبار"); });
    const res = h("div", { id: "dvRunRes" }); runResults().then((n) => res.replaceWith(n)).catch(() => {});
    return h("div", { class: "card", id: "dvRunCard" }, h("h2", {}, "اختبار بدون تقديم: كم ينجح من ٣ في كل موقع"),
      h("p", { class: "hint", style: "margin-top:0" }, "ياخذ من وظائفك المحفوظة ٣ لكل موقع مفعّل، ويعبّي كل وحدة ويمشي خطواتها لين آخر خطوة، ويوقف قبل زر الإرسال ويقفل الصفحة. ما يرسل أي طلب وما يحفظ شي في «طلباتي». اللي ما نجحت يحاول عليها مرة ثانية (بالوكيل الذكي لو مفعّل)، وتطلع لك النتيجة لكل موقع مع السبب، وصورة للصفحة وقت ما وقف عشان تشوف وش عبّى. ما عندك وظائف محفوظة؟ اضغط «بحث فقط» أول."),
      h("div", { class: "row" }, go, find, stop), res);
  }
  function testBox(t) {
    const inp = h("input", { type: "url", id: "dvUrl", dir: "ltr", placeholder: "https://www.linkedin.com/jobs/view/…", "aria-label": "رابط وظيفة للاختبار" });
    const go = h("button", { class: "btn p", id: "dvRun", type: "button" }, "▶ شغّل اختبار على الرابط");
    const stop = h("button", { class: "btn sm", id: "dvStop", type: "button", hidden: !t?.running || undefined }, "■ أوقف الاختبار");
    const line = h("div", { class: "hint", id: "dvTestSt" }, testLine(t));
    go.addEventListener("click", () => UI.busy(go, async () => { try { const r = await send({ type: "dev:testUrl", url: inp.value }); UI.toast(r.dryRun ? "بدأ الاختبار (Dry-Run) — تابع السجل تحت" : "بدأ الاختبار — ⚠ Dry-Run مطفأ"); } catch (e) { UI.toast(String(e.message || e), 6000); } }));
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go.click(); });
    stop.addEventListener("click", async () => { await send({ type: "dev:testStop" }).catch(() => {}); });
    return h("div", { class: "card" }, h("h2", {}, "Quick Test Runner — اختبار رابط واحد"),
      h("p", { class: "hint", style: "margin-top:0" }, "الصق رابط وظيفة واحدة: يفتحها في تبويب ويشغّل التقديم عليها لحالها (بدون الدفعة، وما ينحفظ في «طلباتي»). مواقع الشركات تحتاج صلاحية «كل المواقع»."),
      h("div", { class: "row" }, h("div", { style: "flex:1;min-width:260px" }, inp), go, stop), line);
  }
  const testLine = (t) => !t ? "ما فيه اختبار بعد." : t.running ? `⏳ شغّال على ${t.url}${t.dryRun ? " (Dry-Run)" : " (إرسال فعلي)"}` : `آخر اختبار: ${t.status || "—"}${t.reason ? " — " + t.reason : ""} • ${t.url}`;

  function download(name, text, type) {
    const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const asTxt = (list) => list.map((e) => [`[${new Date(e.t).toISOString()}] ${e.src}/${e.kind}  ${e.msg}`, e.job || e.url ? `  where: ${e.job || ""} ${e.url || ""}` : "", e.sees ? "  sees:\n" + asText(e.sees).replace(/^/gm, "    ") : "", e.did ? "  did:\n" + asText(e.did).replace(/^/gm, "    ") : ""].filter(Boolean).join("\n")).join("\n\n");

  async function view() {
    const $main = document.getElementById("main");
    const [list, settings, t] = [await DL.get(), await HA.store.get("settings", {}), await HA.store.get("devTest", null)];
    st.rows.clear();
    const filt = h("select", { id: "dvFilter", "aria-label": "نوع السجل" }, FILTERS.map(([v, l]) => h("option", { value: v, selected: st.filter === v || undefined }, l)));
    filt.addEventListener("change", () => { st.filter = filt.value; redraw(); });
    const follow = h("input", { type: "checkbox", id: "dvFollow", checked: st.follow || undefined });
    follow.addEventListener("change", () => { st.follow = follow.checked; if (st.follow) paint(st.list); });
    const btn = (id, label, fn, cls = "btn sm") => h("button", { class: cls, id, type: "button", onclick: fn }, label);
    $main.replaceChildren(h("div", { id: "devView" },
      h("h1", {}, "Live Debug"), h("p", { class: "lead" }, "كل خطوة يسويها البرنامج لحظة بلحظة: وش يشوف في الصفحة، وش عبّى، ووش قرر الوكيل. كلمات المرور والرموز وأرقام الهوية والآيبان ما تنحفظ أبداً."),
      h("div", { class: "grid g2" }, healCard(DL.healOf(settings)), dryCard(DL.dryOf(settings))), runCard(), testBox(t),
      h("div", { class: "card dv-log" },
        h("div", { class: "row space dv-bar" },
          h("div", { class: "row" }, h("h2", { style: "margin:0" }, "Live Logs"), h("span", { class: "tag gray", id: "dvCount" }, "")),
          h("div", { class: "row" }, filt,
            h("label", { class: "row", for: "dvFollow", style: "gap:6px;cursor:pointer" }, follow, "تمرير تلقائي"),
            btn("dvCopy", "📋 نسخ تقرير التشخيص", async () => { try { await navigator.clipboard.writeText(report()); UI.toast("نسخنا التقرير — الصقه في المحادثة"); } catch { download(`debug-report-${stamp()}.txt`, report(), "text/plain"); UI.toast("ما سمح المتصفح بالنسخ — نزّلناه كملف"); } }, "btn sm p"),
            btn("dvJson", "تصدير .json", () => download(`devlog-${stamp()}.json`, JSON.stringify(st.list, null, 2), "application/json")),
            btn("dvTxt", "تصدير .txt", () => download(`devlog-${stamp()}.txt`, asTxt(st.list), "text/plain")),
            btn("dvClear", "مسح السجل", async () => { if (!st.list.length || confirm("تمسح كل السجل؟")) { await send({ type: "dev:clear" }).catch(() => DL.clear()); } }, "btn sm danger"))),
        h("div", { class: "dv-scroll", id: "dvScroll" },
          h("table", { class: "dv-table" },
            h("thead", {}, h("tr", {}, h("th", {}, "الوقت"), h("th", {}, "المصدر"), h("th", {}, "الصفحة / الوظيفة"), h("th", {}, "وش يشوف"), h("th", {}, "وش عدّل"))),
            h("tbody", { id: "dvBody" })),
          h("div", { class: "hint", id: "dvEmpty", style: "padding:18px;text-align:center" }, "السجل فاضي — شغّل اختبار على رابط، أو ابدأ الأتمتة، وتطلع الخطوات هنا مباشرة.")))));
    paint(list || []);
  }

  /* live: new events, the Dry-Run switch, the test status — only while this view is on screen */
  ext.storage.onChanged.addListener((c, area) => {
    if (area !== "local" || !document.getElementById("devView")) return;
    if (c[DL.KEY]) paint(c[DL.KEY].newValue || []);
    if (c.settings) { const nv = c.settings.newValue || {}, on = DL.dryOf(nv), card = document.getElementById("dvDryCard"), hon = DL.healOf(nv), hc = document.getElementById("dvHealCard"); if (card && card.classList.contains("on") !== on) card.replaceWith(dryCard(on)); if (hc && hc.classList.contains("on") !== hon) hc.replaceWith(healCard(hon)); }
    if (c.applyState) { clearTimeout(st.rt); st.rt = setTimeout(() => { const old = document.getElementById("dvRunRes"); if (old) runResults().then((n) => old.isConnected && old.replaceWith(n)).catch(() => {}); }, 400); }
    if (c.devTest) { const t = c.devTest.newValue, l = document.getElementById("dvTestSt"), s = document.getElementById("dvStop"); if (l) l.textContent = testLine(t); if (s) s.hidden = !t?.running; }
  });

  /* the same switch anywhere else (the automation consent box): drawn at once, then set from storage */
  const dryCardLive = () => { const c = dryCard(true); HA.store.get("settings", {}).then((s) => { const on = DL.dryOf(s); if (!on && c.isConnected) c.replaceWith(dryCard(false)); }).catch(() => {}); return c; };
  HA.devui = { view, dryCard, dryCardLive };
})(globalThis);
