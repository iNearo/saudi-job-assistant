/* The «professional recruiter» step that runs before the program applies on its own:
   every pick and every skip gets a one-line reason (shown to the person afterwards), and — only when an AI agent is set up —
   the borderline jobs get a strict second opinion against the CV. Nothing here talks to the person. */
(function (g) {
  const HA = g.HA || (g.HA = {});
  const DAY = 864e5, SECOND_OPINION_CAP = 12;
  const trName = (id) => (HA.TRACKS || []).find((t) => t.id === id)?.ar || id;
  const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

  /* why a job was picked, from what we already know about it (no AI) */
  function explain(j) {
    const bits = [];
    if (j.score != null) bits.push(`ملاءمة ${j.score}/10`);
    const tr = (j.tracks || []).map(trName)[0]; if (tr) bits.push(`مسار ${tr}`);
    const loc = clip(String(j.location || "").split(/[,،|]/)[0], 30); if (loc) bits.push(loc);
    return bits.join(" • ");
  }

  /* one strict second opinion — the same reviewer the search uses (HA.ai.reviewJob). Returns {fit, reason} or null (AI not ready / failed → the rules' decision stands) */
  async function aiFit(j, ctx) {
    const cfg = await HA.ai.cfg(); if (!HA.ai.usable(cfg)) return null;
    try { const r = await HA.ai.reviewJob({ job: j, goals: ctx.goals || {}, cvText: ctx.cv?.text, rules: j }); return r ? { fit: r.fit, reason: clip(r.reason, 160) } : null; } catch { return null; }
  }

  /* the order the jobs are applied in: his own field first, then close fields, then jobs open to any degree, temporary ones last */
  const TIER = { field: 0, related: 1, general: 2, temporary: 3 };
  const TIER_AR = { field: "تخصصك", related: "قريب من تخصصك", general: "مفتوحة لأي تخصص", temporary: "مؤقتة" };
  const BATCH = 30;

  /* jobs: eligible jobs, best score first. → { keep:[{id,why}], skip:[{id,title,why}] }.
     1) the rules (a job outside his field that is not an «open to anyone» job is dropped at once),
     2) ONE fast AI call per ~30 jobs (when an AI agent is set up) puts every job in a tier and drops the ones that need another specialty / far more experience — a week's memory per job,
     3) the keepers are ordered by tier, then by score. Without an AI the rules' choice stands (still tier-ordered). */
  async function pick(jobs, ctx, { cap = SECOND_OPINION_CAP, ai = cap > 0 } = {}) {
    const keep = [], skip = [], note = {}, todo = []; let asked = 0;
    const fitCtx = { profile: ctx.profile, cvText: ctx.cv?.text };
    const tierRules = (j) => { const f = HA.plan?.jobFit ? HA.plan.jobFit(j, ctx.goals || {}, fitCtx) : "field"; return f === "general" ? "general" : "field"; };
    for (const j of jobs) {
      const f = HA.plan?.jobFit ? HA.plan.jobFit(j, ctx.goals || {}, fitCtx) : "field";
      if (f === "off") { skip.push({ id: j.id, title: j.title, why: "خارج تخصصك وما هي من الوظائف العامة" }); continue; }
      const memo = j.screen && Date.now() - (j.screen.at || 0) < 7 * DAY && j.screen.gv === j.gv && j.screen.tier ? j.screen : null;
      if (memo) { if (memo.tier === "off" || memo.fit < 4) skip.push({ id: j.id, title: j.title, why: memo.why || "سبق وراجعناها: ما تناسبك" }); else keep.push({ id: j.id, tier: memo.tier, why: memo.why || explain(j) }); continue; }
      todo.push(j);
    }
    const dec = new Map();
    if (ai && todo.length) {
      const cfg = await HA.ai.cfg();
      if (HA.ai.usable(cfg)) {
        const chunks = []; for (let i = 0; i < todo.length; i += BATCH) chunks.push(todo.slice(i, i + BATCH));
        const years = ctx.answers?.yearsExp;
        for (let k = 0; k < chunks.length; k += 2) {          // two calls at a time, never more
          const res = await Promise.all(chunks.slice(k, k + 2).map(async (ch) => { try { return [ch, await HA.ai.screenJobs({ jobs: ch, profile: ctx.profile, cvText: ctx.cv?.text, goals: ctx.goals, yearsExp: years })]; } catch { return [ch, null]; } }));
          for (const [ch, out] of res) if (out) { asked += ch.length; for (const r of out) dec.set(ch[r.i].id, r); }
        }
      }
    }
    for (const j of todo) {
      const r = dec.get(j.id);
      if (r) {
        note[j.id] = { fit: r.fit, tier: r.tier, why: r.why, at: Date.now(), gv: j.gv };
        if (r.tier === "off" || r.fit < 4) { skip.push({ id: j.id, title: j.title, why: r.why || "ما تناسب سيرتك" }); continue; }
        keep.push({ id: j.id, tier: r.tier, why: `${TIER_AR[r.tier] || ""} • ${explain(j)}${r.why ? " — " + r.why : ""}` }); continue;
      }
      keep.push({ id: j.id, tier: tierRules(j), why: explain(j) });
    }
    const order = new Map(jobs.map((j, i) => [j.id, i]));
    keep.sort((x, y) => (TIER[x.tier] ?? 1) - (TIER[y.tier] ?? 1) || order.get(x.id) - order.get(y.id));
    if (Object.keys(note).length || skip.length) {
      await HA.store.patch("jobs", (all) => {
        for (const [id, n] of Object.entries(note)) if (all[id]) all[id].screen = n;
        for (const sk of skip) if (all[sk.id]) all[sk.id].skip = { why: sk.why, at: Date.now() };
        return all;
      }, {});
    }
    return { keep, skip, asked };
  }

  HA.screen = { explain, aiFit, pick, CAP: SECOND_OPINION_CAP };
})(typeof globalThis !== "undefined" ? globalThis : self);
