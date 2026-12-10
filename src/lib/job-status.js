// Does a job page say it no longer takes applications? Then it's skipped without asking the model.
// A closing-date label is NOT that: "تاريخ انتهاء التقديم: 2026-12-30", "Applications closed: 30 Dec"
// and "آخر موعد لانتهاء التقديم" are open jobs with a deadline — the model judges those.

const CLOSED = /التقديم\s*(?:غير\s*(?:متاح|متوفر)|مغلق|متوقف)|(?:تم\s*)?(?:إغلاق|اغلاق|انتهاء)\s*(?:باب\s*)?التقديم|انتهى\s*(?:باب\s*)?التقديم|no longer accepting applications|applications? (?:are |is )?(?:now )?closed|this (?:job|position|posting) (?:has )?(?:expired|been filled|is no longer available)/gi;

// Right before the words: a date / deadline label ("تاريخ", "آخر موعد", "deadline", "until"...).
const DATE_LABEL_BEFORE = /(?:تاريخ|موعد|آخر|اخر|حتى|لغاية|يوم|deadline|date|until|by)\s*(?:ل|ال)?\s*$/i;
// Right after them: a date, a colon or "on / في" + a number.
const DATE_AFTER = /^\s*(?:[:：\-–]|(?:on|في|بتاريخ|يوم)\s*[\d٠-٩]|[\d٠-٩])/i;

export function applyClosed(text) {
  const t = String(text || '');
  for (const m of t.matchAll(CLOSED)) {
    const before = t.slice(Math.max(0, m.index - 20), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 20);
    if (DATE_LABEL_BEFORE.test(before) || DATE_AFTER.test(after)) continue; // a deadline, not "closed"
    return true;
  }
  return false;
}
