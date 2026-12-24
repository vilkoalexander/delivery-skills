// usage: render.mjs <dir>   writes <dir>/report.html and <dir>/report.md from template.html and <dir>/findings.json
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: render.mjs <dir>');
  process.exit(2);
}
const source = join(dir, 'findings.json');
if (!existsSync(source)) {
  console.error(`RENDER: no findings.json in ${dir} — run findings.mjs build first`);
  process.exit(2);
}
const data = JSON.parse(readFileSync(source, 'utf8'));

const where = (o) => `${o.screen} / ${o.state} · ${o.role} · ${o.width == null ? 'all widths' : `${o.width} px`}`;
const item = (f) => [
  `### ${f.id} · ${f.severity} · ${f.category}${f.principle ? ` (${f.principle})` : ''} · ${f.symptom}`,
  `- where: ${where(f)}${f.occurrences ? `, ${f.occurrences.length} places: ${[...new Set(f.occurrences.map((o) => `${o.screen} / ${o.state}`))].join('; ')}` : ''}`,
  ...(f.consequence ? [`- why: ${f.consequence}`] : []),
  ...(f.proposal ? [`- change: ${f.proposal}`] : []),
  ...(f.source ? [`- source: ${f.source}`] : []),
  `- cause: ${f.rootCause}`,
  `- basis: ${f.basis ?? 'reproduced'}`,
  ...(f.repro?.length ? [`- repro: ${f.repro.join(' > ')}`] : []),
  ...(f.evidence?.length ? [`- evidence: ${f.evidence.join(', ')}`] : []),
].join('\n');
const SECTIONS = [['defects', 'Defects'], ['design', 'Design review: opinions, not defects'], ['judged', 'Seen on a screenshot, not verified in the app']];
const brief = [
  '# UI audit findings',
  '',
  'Ranked, worst first. One entry is one defect with one cause; fix the cause, not each place.',
  ...Object.entries(data.coverage ?? {}).map(([role, c]) => `Coverage, ${role}: ${c.ok + c.walked} of ${c.total} states looked at.`),
  ...(data.notCovered?.length ? [`Not covered: ${data.notCovered.join('; ')}.`] : []),
  ...(data.before ? [`Since ${data.before.name}: ${data.before.fixed.length} fixed, ${data.before.still} still there, ${data.before.added} new.`] : []),
  ...SECTIONS.flatMap(([section, title]) => {
    const list = (data.groups ?? []).filter((g) => g.section === section).flatMap((g) => g.findings);
    return list.length ? ['', `## ${title}`, '', list.map(item).join('\n\n')] : [];
  }),
  '',
].join('\n');
writeFileSync(join(dir, 'report.md'), brief);

const escapes = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' };
const json = JSON.stringify({ ...data, brief }).replace(/[<>&\u2028\u2029]/g, (c) => escapes[c]);
const template = readFileSync(join(import.meta.dirname, '../template.html'), 'utf8');
writeFileSync(join(dir, 'report.html'), template.replace('__FINDINGS__', () => json));

const OWN = ['capture', 'census', 'crawl', 'walk', 'state', 'findings.json', 'consistency.json', 'components.json', 'standards.json', 'report.html', 'report.md'];
const extra = readdirSync(dir).filter((name) => !OWN.includes(name) && !name.startsWith('.'));
console.log(`REPORT: ${join(dir, 'report.html')} — for a person`);
console.log(`BRIEF: ${join(dir, 'report.md')} — the same findings for an agent that plans the fixes`);
if (extra.length) console.log(`EXTRA: ${extra.join(', ')} — no script of the audit wrote these`);
