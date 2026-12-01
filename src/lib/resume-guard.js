// Turns Claude's tailored output into the final resume, enforcing honesty in code:
// - experience/education/certification facts (dates, years, GPA) come from the profile
// - skills not traceable to the profile are removed and reported
// - only Latin-1 text reaches the PDF (standard PDF fonts can't draw Arabic)

const isLatin = (s) => !/[^\u0000-ɏ -⁯]/.test(s || '');
const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9+#]/g, '');

const SMART = { '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '•': '-', '…': '...', ' ': ' ' };

function toLatin1(s, dropped) {
  const out = String(s || '').replace(/[‘’“”–—•… ]/g, (c) => SMART[c]);
  // eslint-disable-next-line no-control-regex
  const clean = out.replace(/[^\u0000-ÿ]/g, '');
  if (clean !== out) dropped.count++;
  return clean.replace(/\s{2,}/g, ' ').trim();
}

// Prefer the profile's own value when it's already English; else the model's translation.
const pick = (profileVal, translated) => (profileVal && isLatin(profileVal) ? profileVal : translated || profileVal || '');

function dateRange(start, end) {
  if (start && start === end) return start;
  return [start, end].filter(Boolean).join(' - ');
}

export function buildResume(profile, tailored, analysis) {
  const warnings = [];
  const dropped = { count: 0 };
  const L = (s) => toLatin1(s, dropped);

  // ---- skills: must trace back to the profile ----
  const profileSkills = profile.skills || [];
  const latinSkills = profileSkills.filter(isLatin).map(norm).filter(Boolean);
  const hasNonLatinSkills = profileSkills.some((s) => !isLatin(s));
  const profileText = norm(JSON.stringify(profile));
  const removed = [];
  const translated = [];
  const skills = [];
  for (const raw of tailored.skills || []) {
    const n = norm(raw);
    if (!n) continue;
    const matches = latinSkills.some((p) => p === n || (Math.min(p.length, n.length) >= 3 && (p.includes(n) || n.includes(p))))
      || (n.length >= 4 && profileText.includes(n));
    if (matches) skills.push(L(raw));
    else if (hasNonLatinSkills) { skills.push(L(raw)); translated.push(raw); }
    else removed.push(raw);
  }
  if (removed.length) warnings.push(`حذفنا مهارات مو موجودة في ملفك: ${removed.join('، ')}`);
  if (translated.length) warnings.push(`مهارات مترجمة من ملفك العربي — تأكد إنها صحيحة: ${translated.join('، ')}`);

  // ---- experience: facts from the profile by sourceIndex ----
  const seen = new Set();
  const experience = [];
  for (const t of tailored.experience || []) {
    const src = profile.experience?.[t.sourceIndex];
    if (!src || seen.has(t.sourceIndex)) continue;
    seen.add(t.sourceIndex);
    experience.push({
      title: L(pick(src.title, t.titleEn)),
      company: L(pick(src.company, t.companyEn)),
      location: L(pick(src.location, t.locationEn)),
      dates: L(dateRange(src.start, src.end)),
      bullets: (t.bullets || []).map(L).filter(Boolean),
      order: t.sourceIndex,
    });
  }
  experience.sort((a, b) => a.order - b.order); // keep the profile's (most-recent-first) order
  const missingExp = (profile.experience || []).length - experience.length;
  if (missingExp > 0) warnings.push(`${missingExp} خبرة من ملفك ما انضافت — راجع السيرة.`);

  // ---- education & certifications ----
  const education = [];
  for (const t of tailored.education || []) {
    const src = profile.education?.[t.sourceIndex];
    if (!src) continue;
    education.push({
      degree: L([pick(src.degree, t.degreeEn), pick(src.field, t.fieldEn)].filter(Boolean).join(', ')),
      institution: L(pick(src.institution, t.institutionEn)),
      year: L(src.graduationYear),
      gpa: L(src.gpa),
    });
  }
  const certifications = [];
  for (const t of tailored.certifications || []) {
    const src = profile.certifications?.[t.sourceIndex];
    if (!src) continue;
    certifications.push({
      name: L(pick(src.name, t.nameEn)),
      issuer: L(pick(src.issuer, t.issuerEn)),
      year: L(src.year),
    });
  }

  const resume = {
    name: L(pick(profile.fullNameEn, tailored.nameEn)),
    headline: L(tailored.headline),
    contact: {
      email: L(profile.email),
      phone: L(profile.phone),
      city: L(tailored.cityEn),
      linkedin: L(profile.linkedinUrl),
    },
    summary: L(tailored.summary),
    skills,
    experience,
    education,
    certifications,
    languages: (tailored.languagesEn || []).map(L).filter(Boolean),
  };

  if (dropped.count) warnings.push('شلنا حروف غير إنجليزية من السيرة (الخط ما يدعم العربي). تأكد إن ما نقص شي مهم.');
  if (!resume.contact.linkedin) warnings.push('ما عندك رابط LinkedIn في ملفك — أضفه من الإعدادات.');

  // ---- keyword coverage (job keywords that made it in, honestly) ----
  const fullText = norm(JSON.stringify(resume));
  const keywords = analysis.keywords || [];
  const matched = keywords.filter((k) => norm(k) && fullText.includes(norm(k)));
  const missing = keywords.filter((k) => !matched.includes(k));

  return { resume, warnings, coverage: { matched, missing, total: keywords.length } };
}
