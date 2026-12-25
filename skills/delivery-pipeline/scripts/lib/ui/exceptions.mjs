// The rules of an exception in a project layer. An exception hides a row from a count, so
// it must say why: a reason of 24 characters or more, not a stock phrase, not used twice.
const BOILERPLATE = /^\W*(this is |it is |it's )?(by design|intentional(ly)?|as designed|as intended|looks (better|good|fine)|not a (bug|finding|problem)|false positive|expected( behaviou?r)?|deliberate(ly)?)\W*$/i;
const isText = (value) => typeof value === 'string' && value.trim() !== '';

// allowText: a plain text entry is an exception with no reason, as ui-audit accepts.
export function checkExceptions(given, bad, { allowText = false } = {}) {
  const kept = [];
  if (!Array.isArray(given)) { bad('exceptions must be a list'); return kept; }
  const shape = allowText ? 'text or {"match", "reason"}' : '{"match", "reason"}';
  const reasons = new Set();
  given.forEach((entry, i) => {
    if (allowText && isText(entry)) return kept.push({ match: entry, reason: null });
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry) || !isText(entry.match)) return bad(`exceptions[${i}] must be ${shape}`);
    const reason = isText(entry.reason) ? entry.reason.trim() : '';
    if (reason.length < 24) bad(`exceptions[${i}]: the reason must say why, in 24 characters or more`);
    else if (BOILERPLATE.test(reason)) bad(`exceptions[${i}]: "${reason}" is not a reason — say what is true of this element`);
    else if (reasons.has(reason.toLowerCase())) bad(`exceptions[${i}]: the reason repeats another exception`);
    reasons.add(reason.toLowerCase());
    kept.push({ match: entry.match, reason });
  });
  return kept;
}
