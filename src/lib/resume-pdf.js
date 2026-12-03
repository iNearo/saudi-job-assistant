// One-page ATS resume with jsPDF: single column, text only, standard font,
// no tables/images/columns, clickable LinkedIn and email links.
import { jsPDF } from 'jspdf';

const PAGE = { w: 595.28, h: 841.89 }; // A4 in points
const MARGIN = 42;
const WIDTH = PAGE.w - MARGIN * 2;

// Try progressively tighter layouts until everything fits on one page.
const LAYOUTS = [
  { base: 10.5, name: 18, gap: 10, maxBullets: Infinity },
  { base: 10, name: 17, gap: 8, maxBullets: Infinity },
  { base: 9.5, name: 16, gap: 7, maxBullets: 4 },
  { base: 9, name: 16, gap: 6, maxBullets: 3 },
  { base: 9, name: 15, gap: 5, maxBullets: 2 },
];

function render(resume, layout, { dryRun }) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const lh = layout.base * 1.3;
  let y = MARGIN;

  const font = (style, size) => { doc.setFont('helvetica', style); doc.setFontSize(size); };
  const write = (text, { style = 'normal', size = layout.base, indent = 0 } = {}) => {
    if (!text) return;
    font(style, size);
    const lines = doc.splitTextToSize(text, WIDTH - indent);
    for (const line of lines) {
      y += size * 1.3;
      if (!dryRun) doc.text(line, MARGIN + indent, y);
    }
  };
  const section = (title) => {
    y += layout.gap;
    write(title.toUpperCase(), { style: 'bold', size: layout.base + 1 });
    y += 3;
    if (!dryRun) { doc.setLineWidth(0.6); doc.line(MARGIN, y, PAGE.w - MARGIN, y); }
    y += 1;
  };
  const bullets = (items) => {
    for (const b of items.slice(0, layout.maxBullets)) {
      font('normal', layout.base);
      const lines = doc.splitTextToSize(b, WIDTH - 12);
      lines.forEach((line, i) => {
        y += lh;
        if (!dryRun) {
          if (i === 0) doc.text('-', MARGIN + 2, y);
          doc.text(line, MARGIN + 12, y);
        }
      });
    }
  };

  // ---- header ----
  write(resume.name, { style: 'bold', size: layout.name });
  write(resume.headline, { size: layout.base + 1 });

  // LinkedIn share links carry tracking (?utm_source=...): keep just the profile address.
  const cleanLink = (u) => {
    try {
      const x = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`);
      return `https://${x.host}${x.pathname}`.replace(/\/$/, '');
    } catch { return u; }
  };
  // contact line: plain parts + clickable email/LinkedIn
  const c = resume.contact;
  const parts = [
    c.phone && { text: c.phone },
    c.email && { text: c.email, url: `mailto:${c.email}` },
    c.city && { text: c.city },
    c.linkedin && { text: 'LinkedIn', url: cleanLink(c.linkedin) }, // a short clickable word, not the long address
  ].filter(Boolean);
  if (parts.length) {
    font('normal', layout.base);
    y += lh;
    let x = MARGIN;
    const sep = '  |  ';
    parts.forEach((p, i) => {
      if (i > 0) {
        if (!dryRun) doc.text(sep, x, y);
        x += doc.getTextWidth(sep);
      }
      const w = doc.getTextWidth(p.text);
      if (x + w > PAGE.w - MARGIN) { y += lh; x = MARGIN; }
      if (!dryRun) {
        if (p.url) doc.textWithLink(p.text, x, y, { url: p.url });
        else doc.text(p.text, x, y);
      }
      x += w;
    });
  }

  // ---- body ----
  if (resume.summary) { section('Summary'); write(resume.summary); }
  if (resume.skills.length) { section('Skills'); write(resume.skills.join(', ')); }

  if (resume.experience.length) {
    section('Experience');
    resume.experience.forEach((e, i) => {
      if (i > 0) y += layout.gap / 2;
      write([e.title, e.company].filter(Boolean).join(' - '), { style: 'bold' });
      write([e.location, e.dates].filter(Boolean).join('  |  '));
      bullets(e.bullets);
    });
  }

  if (resume.education.length) {
    section('Education');
    resume.education.forEach((e) => {
      write(e.degree, { style: 'bold' });
      write([e.institution, e.year, e.gpa && `GPA: ${e.gpa}`].filter(Boolean).join('  |  '));
    });
  }

  if (resume.certifications.length) {
    section('Certifications');
    bullets(resume.certifications.map((c2) => [c2.name, c2.issuer, c2.year].filter(Boolean).join(' - ')));
  }

  if (resume.languages.length) { section('Languages'); write(resume.languages.join(', ')); }

  return { doc, height: y + MARGIN };
}

export function buildResumePdf(resume, { title } = {}) {
  let chosen = LAYOUTS[LAYOUTS.length - 1];
  for (const layout of LAYOUTS) {
    if (render(resume, layout, { dryRun: true }).height <= PAGE.h) { chosen = layout; break; }
  }
  const { doc, height } = render(resume, chosen, { dryRun: false });
  doc.setProperties({ title: title || `${resume.name} - Resume`, author: resume.name, subject: 'Resume' });
  return { doc, overflow: height > PAGE.h };
}

export function resumeFileName(resume, job) {
  const safe = (s) => (s || '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return [safe(resume.name) || 'Resume', safe(job?.company), 'CV'].filter(Boolean).join('_') + '.pdf';
}
