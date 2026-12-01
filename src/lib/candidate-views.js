// How the candidate is shown to the model in each task. Shared by the extension (claude.js)
// and the training scripts (training/augment.mjs), so synthetic examples match real prompts exactly.

const clip = (s, n) => (s && s.length > n ? `${s.slice(0, n)}…` : s || '');

// For judging fit: career facts only (no address, salaries or contact details).
export function compactCandidate(profile, searchProfile) {
  const p = profile || {};
  const sp = searchProfile || {};
  return {
    headline: p.headline,
    summary: clip(p.summary, 400),
    nationality: p.nationality,
    city: p.nationalAddress?.city,
    experience: (p.experience || []).map((e) => ({
      title: e.title, company: e.company, start: e.start, end: e.end,
      bullets: (e.bullets || []).slice(0, 4).map((b) => clip(b, 180)),
    })),
    education: (p.education || []).map((e) => `${e.degree} ${e.field} — ${e.institution} ${e.graduationYear}`.trim()),
    certifications: (p.certifications || []).map((c) => c.name),
    skills: p.skills,
    languages: p.languages,
    search: {
      titles: sp.targetTitlesEn, seniority: sp.seniority, cities: sp.cities, remoteOk: sp.remoteOk, excludeTerms: sp.excludeTerms,
      ...(sp.ignoreYears ? { ignoreYearsOfExperience: true } : {}),
    },
  };
}

// For filling forms: every fact a form may ask, without long experience bullets.
export function formProfile(profile, searchProfile) {
  const p = profile || {};
  return {
    ...p,
    summary: clip(p.summary, 300),
    experience: (p.experience || []).map(({ bullets, ...e }) => ({ ...e, bullets: (bullets || []).slice(0, 2).map((b) => clip(b, 140)) })),
    search: { titles: searchProfile?.targetTitlesEn, cities: searchProfile?.cities, remoteOk: searchProfile?.remoteOk },
  };
}

// For screening result titles: just enough to tell near from far.
export function screenBrief(profile, searchProfile) {
  return {
    headline: profile.headline,
    recentTitles: (profile.experience || []).slice(0, 3).map((e) => e.title),
    education: (profile.education || []).map((e) => `${e.degree} ${e.field}`),
    skills: (profile.skills || []).slice(0, 15),
    searchProfile,
  };
}

// Which view each trainable task uses ("full" = the whole profile).
export const TASK_VIEW = {
  analyzeJob: 'compact',
  screenTitles: 'brief',
  tailorResume: 'full',
  generateSearchProfile: 'full',
  planFormFill: 'form',
  applyStep: 'form',
};

export function renderView(view, profile, searchProfile) {
  if (view === 'compact') return compactCandidate(profile, searchProfile);
  if (view === 'brief') return screenBrief(profile, searchProfile);
  if (view === 'form') return formProfile(profile, searchProfile);
  return profile;
}

export const CANDIDATE_SLOT = '{{CANDIDATE}}';

/**
 * Prompt -> template with the candidate JSON replaced by CANDIDATE_SLOT (null if not found).
 * Matches the exact wrappers claude.js uses: <candidate>…</candidate>, <profile>…</profile>, "Profile (JSON):\n…".
 */
export function toTemplate(prompt) {
  const wrapped = /(<(candidate|profile)>\n?)(\{[\s\S]*?\})(\n?<\/\2>)/;
  if (wrapped.test(prompt)) return prompt.replace(wrapped, `$1${CANDIDATE_SLOT}$4`);
  const lead = /^(Profile \(JSON\):\n)\{[\s\S]*\}$/;
  if (lead.test(prompt)) return prompt.replace(lead, `$1${CANDIDATE_SLOT}`);
  return null;
}
