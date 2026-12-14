/* «الأتمتة الكاملة» / «الأتمتة التفصيلية»: the buttons, the one-time consent and the live status card — shared by the dashboard page and the toolbar popup. */
(function (g) {
  const HA = g.HA, UI = HA.ui, h = UI.h, ext = HA.ext;
  const send = UI.send;
  const AUTO = (HA.autoui = {});
  /* the run log like the first version's «النشاط»: time · what happened (the job's title in bold) · a coloured label — newest on top */
  const LOGTAG = [[/تم التقديم|مقدّم مسبقاً/, "applied", "قدّمت"], [/تجربة/, "test", "تجربة"], [/✋|يحتاجك|بانتظار/, "review", "راجعها"], [/✗|خطأ|توقف|تعذّر|ما قدرنا|ما بدأ/, "error", "خطأ"], [/تخطّ|تخطي|تخطين/, "skipped", "تخطيت"]];
  const logRow = (l) => {
    const text = String(l.text || ""), tag = LOGTAG.find(([re]) => re.test(text)), m = /^(.{3,60}?):\s(.+)$/.exec(text);
    const when = l.t ? new Date(l.t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "";
    return h("li", { class: tag ? tag[1] : "step" }, h("span", { class: "when" }, when), h("span", { class: "what" }, ...(m && tag ? [h("b", {}, m[1]), (m[2].replace(/^[✔✗✋]\s*(ما تم\s*—\s*)?/, "") ? " — " + m[2].replace(/^[✔✗✋]\s*(ما تم\s*—\s*)?/, "") : "")] : [text])), tag ? h("span", { class: "tag" }, tag[2]) : null);
  };
  const PHASE = { start: "نبدأ", search: "نبحث في المواقع", screen: "ننتقي الوظائف المناسبة", fallback: "ما طلعت وظائف", apply: "نقدّم", agent: "الوكيل الذكي يتحكم بالمتصفح ويقدّم", wait: "شغّالة", done: "خلصت", stopped: "أوقفتها", error: "توقفت" };

  /* the optional sign-up preparation: the agent fills the non-secret fields of a sign-up form; the person types the password, accepts the terms and enters the code */
  AUTO.registerRow = (chk, id) => h("label", { class: "card row", for: id, style: "gap:8px;cursor:pointer;margin:8px 0;padding:10px;align-items:flex-start;flex-wrap:nowrap" }, h("span", { style: "flex:none;margin-top:2px" }, chk),
    h("span", {}, h("b", {}, "📝 لو الموقع يطلب حساب وما عندي: جهّز لي التسجيل"), h("div", { class: "hint", style: "margin:2px 0 0" }, "الوكيل يفتح صفحة التسجيل ويعبّي بياناتك العادية (الاسم والإيميل والجوال). ", h("b", {}, "كلمة المرور يقترحها متصفحك ويحفظها (ضغطة منك)، وخانة الموافقة ورمز الجوال عليك. رمز الإيميل نقراه من Gmail بس لو فعّلت «رموز التحقق من Gmail»."), " — يوقف عندها ويجيك إشعار.")));


  /* «the smart agent is not ready» — says WHY: no key yet (go to settings) or a key that is there but whose AI switch is off (one tap switches it on) */
  AUTO.aiState = (aiCfg) => { const c = { ...HA.ai.DEFAULTS, ...(aiCfg || {}) }; return { hasKey: HA.ai.hasKey(c), enabled: !!c.enabled, ready: HA.ai.ready(c) }; };
  AUTO.aiNotice = (st, { id = "aiNotice", openId, onFixed, why, soft } = {}) => {
    if (st.hasKey && !st.enabled)
      return h("div", { class: "warn", id, style: "margin:8px 0" }, h("b", {}, "🤖 مفتاح الذكاء الاصطناعي موجود لكنه مطفي"), h("div", { class: "hint", style: "margin:2px 0 6px" }, "فعّله عشان يقدر الوكيل الذكي يتحكم بالمتصفح ويكمّل التقديم."),
        h("button", { class: "btn sm p", id: id + "Fix", type: "button", onclick: async () => { await HA.store.patch("settings", (st) => { st.ai = { ...(st.ai || {}), enabled: true, autoOnDone: true }; return st; }, {}); UI.toast("فعّلنا الذكاء الاصطناعي"); await onFixed?.(); } }, "فعّله الحين"));
    return h("div", { class: soft ? "hint" : "warn", id, style: "margin:8px 0" }, h("b", {}, "🤖 الوكيل الذكي غير جاهز"), h("div", { class: "hint", style: "margin:2px 0 6px" }, why || "عشان يقدّم البرنامج بنفسه حتى في LinkedIn ومواقع الجهات يحتاج مفتاح API لـ Claude (الأفضل) أو Gemini أو ChatGPT. بدونه يقدّم على اللي يقدر عليه والباقي ينحفظ لك في «طلباتي»."),
      h("button", { class: "btn sm", id: openId || id + "Open", type: "button", onclick: () => HA.ext.runtime.sendMessage({ type: "app:open", hash: "settings" }) }, "افتح الإعدادات وأضف المفتاح"));
  };


  /* «الأتمتة الكاملة» comes in two ways: بدون تدخل (everything by itself — the stop button stays on screen) and مع تدخل وتعديل (everything is prepared, then stops before each «Send» for the person to review, edit and send).
     The choice is remembered (settings.auto.runMode) and read by the engine when it starts. */
  AUTO.RUN_MODES = [
    { id: "hands", t: "⚡ بدون تدخل", d: "يبحث ويقدّم ويراسل بنفسه من البداية للنهاية، وأنت ما تسوي شي. زر «إيقاف» ظاهر طول الوقت وتقدر توقفه في أي لحظة." },
    { id: "assist", t: "🖐 مع تدخل وتعديل", d: "يجهّز كل شي ويوقف قبل كل إرسال عشان تراجع وتعدّل: رسائل الإيميل ورسائل LinkedIn تفتح لك للمراجعة، ومواقع التقديم يجهّزها الوكيل الذكي ويوقف قبل زر «إرسال» وأنت تضغطه." },
  ];
  AUTO.modeToggle = (cur, { onChange, id = "runMode" } = {}) => {
    let mode = cur === "assist" ? "assist" : "hands";
    const hint = h("div", { class: "hint", id: id + "Hint", style: "margin:4px 0 0" }, AUTO.RUN_MODES.find((m) => m.id === mode).d);
    const btns = AUTO.RUN_MODES.map((m) => h("button", { type: "button", id: `${id}-${m.id}`, class: "btn sm" + (m.id === mode ? " p" : ""), role: "radio", "aria-checked": String(m.id === mode), style: "flex:1;min-width:0",
      onclick: async () => {
        mode = m.id; btns.forEach((b, i) => { const on = AUTO.RUN_MODES[i].id === mode; b.classList.toggle("p", on); b.setAttribute("aria-checked", String(on)); }); hint.textContent = m.d;
        await HA.store.patch("settings", (st) => { st.auto = { ...(st.auto || {}), runMode: mode }; return st; }, {}); onChange?.(mode);
      } }, m.t));
    return h("div", { id, role: "radiogroup", "aria-label": "طريقة الأتمتة الكاملة", style: "margin:0" }, h("div", { class: "row", style: "gap:6px;flex-wrap:nowrap" }, btns), hint);
  };

  /* «تحكم كامل بالمتصفح»: the second choice, next to «بدون تدخل / مع تدخل». «script» = scripts first (fast) and the agent finishes what they cannot;
     «agent» = the smart agent (Claude / Gemini / ChatGPT — whichever key the person added) opens every site job in a visible tab and applies from the first step, like Browser Use.
     Choosing it asks for the «all sites» permission right away (this click is the user gesture the browser needs) and switches the agent on — nothing is silently skipped later.
     It controls the BROWSER only: a browser extension cannot reach the rest of the computer. */
  const PNAME_AI = { claude: "Claude", gemini: "Gemini", openai: "ChatGPT", local: "Claude Code" };
  AUTO.CONTROLS = [
    { id: "script", t: "🧩 التحكم البسيط", d: "الطريقة المجانية: السكربت يقدّم، والوكيل الذكي يكمّل اللي ما قدر عليه فقط. وننصح بالتحكم الكامل.", s: "الطريقة المجانية (ننصح بالتحكم الكامل)." },
    { id: "agent", t: "🖱 تحكم كامل بالمتصفح", d: "⭐ منصوح فيه — الوكيل الذكي يفتح كل وظيفة في تبويب ظاهر ويقدّم بنفسه من أول خطوة (مثل Browser Use) — أبطأ وأغلى بالـ API. يطلب صلاحية «كل المواقع» مرة وحدة. تسجيل الدخول والرموز تبقى منك.", s: "الوكيل يقدّم بنفسه من أول خطوة — أبطأ وأغلى." },
  ];
  AUTO.controlToggle = (cur, { onChange, id = "control", compact = false } = {}) => {
    let ctl = cur === "agent" ? "agent" : "script";
    const hint = h("div", { class: "hint", id: id + "Hint", style: "margin:4px 0 0" });
    const showHint = async () => {
      const cc = AUTO.CONTROLS.find((m) => m.id === ctl), d = compact ? cc.s : cc.d; let nm = "";
      if (ctl === "agent") { try { nm = PNAME_AI[(await HA.store.get("settings", {})).ai?.provider] || ""; } catch { /* */ } }
      hint.textContent = ctl === "agent" && nm ? d.replace("الوكيل الذكي", `الوكيل الذكي (${nm})`) : d;
    };
    const paint = (btns) => btns.forEach((b, i) => { const on = AUTO.CONTROLS[i].id === ctl; b.classList.toggle("p", on); b.setAttribute("aria-checked", String(on)); });
    const btns = AUTO.CONTROLS.map((m) => h("button", { type: "button", id: `${id}-${m.id}`, class: "btn sm" + (m.id === ctl ? " p" : ""), role: "radio", "aria-checked": String(m.id === ctl), style: "flex:1;min-width:0",
      onclick: async () => {
        if (m.id === "agent") {
          const st = await HA.store.get("settings", {}), a = AUTO.aiState(st.ai);
          if (!a.ready) { UI.toast(a.hasKey ? "مفتاح الذكاء الاصطناعي موجود لكنه مطفي — فعّله من الإعدادات (أو من زر «فعّله الحين») وبعدها اختر التحكم الكامل." : "التحكم الكامل يحتاج مفتاح Claude (أو Gemini / ChatGPT) — أضفه من الإعدادات أولاً.", 7000); return; }
          let ok = false; try { ok = await HA.ext.permissions.request({ origins: ["*://*/*"] }); } catch { ok = false; }
          if (!ok) { UI.toast("ما أعطيت صلاحية «كل المواقع» — بدونها الوكيل ما يقدر يتحكم بالمتصفح، فبقينا على «التحكم البسيط».", 7000); return; }
          await HA.store.patch("settings", (x) => { x.agent = { ...(x.agent || {}), enabled: true, mode: "auto", askMode: false }; x.auto = { ...(x.auto || {}), control: "agent" }; return x; }, {});
        } else await HA.store.patch("settings", (x) => { x.auto = { ...(x.auto || {}), control: "script" }; return x; }, {});
        ctl = m.id; paint(btns); await showHint(); onChange?.(ctl);
      } }, m.t));
    showHint();
    return h("div", { id, role: "radiogroup", "aria-label": "طريقة التنفيذ", style: "margin:8px 0 0" }, h("div", { class: "row", style: "gap:6px;flex-wrap:nowrap" }, btns), hint);
  };

  /* «ترتيب التقديم»: which channel goes first (↑ ↓), and «طابور» (one after the other, in this order — pages shown in front) or «دفعة وحدة» (all at once, in the background).
     Saved straight away in settings.auto.order / flow / showTabs. */
  AUTO.orderBox = (auto = {}, { id = "ord", only = null } = {}) => {            // only: a Set of channel keys — just those are listed (the saved order keeps the rest in place)
    let order = HA.plan.ORDER(auto), flow = auto.flow === "parallel" ? "parallel" : "queue";
    const save = (x) => HA.store.patch("settings", (st) => { st.auto = { ...(st.auto || {}), ...x }; return st; }, {});
    const name = (k) => (HA.plan.CHANNELS.find((c) => c[0] === k) || [k, k])[1];
    const list = h("ol", { id: id + "List", style: "margin:6px 0;padding-inline-start:22px" });
    const on = new Set(Array.isArray(auto.orderOn) && auto.orderOn.length ? auto.orderOn : order);       // ticked channels (default: all)
    const shown = (k) => !only || only.has(k);
    const swapVis = (k, dir) => { const vis = order.filter(shown), j = vis.indexOf(k) + dir; if (j < 0 || j >= vis.length) return; const a = order.indexOf(k), b = order.indexOf(vis[j]); [order[a], order[b]] = [order[b], order[a]]; };
    const draw = () => { const vis = order.filter(shown); list.replaceChildren(...vis.map((k, i) => h("li", { id: `${id}-${k}`, style: "margin:3px 0" }, h("div", { class: "row space", style: "gap:6px;flex-wrap:nowrap" }, h("label", { class: "row", style: "gap:8px;cursor:pointer;align-items:center;flex:1;min-width:0" }, (() => { const c = h("input", { type: "checkbox", id: `${id}On-${k}`, checked: on.has(k) || undefined, title: "يشمله التشغيل" }); c.addEventListener("change", async () => { if (c.checked) on.add(k); else if (vis.filter((x) => on.has(x)).length > 1) on.delete(k); else { c.checked = true; return; } await save({ orderOn: order.filter((x) => on.has(x)) }); const sp = c.nextElementSibling; if (sp) sp.style.cssText = on.has(k) ? "" : "opacity:.5;text-decoration:line-through"; }); return c; })(), h("span", { style: on.has(k) ? "" : "opacity:.5;text-decoration:line-through" }, name(k))),
      h("span", { class: "row", style: "gap:4px;flex-wrap:nowrap" },
        h("button", { type: "button", class: "btn sm", "aria-label": "قدّمه", disabled: i === 0 || undefined, onclick: async () => { swapVis(k, -1); draw(); await save({ order }); } }, "↑"),
        h("button", { type: "button", class: "btn sm", "aria-label": "أخّره", disabled: i === vis.length - 1 || undefined, onclick: async () => { swapVis(k, 1); draw(); await save({ order }); } }, "↓")))))); };
    draw();
    const rad = (v, t, d) => { const r = h("input", { type: "radio", name: id + "Flow", id: `${id}Flow-${v}`, checked: flow === v || undefined }); r.addEventListener("change", async () => { flow = v; await save({ flow }); }); return h("label", { class: "row", for: `${id}Flow-${v}`, style: "gap:6px;cursor:pointer;margin:3px 0;align-items:flex-start;flex-wrap:nowrap" }, r, h("span", {}, h("b", {}, t), h("div", { class: "hint", style: "margin:0" }, d))); };
    const show = h("input", { type: "checkbox", id: id + "Show", checked: auto.showTabs !== false || undefined }); show.addEventListener("change", () => save({ showTabs: show.checked }));
    const pop = h("input", { type: "checkbox", id: id + "Pop", checked: auto.window !== "tab" || undefined }); pop.addEventListener("change", () => save({ window: pop.checked ? "popup" : "tab" }));
    return h("div", { class: "card", id, style: "margin:8px 0;padding:10px" }, h("b", {}, "ترتيب التقديم"), h("div", { class: "hint", style: "margin:2px 0 0" }, "علّم القنوات اللي تبيها (تقدر تختار قناتين مثلاً) ورتّبها بالأسهم — اللي ما علّمتها ما تشتغل."), list,
      rad("queue", "🚶 طابور — واحد ورا الثاني بهالترتيب", "نخلّص الأول ثم الثاني… وتشوف كل صفحة وهي تشتغل. الأدق والأوضح."),
      rad("parallel", "⚡ دفعة وحدة — كلها مع بعض", "كل قناة بمسارها في نفس الوقت (أسرع): كل موقع له نافذة ثابتة، والنوافذ موزّعة جنب بعض على الشاشة."),
      h("label", { class: "row", for: id + "Show", style: "gap:6px;cursor:pointer;margin:6px 0 0" }, show, h("span", {}, "اعرض صفحات التقديم وهي تشتغل (شريط أخضر فوق كل صفحة + بطاقة تحت). صفحات البحث لها خيار في الإعدادات.")),
      h("label", { class: "row", for: id + "Pop", style: "gap:6px;cursor:pointer;margin:6px 0 0" }, pop, h("span", {}, "افتحها في نافذة منبثقة (Pop-up) بدل تبويب جديد — ما تختلط بتبويباتك")));
  };

  /* every start after the first: what was chosen last time, «▶ ابدأ» or «✎ عدّل» — nothing starts before «ابدأ» */
  AUTO.summary = (title, lines, { onStart, onEdit, id = "autoSummary", startText = "▶ ابدأ الأتمتة" }) => {
    const body = h("div", { id },
      h("p", { class: "hint", style: "margin-top:0" }, "نفس اختياراتك آخر مرة:"),
      h("ul", { class: "tips", id: id + "Lines" }, lines.filter(Boolean).map((l) => h("li", {}, l))),
      h("div", { class: "row space", style: "margin-top:12px" },
        h("button", { class: "btn p", id: id + "Go", onclick: () => { close(); onStart?.(); } }, startText),
        h("button", { class: "btn", id: id + "Edit", onclick: () => { close(); onEdit?.(); } }, "✎ عدّل")));
    const close = UI.modal(title, body);
    return close;
  };
  const RUNT = { hands: "⚡ بدون تدخل", assist: "🖐 مع تدخل وتعديل" }, CTLT = { script: "🧩 التحكم البسيط (والذكاء الاصطناعي يساعد)", agent: "🖱 تحكم كامل بالمتصفح" };
  AUTO.fullLines = (c = {}, modes = {}) => {
    const order = HA.plan.ORDER_ON(c).map((k) => (HA.plan.CHANNELS.find((x) => x[0] === k) || [k, k])[1].replace(/ \(.*\)$/, ""));
    return [`طريقة الاشتغال: ${RUNT[c.runMode] || RUNT.hands} • ${CTLT[c.control] || CTLT.script}`,
      `الترتيب: ${c.flow === "parallel" ? "⚡ دفعة وحدة" : "🚶 طابور"} — ${order.join(" ← ")}`,
      `إيميل المسؤولين: ${modes.email === "review" ? "أراجعه قبل الإرسال" : "يرسل تلقائياً"} • رسائل LinkedIn: ${modes.li === "review" ? "أنت تضغط «إرسال»" : "ترسل تلقائياً"}`,
      c.general ? "🧰 وظائف عامة لو ما لقينا في التخصص: نعم" : "🧰 وظائف عامة لو ما لقينا في التخصص: نسألك وقتها"];
  };

  /* the one-time consent: what the program does on the person's behalf and how e-mails go out. LinkedIn sends by itself unless the person picks «يدوي». («Stop Before Final Submit» lives on the diagnostics page only) */
  AUTO.consentModal = (info, onDone, retry) => {
    const c = info.cfg || {}, modes = info.modes || {};
    const agree = h("input", { type: "checkbox", id: "acAgree" });
    const ag = (info.plan && info.plan.agent) || {};
    let em = c.consent ? modes.email || "direct" : "direct", lm = c.consent ? modes.li || "auto" : "auto";          // first time: e-mail and LinkedIn messages go by themselves; «يدوي» is one click away
    const rad = (name, val, cur, t, on) => { const r = h("input", { type: "radio", name, id: `${name}-${val}`, checked: cur === val || undefined }); r.addEventListener("change", () => { on(val); upd(); }); return h("label", { class: "row", for: `${name}-${val}`, style: "gap:6px;cursor:pointer;margin:2px 0" }, r, t); };
    const agChk = h("input", { type: "checkbox", id: "acAgent", checked: ag.ready || undefined }), regChk = h("input", { type: "checkbox", id: "acReg", checked: ag.register || undefined });
    const agBox = ag.ready
      ? h("label", { class: "card row", id: "acAgentBox", for: "acAgent", style: "gap:8px;cursor:pointer;margin:8px 0;padding:10px;align-items:flex-start" }, agChk, h("span", {}, h("b", {}, "🤖 الوكيل الذكي يكمّل التقديم بنفسه"), h("div", { class: "hint", style: "margin:2px 0 0" }, "اللي ما يقدر السكربت يكمله (LinkedIn بأسئلة إضافية، مواقع الجهات) يكمله الوكيل بدل ما ينتظرك. يطلب صلاحية «كل المواقع» الحين مرة وحدة. ما يسجّل دخول ولا ينشئ حساب ولا يكتب كلمات مرور: إذا احتاج منك شي يجيك إشعار. اللي ما يعرف جوابه من بياناتك ينحفظ في «طلباتي» بدون ما يوقف الشغل. ملاحظة: LinkedIn يمنع الأتمتة في شروطه.")))
      : AUTO.aiNotice(ag, { id: "acAgentMissing", openId: "acOpenAi", onFixed: async () => { close(); await retry?.(); } });
    const go = h("button", { class: "btn p", id: "acGo", disabled: true }, onDone?.isSummary ? "أوافق واحفظ" : "أوافق وابدأ");
    const upd = () => { go.disabled = !agree.checked; };
    agree.addEventListener("change", upd);
    const body = h("div", { id: "autoConsent" },
      h("p", { style: "margin-top:0" }, "الأتمتة تبحث وتقدّم وتراسل المسؤولين نيابةً عنك. ", h("b", {}, "تسجيل الدخول وكلمات المرور والرموز والكابتشا والموافقة على شروط المواقع تبقى منك أنت دائماً"), " — إذا احتاج موقع شي منها يجيك إشعار وينتظرك (وإنشاء الحساب: الوكيل يجهّزه لك فقط لو فعّلت الخيار تحت)."),
      h("div", { class: "card", style: "margin:8px 0;padding:10px" }, h("b", {}, "كيف تبي تشتغل «الأتمتة الكاملة»؟"), h("div", { style: "margin-top:6px" }, AUTO.modeToggle(c.runMode, { id: "acRunMode" }), AUTO.controlToggle(c.control, { id: "acControl" }))),
      h("div", { class: "card", style: "margin:8px 0;padding:10px" }, h("b", {}, "إيميل المسؤولين"), rad("acEm", "direct", em, "ترسل تلقائياً بفاصل بين الرسائل — بدون أي تدخل منك (موصى به)", (v) => (em = v)), rad("acEm", "review", em, "أراجع كل رسالة قبل ما تنرسل (تفتح لك نافذة لكل رسالة)", (v) => (em = v))),
      h("div", { class: "card", style: "margin:8px 0;padding:10px" }, h("b", {}, "رسائل LinkedIn للمسؤولين"), rad("acLi", "auto", lm, "ترسل تلقائياً بفاصل بين الرسائل (موصى به)", (v) => (lm = v)), rad("acLi", "review", lm, "أراجع كل رسالة وأضغط «إرسال» بنفسي", (v) => (lm = v)), h("div", { class: "hint", style: "margin:4px 0 0" }, "⚠ LinkedIn يمنع الأتمتة في شروطه وقد يقيّد الحساب — الحد اليومي والفاصل يقلّلون الخطر.")),
      AUTO.orderBox(c, { id: "acOrder" }),
      agBox,
      ag.ready ? AUTO.registerRow(regChk, "acReg") : null,
      h("label", { class: "row", for: "acAgree", style: "gap:8px;cursor:pointer;margin:8px 0" }, agree, h("b", {}, "فاهم إن الأداة تعبّي الطلبات وتقدّم عني")),
      h("div", { class: "row space", style: "margin-top:10px" }, go, h("button", { class: "btn", onclick: () => close() }, "إلغاء")));
    go.addEventListener("click", async () => {
      let agentOk = false;
      if (ag.ready && agChk.checked) { try { agentOk = await HA.ext.permissions.request({ origins: ["*://*/*"] }); } catch { agentOk = false; } if (!agentOk) UI.toast("ما أعطيت صلاحية «كل المواقع» — الوكيل الذكي ما راح يكمّل التقديم (باقي الأتمتة تشتغل)", 7000); }
      await HA.store.patch("settings", (s) => { s.auto = { ...(s.auto || {}), consent: true, consentAt: Date.now() }; s.outreach = HA.outreach.cfg(s.outreach); s.outreach.email.mode = em; s.outreach.li.mode = lm; if (agentOk) s.agent = { ...(s.agent || {}), enabled: true, mode: "auto", askMode: false, register: regChk.checked }; return s; }, {});
      close(); await onDone?.();
    });
    const close = UI.modal("موافقة الأتمتة", body); upd();
  };

  /* one entry point for both buttons: check → (consent) → start → show what is missing */
  AUTO.agentOffer = (info, then) => {
    const reg = h("input", { type: "checkbox", id: "aoReg" }), skip = h("input", { type: "checkbox", id: "aoSkip" });
    const body = h("div", { id: "autoAgentOffer" },
      h("p", { style: "margin-top:0" }, "مفتاح الذكاء الاصطناعي جاهز. فعّل ", h("b", {}, "الوكيل الذكي"), " عشان يتحكم بالمتصفح بنفسه ويكمّل التقديم في المواقع اللي ما يقدر السكربت يكمّلها (LinkedIn بأسئلة إضافية، مواقع الشركات) — موقع بعد موقع وأنت ما تسوي شي. اللي يقدر عليه السكربت يخلص بدون الوكيل وبسرعة."),
      AUTO.registerRow(reg, "aoReg"),
      h("label", { class: "row", for: "aoSkip", style: "gap:6px;cursor:pointer;margin:6px 0" }, skip, h("span", { class: "hint" }, "لا تسألني مرة ثانية")),
      h("div", { class: "row space", style: "margin-top:10px" },
        h("button", { class: "btn", id: "aoNo", onclick: async () => { if (skip.checked) await HA.store.patch("settings", (s) => { s.auto = { ...(s.auto || {}), agentSkip: true }; return s; }, {}); close(); await then(); } }, "ابدأ بدونه"),
        h("button", { class: "btn p", id: "aoYes", onclick: async () => {
          let ok = false; try { ok = await HA.ext.permissions.request({ origins: ["*://*/*"] }); } catch { ok = false; }
          if (!ok) { UI.toast("ما أعطيت صلاحية «كل المواقع» — نكمّل بدون الوكيل", 6000); close(); return then(); }
          await HA.store.patch("settings", (s) => { s.agent = { ...(s.agent || {}), enabled: true, mode: "auto", askMode: false, register: reg.checked }; return s; }, {});
          close(); await then();
        } }, "فعّل الوكيل وابدأ")));
    const close = UI.modal("الوكيل الذكي", body);
  };

  AUTO.start = async (mode, { onChange, direct } = {}) => {
    let r; try { r = await send({ type: "auto:check", mode }); } catch (e) { return UI.toast(e.message, 6000); }
    const offerAgent = async () => {
      const ag = r.plan?.agent || {}; const st = await HA.store.get("settings", {});
      if (r.cfg?.consent && ag.ready && !(ag.on && ag.perm) && !st.auto?.agentSkip) return AUTO.agentOffer(ag, go);
      return go();
    };
    const go = async () => {
      let st; try { st = await send({ type: "auto:start", mode }); } catch (e) { return UI.toast(e.message, 6000); }
      if (st.started) UI.toast(mode === "all" ? "بدأنا — الأتمتة شغّالة (بحث ← تقديم ← مراسلة)" : "بدأنا التقديم التلقائي على اللي حدّدته", 4000);
      else showNeeds(st);
      onChange?.();
    };
    const showNeeds = (x) => {
      const rest = (x.needs || []).filter((n) => n.id !== "consent");
      if (rest.length) { const close = UI.modal("قبل ما نبدأ", h("div", { id: "autoNeeds" }, h("ul", { class: "tips" }, rest.map((n) => h("li", {}, n.text))), h("div", { class: "row", style: "margin-top:10px" }, h("button", { class: "btn p", onclick: () => { close(); HA.ext.runtime.sendMessage({ type: "app:open", hash: rest.some((n) => n.id === "profile" || n.id === "platforms") ? "welcome" : rest.some((n) => n.id === "name") ? "cv" : "jobs" }); } }, "افتح البرنامج"), h("button", { class: "btn", onclick: () => close() }, "تمام")))); return; }
      if ((x.needs || []).some((n) => n.id === "consent")) return AUTO.consentModal(x, () => AUTO.start(mode, { onChange, direct: true }), () => AUTO.start(mode, { onChange }));
    };
    /* consent saved → the summary of the last choices: nothing starts before «▶ ابدأ الأتمتة» */
    const summary = async () => {
      let x = r; try { x = await send({ type: "auto:check", mode }); } catch { /* */ }
      const c = x.cfg || {}, modes = x.modes || {};
      AUTO.summary(mode === "all" ? "الأتمتة الكاملة" : "التقديم التلقائي", AUTO.fullLines(c, modes), { onStart: () => (x.ready ? offerAgent() : showNeeds(x)), onEdit: () => AUTO.consentModal(x, summary, () => AUTO.start(mode, { onChange })) });
    };
    summary.isSummary = true;
    if (r.ready) return direct ? offerAgent() : summary();      // right after the confirmation box (first time) it starts — the summary page is for the next times
    showNeeds(r);
  };

  /* the live status card (phase, last lines, the 10-second notice with buttons, stop / undo) */
  AUTO.card = ({ noStop } = {}) => {
    const root = h("div", { id: "autoCard", hidden: true, style: "margin:0" });
    let tick = null, st = null;
    const stop = async () => { try { await send({ type: "auto:stop" }); await send({ type: "apply:stop" }).catch(() => {}); await send({ type: "outreach:stop" }).catch(() => {}); } catch (e) { UI.toast(e.message, 5000); } };
    const draw = () => {
      clearInterval(tick); tick = null;
      if (!st) { root.hidden = true; return; }
      const f = st.running && st.fallback, recent = st.endedAt && Date.now() - st.endedAt < 6 * 3600e3;
      if (!st.running && !recent && !st.undo) { root.hidden = true; return; }
      root.hidden = false;
      const sec = h("b", { id: "autoSecs" }, "");
      const left = () => Math.max(0, Math.ceil((st.fallback.deadline - Date.now()) / 1000));
      root.replaceChildren(h("div", { class: "card", style: "margin:0 0 10px;padding:12px;border-color:var(--gold)" },
        h("div", { class: "row space" }, h("b", {}, (st.mode === "custom" ? "⚡ الأتمتة التفصيلية — " : "⚡ الأتمتة الكاملة — ") + (PHASE[st.phase] || st.phase)), st.running && !noStop ? h("button", { class: "btn sm danger", id: "autoStop", onclick: stop }, st.mode === "custom" ? "إيقاف التفصيلية" : "إيقاف الكاملة") : null),
        f && f.ask ? h("div", { class: "warn", id: "autoFb", style: "margin:8px 0" }, h("div", {}, "ما لقينا وظائف في تخصصك. ", h("b", {}, f.text), "؟ لو ما اخترت خلال ", sec, " ثانية نتخطاها."),
          h("div", { class: "row", style: "gap:8px;margin-top:6px" }, h("button", { class: "btn sm p", id: "autoNow", onclick: () => send({ type: "auto:fallback", decision: "now" }) }, "نعم، قدّم عليها"), h("button", { class: "btn sm", id: "autoCancel", onclick: () => send({ type: "auto:fallback", decision: "cancel" }) }, "لا"))) :
        f ? h("div", { class: "warn", id: "autoFb", style: "margin:8px 0" }, h("div", {}, f.id === "sites:on" ? "" : "ما طلعت وظائف تطابق هدفك. ", h("b", {}, f.text), " بعد ", sec, " ثواني."),
          h("div", { class: "row", style: "gap:8px;margin-top:6px" }, h("button", { class: "btn sm p", id: "autoNow", onclick: () => send({ type: "auto:fallback", decision: "now" }) }, "طبّق الآن"), h("button", { class: "btn sm", id: "autoCancel", onclick: () => send({ type: "auto:fallback", decision: "cancel" }) }, f.id === "sites:on" ? "لا، خلّها مطفّاة" : "لا، ما أبي توسيع"))) : null,
        h("div", { class: "hint", id: "autoMsg", style: "margin:6px 0 0" }, st.msg || ""),
        h("ul", { class: "activity", id: "autoLog" }, (st.log || []).slice(-12).reverse().map(logRow)),
        st.screen && (st.screen.skips?.length || st.screen.picks?.length) ? h("details", { id: "autoScreen", style: "margin-top:6px" }, h("summary", { class: "hint", style: "cursor:pointer" }, `كيف انتقينا: ${st.screen.kept} اخترناها${st.screen.skipped ? ` • ${st.screen.skipped} تخطّيناها` : ""}`),
          h("ul", { class: "hint", style: "margin:4px 0 0;padding-inline-start:18px" }, [...(st.screen.skips || []).map((x) => h("li", {}, "⏭ " + x.title + " — " + x.why)), ...(st.screen.picks || []).slice(0, 6).map((x) => h("li", {}, "✔ " + x.title + " — " + x.why))])) : null,
        st.agent?.why === "key" ? h("div", { class: "warn", id: "autoAgentKey", style: "margin-top:6px" }, `🤖 ${st.agent.waiting} وظيفة تنتظر الوكيل الذكي — أضف مفتاح Claude (أو Gemini / ChatGPT) من الإعدادات ليكمّلها بنفسه.`) : null,
        st.undo?.goals ? h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "btn sm", id: "autoUndo", onclick: async (e) => { await UI.busy(e.target, async () => { try { await send({ type: "auto:undo" }); UI.toast("رجّعنا هدفك الأصلي"); } catch (er) { UI.toast(er.message, 5000); } }); } }, "↩ رجّع هدفي الأصلي")) : null));
      if (f) { const upd = () => { const s = root.querySelector("#autoSecs"); if (s) s.textContent = String(left()); }; upd(); tick = setInterval(upd, 250); }
    };
    const load = async () => { try { st = (await send({ type: "auto:state" })).state; } catch { st = null; } draw(); };
    ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c.autoState) { st = c.autoState.newValue || null; draw(); } });
    load();
    return root;
  };
})(globalThis);
