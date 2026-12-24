// usage: consistency.mjs --out <dir> [--width W]
// Builds <dir>/consistency.json from the census of each captured state: for each element type, each
// look, how often it is seen and on which screens. Reads capture/capture.jsonl and census/*.jsonl.
// No browser. <dir>/standards.json, written by the audit, names the look to keep for a type.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CENSUS_TYPES } from './checks.mjs';

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const out = flag('--out');
const fail = (message, code = 2) => { console.error(message); process.exit(code); };
if (!out) fail('usage: consistency.mjs --out <dir> [--width W]');

const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n').flatMap((l) => {
  try { return l ? [JSON.parse(l)] : []; } catch { return []; }
});
const extra = existsSync(join(out, 'census')) ? readdirSync(join(out, 'census')).filter((f) => f.endsWith('.jsonl')).sort() : [];
const latest = new Map();
for (const row of [...lines(join(out, 'capture/capture.jsonl')), ...extra.flatMap((f) => lines(join(out, 'census', f)))]) {
  if (Array.isArray(row?.census) && row.screen && row.state) latest.set([row.screen, row.state, row.role, row.width].join('\n'), row);
}
const rows = [...latest.values()];
if (!rows.length) fail(`CONSISTENCY: no census rows in ${out} — capture again, or put rows in census/*.jsonl`, 1);

const width = flag('--width') ? Number(flag('--width')) : Math.max(...rows.map((r) => r.width ?? 0));
const role = rows.find((r) => r.width === width)?.role;
const used = rows.filter((r) => r.width === width && r.role === role);
if (!used.length) fail(`CONSISTENCY: no census rows at ${width} px`, 1);

const standardsFile = join(out, 'standards.json');
let standards = [];
if (existsSync(standardsFile)) {
  try { standards = JSON.parse(readFileSync(standardsFile, 'utf8')); } catch { fail('CONSISTENCY: standards.json does not parse'); }
  const bad = Array.isArray(standards) ? standards.findIndex((s) => !CENSUS_TYPES.includes(s?.type) || !s.standard || !s.why) : 0;
  if (bad >= 0) fail(`CONSISTENCY: standards.json item ${bad} needs type ${CENSUS_TYPES.join('|')}, standard, why`);
}

const elements = CENSUS_TYPES.map((type) => {
  const variants = new Map();
  for (const row of used) {
    for (const item of row.census.filter((i) => i.type === type)) {
      const key = `${item.sig}\n${item.source}`;
      const v = variants.get(key) ?? { sig: item.sig, source: item.source, count: 0, screens: new Set(), example: item.text ?? '' };
      v.count += item.n ?? 1;
      v.screens.add(row.screen);
      if (!v.example && item.text) v.example = item.text;
      variants.set(key, v);
    }
  }
  const list = [...variants.values()].map((v) => ({ ...v, screens: [...v.screens].sort() })).sort((a, b) => b.count - a.count || a.sig.localeCompare(b.sig));
  const sources = {};
  for (const v of list) sources[v.source] = (sources[v.source] ?? 0) + v.count;
  const chosen = standards.find((s) => s.type === type);
  return { type, looks: list.length, screens: new Set(list.flatMap((v) => v.screens)).size, sources, variants: list, ...(chosen ? { standard: chosen.standard, why: chosen.why } : {}) };
}).filter((e) => e.looks > 0);

writeFileSync(join(out, 'consistency.json'), `${JSON.stringify({ width, role, states: used.length, elements }, null, 2)}\n`);
console.log(`CONSISTENCY: ${used.length} states of ${role} at ${width} px`);
for (const e of elements) {
  const top = Object.entries(e.sources).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([s, n]) => `${s} ${n}`).join(', ');
  console.log(`  ${e.type}: ${e.looks} looks on ${e.screens} screens — ${top}${e.standard ? '' : e.looks > 1 ? '  NO STANDARD' : ''}`);
}
