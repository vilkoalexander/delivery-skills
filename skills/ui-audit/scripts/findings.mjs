// usage: findings.mjs build --map <map> --out <dir> [--before <dir of an older audit>] [--app <name>]
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { flagOf, stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';
import { appOf } from './lib/app.mjs';

const here = import.meta.dirname;
const args = process.argv.slice(2);
const flag = flagOf(args);
const { app } = appOf(args);
const [mapPath, out, beforeDir] = [flag('--map'), flag('--out'), flag('--before')];
const fail = stop;
if (args[0] !== 'build' || !mapPath || !out) fail('usage: findings.mjs build --map <map> --out <dir> [--before <dir of an older audit>] [--app <name>]');

const WEIGHT = { red: 9, yellow: 3, white: 1 };
const ICON = { red: '🔴', yellow: '🟡', white: '⚪' };
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
const run = (script, ...rest) => {
  const r = spawnSync(process.execPath, [join(here, script), ...rest], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  if (r.status !== 0) process.exit(r.status ?? 2);
  return r.stdout;
};
const has = (o, keys) => o && typeof o === 'object' && keys.every((k) => o[k] != null && o[k] !== '');
const CATEGORIES = ['broken', 'forms', 'layout', 'states', 'consistency', 'text', 'a11y', 'friction', 'design'];
const PRINCIPLES = ['purpose', 'hierarchy', 'primary-action', 'grouping', 'density', 'affordance', 'feedback', 'wording', 'flow', 'defaults', 'taste'];
const BASIS = ['judged', 'reproduced'];
const isBox = (b) => Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === 'number' && n >= 0);
const isFinding = (f) => has(f, ['symptom', 'rootCause', 'screen', 'state', 'role']) && f.severity in WEIGHT && CATEGORIES.includes(f.category) && (f.width == null || typeof f.width === 'number')
  && (f.basis == null || BASIS.includes(f.basis)) && (f.box == null || isBox(f.box)) && (f.category !== 'design' || (PRINCIPLES.includes(f.principle) && has(f, ['proposal'])));
const walkList = (file, keys, valid) => {
  const list = parse(readFileSync(join(out, 'walk', file), 'utf8'));
  if (!Array.isArray(list)) fail(`FINDINGS: ${file} is not a JSON array`);
  const bad = list.findIndex((x) => !valid(x));
  if (bad >= 0) fail(`FINDINGS: ${file} item ${bad} needs ${keys}`);
  return list;
};

let layer, map, states, rows, walkedStates, walkFindings, stale = 0;
try {
  const walkDir = join(out, 'walk');
  const walkFiles = existsSync(walkDir) ? readdirSync(walkDir).filter((f) => f.endsWith('.json')) : [];
  const captureFile = join(out, 'capture/capture.jsonl');
  if (!existsSync(captureFile) && !walkFiles.length) fail(`FINDINGS: nothing to read in ${out} (no capture/capture.jsonl, no walk/*.json)`);
  layer = JSON.parse(run('layer.mjs', 'json'));
  map = JSON.parse(readFileSync(mapPath, 'utf8'));
  states = run('map.mjs', 'states', mapPath).split('\n').filter(Boolean).map(parse);
  rows = existsSync(captureFile) ? readFileSync(captureFile, 'utf8').split('\n').map(parse).filter((r) => r && typeof r === 'object') : [];
  const isStates = (f) => f.endsWith('.states.json');
  walkedStates = walkFiles.filter(isStates).flatMap((f) => walkList(f, 'screen, state, role, status', (x) => has(x, ['screen', 'state', 'role', 'status'])));
  walkFindings = walkFiles.filter((f) => !isStates(f)).flatMap((f) => walkList(f, `symptom, rootCause, screen, state, role, severity ${Object.keys(WEIGHT).join('|')}, category ${CATEGORIES.join('|')}, width a number or absent, basis ${BASIS.join('|')} or absent, box [x, y, width, height] or absent; a design finding also needs proposal and principle ${PRINCIPLES.join('|')}`, isFinding))
    .map((f) => ({ ...f, repro: f.repro ?? [], evidence: f.evidence ?? [], basis: f.category === 'design' ? 'judged' : f.basis ?? 'reproduced' }));
  const unproven = walkFindings.find((f) => f.severity === 'red' && f.basis === 'judged');
  if (unproven) fail(`FINDINGS: red finding "${unproven.symptom}" on ${unproven.screen} is only judged — reproduce it and set basis reproduced, or lower the severity`);
} catch (error) {
  fail(`FINDINGS: ${error.message.split('\n')[0]}`);
}
const component = Object.fromEntries(map.screens.map((s) => [s.id, s.component]));
const known = rows.filter((r) => r.screen in component);
stale = rows.length - known.length;
rows = known;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const digits = (text) => text.replace(/\d+/g, ':n');
const distance = (a, b) => Math.hypot(...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
const neutral = (c) => { const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v) <= 12; };
const screensOf = (pick) => {
  const seen = new Map();
  for (const r of rows) for (const k of r.styles ? pick(r.styles) : []) seen.set(k, (seen.get(k) ?? new Set()).add(r.screen));
  return seen;
};
const buttonScreens = screensOf((s) => (s.buttons ?? []).map((b) => b.sig));
const coloursOf = (s) => [...new Set([...Object.keys(s.colors ?? {}), ...(s.buttons ?? []).flatMap((b) => b.sig.split('|').slice(0, 2)).filter((c) => c.startsWith('#'))])];
const colourScreens = screensOf((s) => coloursOf(s));
const fontScreens = screensOf((s) => Object.keys(s.fonts ?? {}));
const offPalette = (c) => layer.palette.length > 0 && !neutral(c) && layer.palette.every((p) => distance(c, p) > 24);
const GEOMETRY = {
  'row-crowding': ['white', 'a row with two or more lines of text is tight against its edge or the next row', 'The rows read as one block and the user loses the line'],
  'copy-flush-under-list': ['white', 'text starts under 12 px below a list', 'The text reads as one more row of the list'],
  'note-in-row-weight': ['white', 'a note in a row has the weight of the name', 'The user cannot scan the names'],
  'small-hit-area': ['yellow', 'a control is under 32 px at phone width', 'The user taps the wrong control'],
  'text-clipped': ['white', 'text is cut with no way to read the rest', 'The user cannot read the full value'],
  'undersized-text': ['white', 'text is under 11 px', 'The user cannot read the text without zoom'],
  'heading-rhythm': ['white', 'a heading is nearer to the block before it than to its own block', 'The user reads the heading as the end of the block above'],
  'hover-shift': ['white', 'the layout moves when the pointer is over a control', 'The target moves under the pointer and the user clicks the wrong element'],
  'focus-not-visible': ['yellow', 'a control shows no change when the Tab key reaches it', 'A keyboard user cannot see which control has the focus', 'a11y'],
  'focus-hidden': ['yellow', 'a fixed or sticky element covers the control that has the focus', 'A keyboard user cannot see the control they are on', 'a11y'],
};
const mechanical = (row) => {
  const requests = row.requests ?? [];
  const source = component[row.screen] ?? null;
  const spec = states.find((s) => s.screen === row.screen && s.state === row.state && s.role === row.role);
  const make = (category, severity, rootCause, symptom, consequence, evidence = [], box) => ({
    screen: row.screen, state: row.state, role: row.role, width: row.width, category, severity, symptom, consequence,
    repro: [`open ${spec?.url ?? row.screen} (${row.screen} / ${row.state}) as ${row.role} at ${row.width}px`, ...(spec?.reach ?? []).map((step) => Object.entries(step).map((e) => e.join(' ')).join(' '))],
    evidence: [...(row.screenshot ? [`capture/${row.screenshot}`] : []), ...evidence], source, rootCause, basis: 'measured', ...(isBox(box) ? { box } : {}),
  });
  return [
    ...requests.map((r) => make('broken', r.kind === '5xx' ? 'red' : 'yellow', `${r.kind} ${digits(new URL(r.url).pathname.replace(UUID, ':id'))}`, [r.kind, r.status, r.url].filter(Boolean).join(' '), 'A request fails; data is missing or stale')),
    ...(row.console ?? []).filter((c) => c.startsWith('error') && !(requests.length && c.slice(7).startsWith('Failed to load resource'))).map((c) => make('broken', 'red', digits(c), `console ${c}`, 'The page throws an error')),
    ...(row.overflow ?? []).map((o) => make('layout', 'yellow', `${source} overflow ${o.selector}`, `overflow at ${o.selector}`, 'Content spills out of its box', [], o.box)),
    ...(row.rawKeys ?? []).map((k) => make('text', 'yellow', `${source} raw-key ${k}`, `raw i18n key ${k}`, 'The user sees a key instead of text')),
    ...(row.axe ?? []).map((a) => make('a11y', a.impact === 'critical' ? 'yellow' : 'white', `axe ${a.id}`, `axe ${a.id} (${a.impact})`, 'Assistive technology users are blocked or slowed', a.targets ?? [])),
    ...(row.standIns ?? []).map((k) => make('text', 'yellow', `${source} stand-in ${k}`, `stand-in text ${k}`, 'The user sees text that nobody wrote or a value that was never filled')),
    ...(row.geometry ?? []).filter((g) => g.rule in GEOMETRY).map((g) => make(GEOMETRY[g.rule][3] ?? 'layout', GEOMETRY[g.rule][0], `${source} ${g.rule}`, `${g.rule}: ${GEOMETRY[g.rule][1]}${g.by ? `: ${g.by}` : ''}`, GEOMETRY[g.rule][2], [`${g.sentence} at ${g.selector}`], g.box)),
    ...(row.brokenImages ?? []).map((i) => make('broken', 'yellow', `${source} image ${i}`, `broken image ${i}`, 'An image does not load')),
    ...(row.styles?.buttons ?? []).filter((b, i, all) => buttonScreens.size >= 3 && buttonScreens.get(b.sig).size === 1 && all.findIndex((x) => x.sig === b.sig) === i)
      .map((b) => make('consistency', 'white', `consistency button ${b.sig}`, `button variant ${b.sig}`, 'Buttons look different from the rest of the app', [b.selector])),
    ...coloursOf(row.styles ?? {}).filter(offPalette)
      .map((c) => make('consistency', 'white', `consistency colour ${c}`, `colour ${c} is not in the palette`, 'The page uses a colour the brand does not have')),
    ...Object.keys(row.styles?.fonts ?? {}).filter((k) => fontScreens.size >= 6 && fontScreens.get(k).size === 1)
      .map((k) => make('consistency', 'white', `consistency font ${k}`, `font size ${k} used on one screen only`, 'Text sizes differ from the rest of the app')),
  ];
};

const exceptions = (layer.exceptions ?? []).map((e) => e.toLowerCase());
const incoming = [...rows.flatMap(mechanical), ...walkFindings];
const kept = incoming.filter((f) => !exceptions.some((e) => f.symptom.toLowerCase().includes(e)));

const merged = new Map();
for (const f of kept) {
  const key = `${f.rootCause}\n${f.symptom}`;
  const at = { screen: f.screen, state: f.state, role: f.role, width: f.width };
  const known = merged.get(key);
  if (!known) merged.set(key, { ...f, occurrences: undefined, first: at });
  else {
    known.occurrences = [...(known.occurrences ?? [known.first]), at];
    if (WEIGHT[f.severity] > WEIGHT[known.severity]) known.severity = f.severity;
    if (known.basis === 'judged' && f.basis !== 'judged') known.basis = f.basis;
  }
}
const findings = [...merged.values()].map(({ first, ...f }, i) => ({ id: f.id ?? `f-${i + 1}`, ...f }));

const byCause = new Map();
for (const f of findings) byCause.set(f.rootCause, [...(byCause.get(f.rootCause) ?? []), f]);
const count = (f) => f.occurrences?.length ?? 1;
const groups = [...byCause].map(([rootCause, list]) => ({
  rootCause,
  severity: list.reduce((a, f) => (WEIGHT[f.severity] > WEIGHT[a] ? f.severity : a), 'white'),
  weight: rootCause.startsWith('consistency ') ? 1 : list.reduce((n, f) => n + WEIGHT[f.severity] * count(f), 0),
  section: list.every((f) => f.category === 'design') ? 'design' : list.every((f) => f.basis === 'judged') ? 'judged' : 'defects',
  findings: list,
})).sort((a, b) => b.weight - a.weight || WEIGHT[b.severity] - WEIGHT[a.severity] || a.rootCause.localeCompare(b.rootCause));

const proven = (walk) => Array.isArray(walk.evidence) && walk.evidence.some((e) => typeof e === 'string' && e.startsWith('walk/') && !e.includes('..') && existsSync(join(out, e)));
const coverage = {};
for (const s of states) {
  const c = (coverage[s.role] ??= { total: 0, ok: 0, walked: 0, unreached: {}, skipped: {} });
  const mine = (r) => r.screen === s.screen && r.state === s.state && r.role === s.role;
  const results = rows.filter(mine);
  const walk = walkedStates.find(mine);
  const tally = (bucket, reason) => { bucket[reason] = (bucket[reason] ?? 0) + 1; };
  c.total++;
  const byWidth = layer.viewports.map((w) => results.find((r) => r.width === w));
  if (walk?.status === 'SKIPPED') tally(c.skipped, walk.reason ?? 'unspecified');
  else if (walk && walk.status !== 'walked') tally(c.unreached, walk.reason ?? 'not walked');
  else if (byWidth.every((r) => r?.status === 'ok')) c.ok++;
  else if (walk && proven(walk)) c.walked++;
  else if (walk) tally(c.unreached, 'to walk');
  else {
    const reasons = new Map(byWidth.filter((r) => r?.status !== 'ok').map((r) => [r?.status === 'SKIPPED' ? 'skipped' : 'unreached', r?.status === 'WALK' ? 'to walk' : r?.reason ?? 'not attempted']).map(([bucket, reason]) => [`${bucket}\n${reason}`, [bucket, reason]]));
    for (const [bucket, reason] of reasons.values()) tally(c[bucket], reason);
  }
}

const excepted = incoming.length - kept.length;
const widthOf = (path) => Number(String(path).match(/@(\d+)\.\w+$/)?.[1]);
const walkedWidths = new Set([...walkFindings.map((f) => f.width), ...walkedStates.filter(proven).flatMap((w) => w.evidence.map(widthOf))]);
const unwalked = layer.viewports.filter((w) => !walkedWidths.has(w));
const toReproduce = walkFindings.filter((f) => f.check === true && f.basis === 'judged').length;
const notCovered = [
  ...(unwalked.length ? [`no walk record at ${unwalked.join(', ')} px`] : []),
  ...(existsSync(join(out, 'crawl')) && readdirSync(join(out, 'crawl')).some((f) => f.endsWith('.jsonl')) ? [] : ['controls not counted (no crawl)']),
  ...(toReproduce ? [`${toReproduce} judged finding(s) to reproduce`] : []),
];
const area = Object.fromEntries(map.screens.map((s) => [s.id, s.area]));
const grid = [];
for (const s of states) {
  const line = grid.find((g) => g.screen === s.screen) ?? grid[grid.push({ screen: s.screen, area: area[s.screen], cells: {} }) - 1];
  const mine = (r) => r.screen === s.screen && r.state === s.state && r.role === s.role;
  const walk = walkedStates.find(mine);
  for (const w of layer.viewports) {
    const cell = (line.cells[`${s.role}@${w}`] ??= { total: 0, done: 0, blocked: 0 });
    const row = rows.find((r) => mine(r) && r.width === w);
    cell.total++;
    if (walk && walk.status !== 'walked') cell.blocked++;
    else if (row?.status === 'ok' || (walk && proven(walk))) cell.done++;
    else if (row && row.status !== 'WALK') cell.blocked++;
  }
}
const keyOf = (f) => `${f.rootCause}\n${f.symptom}`;
let before = null;
if (beforeDir) {
  const old = existsSync(join(beforeDir, 'findings.json')) ? parse(readFileSync(join(beforeDir, 'findings.json'), 'utf8')) : null;
  if (!Array.isArray(old?.groups)) fail(`FINDINGS: no findings.json in ${beforeDir} — --before names the directory of an older audit`);
  if (resolve(dirname(resolve(beforeDir))) !== resolve(dirname(resolve(out))) || resolve(beforeDir) === resolve(out)) fail('FINDINGS: --before must be another audit directory beside --out');
  const was = old.groups.flatMap((g) => g.findings.map((f) => ({ ...f, section: g.section })));
  const wasKeys = new Set(was.map(keyOf));
  const nowKeys = new Set(findings.map(keyOf));
  for (const f of findings) f.since = wasKeys.has(keyOf(f)) ? 'before' : 'new';
  const mine = (f) => (r) => r.screen === f.screen && r.state === f.state;
  const gone = was.filter((f) => !nowKeys.has(keyOf(f))).map(({ since, ...f }) => {
    const shot = rows.find((r) => mine(f)(r) && r.status === 'ok' && r.screenshot && (f.width == null || r.width === f.width)) ?? rows.find((r) => mine(f)(r) && r.status === 'ok' && r.screenshot);
    const seen = Boolean(shot) || walkedStates.some((w) => mine(f)(w) && w.status === 'walked' && proven(w));
    return { ...f, seen, ...(shot ? { after: `capture/${shot.screenshot}` } : {}) };
  });
  before = { name: basename(resolve(beforeDir)), fixed: gone.filter((f) => f.seen), notSeen: gone.filter((f) => !f.seen), still: findings.filter((f) => f.since === 'before').length, added: findings.filter((f) => f.since === 'new').length };
}
const side = (name) => { const file = join(out, name); return existsSync(file) ? parse(readFileSync(file, 'utf8')) : null; };
const [consistency, components] = [side('consistency.json'), side('components.json')];
writeFileSync(join(out, 'findings.json'), `${JSON.stringify({ coverage, grid, groups, excepted, notCovered, consistency, components, ...(before ? { before } : {}) }, null, 2)}\n`);
if (!app) record('ui-findings', join(out, 'findings.json'));

const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
console.log(`COVERAGE: ${Object.entries(coverage).map(([role, c]) => `${role} ${c.ok}/${c.total} ok, ${c.walked} walked, ${sum(c.unreached) - (c.unreached['to walk'] ?? 0)} unreached, ${c.unreached['to walk'] ?? 0} to walk, ${sum(c.skipped)} skipped`).join('; ')}`);
const total = (severity) => findings.filter((f) => f.severity === severity).reduce((n, f) => n + count(f), 0);
console.log(`${Object.keys(ICON).map((s) => `${ICON[s]} ${total(s)}`).join('  ')}  excepted ${excepted}`);
const by = (pick) => findings.filter(pick).length;
const split = [['measured', (f) => f.basis === 'measured'], ['reproduced', (f) => f.basis === 'reproduced'], ['judged, not verified', (f) => f.basis === 'judged' && f.category !== 'design'], ['design', (f) => f.category === 'design']].map(([name, pick]) => [name, by(pick)]);
if (split.slice(2).some(([, n]) => n)) console.log(`BASIS: ${split.map(([name, n]) => `${n} ${name}`).join(', ')}`);
for (const g of [...groups.filter((g) => !g.rootCause.startsWith('consistency ')), ...groups.filter((g) => g.rootCause.startsWith('consistency '))].slice(0, 5)) console.log(`${ICON[g.severity]} ${g.weight}  ${g.findings[0].symptom}  (${g.findings.reduce((n, f) => n + count(f), 0)}x)  ${g.rootCause}`);
if (rows.some((r) => r.styles)) console.log(`CONSISTENCY: ${buttonScreens.size} button variants, ${colourScreens.size} colours, ${new Set([...fontScreens.keys()].map((k) => k.split(' ')[0])).size} font sizes`);
if (before) console.log(`BEFORE: ${before.name}: ${before.fixed.length} fixed, ${before.still} still there, ${before.added} new, ${before.notSeen.length} not looked at again`);
if (notCovered.length) console.log(`NOT COVERED: ${notCovered.join('; ')}`);
if (stale) console.log(`stale rows: ${stale} (not in the map)`);
