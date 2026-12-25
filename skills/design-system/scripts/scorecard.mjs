#!/usr/bin/env node
// usage: scorecard.mjs --out <dir> [--before <dir of an older scorecard>]      run in the project
// Scores the design system against CHECKLIST.md. It takes the values and the inventory
// again on each run and writes them, with scorecard.json and to-judge.json, to <dir>.
// The judged lines and the layer of each unsorted component come from <dir>/judged.json,
// which the agent writes; a row that the script cannot accept is refused with exit 2.
// A line that needs the workshop is decided from workshop.json and stories.json in <dir>,
// which workshop.mjs and stories.mjs write. Without them, with stories older than the
// workshop, or with code that changed after the build, the line is not-measured, never pass.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { elements, parseMatcher, matches } from '../../delivery-pipeline/scripts/lib/ui/templates.mjs';
import { detect, stackLine } from './detect.mjs';
import { buildInventory, inventoryLines } from './inventory.mjs';
import { gitRoot, layerOf, layerOrExit, LAYERS } from './layer.mjs';
import { FAMILIES } from './lib/styles.mjs';
import { missingStates } from './measure.mjs';
import { projectFiles, scan, tokenCount, valuesLines } from './values.mjs';
import { sourceHash } from './workshop.mjs';

const WORKSHOP = ['narrow', 'axe', 'keyboard', 'baseline', 'workshop-builds'];
const SCORED = ['base', 'patterns'];
const OUTSIDE = [null, 'domain', 'pages'];

// The ids of CHECKLIST.md, in its order: {component: [...], system: [...]} of {id, judged, question}.
export function rubric() {
  const text = readFileSync(join(import.meta.dirname, '../CHECKLIST.md'), 'utf8');
  const section = (title) => [...(text.split(`## ${title}`)[1] ?? '').split('\n## ')[0].matchAll(/^\| `([a-z-]+)` \|[^|]*\|\s*(measured|judged)[^|]*\|([^|]*)\|$/gm)]
    .map((m) => ({ id: m[1], judged: m[2] === 'judged', question: m[3].trim() }));
  return { component: section('A component'), system: section('The system') };
}

function readJudged(path, known, bad) {
  if (!existsSync(path)) return { layers: [], lines: [] };
  let raw;
  try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch (error) { bad(`does not parse: ${error.message}`); return { layers: [], lines: [] }; }
  const rows = (key) => (Array.isArray(raw?.[key]) ? raw[key] : (raw?.[key] === undefined || bad(`${key} must be a list`), []));
  const why = (row, where) => (typeof row.why === 'string' && row.why.trim().length >= 24) || bad(`${where}: why must say why, in 24 characters or more`);
  for (const key of Object.keys(raw ?? {})) if (!['layers', 'lines'].includes(key)) bad(`unknown key "${key}" (known: layers, lines)`);
  const layers = rows('layers').filter((row, i) => {
    const where = `layers[${i}]`;
    if (!known.unsorted.includes(row?.name)) return bad(`${where}: "${row?.name}" is not an unsorted component`);
    if (!LAYERS.includes(row.layer)) return bad(`${where}: unknown layer "${row.layer}" (known: ${LAYERS.join(', ')})`);
    return why(row, where);
  });
  const lines = rows('lines').filter((row, i) => {
    const where = `lines[${i}]`;
    const ids = row?.scope === 'system' ? known.system : known.component;
    if (row?.scope !== 'system' && !known.names.includes(row?.scope)) return bad(`${where}: unknown scope "${row?.scope}"`);
    const line = ids.find((entry) => entry.id === row.id);
    if (!line) return bad(`${where}: unknown id "${row.id}"`);
    if (!line.judged) return bad(`${where}: ${row.id} is measured — a script decides it`);
    if (!['pass', 'fail'].includes(row.verdict)) return bad(`${where}: verdict must be pass or fail`);
    return why(row, where);
  });
  return { layers, lines };
}

function conformance(root, layer, inventory) {
  const system = [
    ...layer.components.map((entry) => entry.use).filter(Boolean).map((use) => ({ tag: use, attr: use })),
    ...inventory.components.filter((component) => SCORED.includes(component.layer)).flatMap((component) => (component.selector === null ? [{ tag: component.name }] : component.selector.split(',').map((part) => parseMatcher(part.trim())).filter(Boolean))),
  ];
  const names = (element) => system.some((key) => (key.tag && key.attr ? element.tag === key.tag || element.attrs.has(key.attr) : matches(key, element)));
  const where = [];
  for (const file of projectFiles(root, layer)) {
    if (!OUTSIDE.includes(layerOf(layer, file).layer) && !OUTSIDE.includes(inventory.components.find((component) => component.files.includes(file))?.layer ?? layerOf(layer, file).layer)) continue;
    const body = readFileSync(join(root, file), 'utf8');
    for (const m of body.matchAll(/::ng-deep|:deep\(|!important/g)) where.push(`${file}:${body.slice(0, m.index).split('\n').length} ${m[0]}`);
    for (const element of elements(file, body)) {
      if (names(element) && ['style', 'sx', 'class', 'className'].some((attr) => element.attrs.has(attr))) where.push(`${file}:${element.line} <${element.tag}> class or style`);
    }
  }
  return where;
}

const first = (list, n = 5) => (list.length > n ? `${list.slice(0, n).join(', ')}, ${list.length - n} more` : list.join(', '));

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const notMeasured = (detail) => ({ status: 'not-measured', detail });

// Gives the status of a workshop line: (id, component) for a component, (id) for the system.
function workshopLines(out, sources, bad) {
  const read = (name, valid, shape) => {
    const path = join(out, name);
    if (!existsSync(path)) return null;
    let data;
    try { data = JSON.parse(readFileSync(path, 'utf8')); } catch (error) { bad(path, `does not parse: ${error.message}`); return null; }
    return valid(data) ? { data, at: statSync(path).mtimeMs } : (bad(path, shape), null);
  };
  const built = read('workshop.json', isObject, 'must be an object');
  const shots = read('stories.json', (data) => Array.isArray(data) && data.every(isObject), 'must be a list of story rows');
  const result = (found) => ({ status: found ? 'fail' : 'pass', detail: found ?? '' });
  const lists = (row) => ({ overflow: (row.overflow ?? []).filter((entry) => entry?.width === undefined || entry.width === 320), axe: row.axe ?? [], noFocusStyle: row.keyboard?.noFocusStyle ?? [], focusable: row.keyboard?.focusable ?? 0, reached: row.keyboard?.reached ?? 0 });
  const where = (entry) => entry?.selector ?? entry;
  const firstOf = (rows, say) => { for (const row of rows) { const found = say(row, lists(row)); if (found) return `${row.id}: ${found}`; } return undefined; };
  const decide = {
    narrow: (rows) => firstOf(rows, (row, { overflow }) => overflow.length && `${where(overflow[0])}${overflow[0]?.by ? ` by ${overflow[0].by} px` : ''}`),
    axe: (rows) => firstOf(rows, (row, { axe }) => axe.length && `${axe[0].id}${axe[0].impact ? ` (${axe[0].impact})` : ''}`),
    keyboard: (rows) => firstOf(rows, (row, { focusable, reached, noFocusStyle }) => (reached < focusable ? `the Tab key reached ${reached} of ${focusable}` : noFocusStyle.length && `no focus style on ${first(noFocusStyle.map(where))}`)),
  };
  return (id, component) => {
    if (!built) return notMeasured('needs the workshop');
    if (built.data.sources !== sources) return notMeasured('the code changed after the workshop was built — build it and shoot the stories again');
    if (!component) return result(built.data.built === true ? undefined : String(built.data.error ?? 'no error text'));
    if (built.data.built !== true) return notMeasured('the workshop does not build');
    const rows = shots && shots.at >= built.at ? shots.data.filter((row) => row.component === `${component.file}#${component.name}` || row.component === component.name) : [];
    if (!rows.length) return notMeasured('shoot the stories again');
    if (id === 'baseline') return result(first(rows.filter((row) => row.status !== 'ok' || row.baseline !== 'same').map((row) => `${row.id} ${row.status !== 'ok' ? row.status : row.baseline === 'changed' ? 'differs from the baseline' : 'is not in the baseline'}`)) || undefined);
    const rendered = rows.filter((row) => row.status !== 'error');
    const found = decide[id](rendered);
    if (found) return result(found);
    // A story that did not render has no measurement: the line does not pass by absence.
    if (rendered.length < rows.length) return notMeasured(`${rows.find((row) => row.status === 'error').id} did not render`);
    return id === 'keyboard' && rendered.every((row) => !lists(row).focusable) ? { status: 'not-applicable', detail: '' } : result();
  };
}

function score(root, out) {
  const layer = layerOrExit(root);
  const stack = detect(root);
  const values = scan(root, layer);
  const inventory = buildInventory(root, layer, stack);
  const lists = rubric();
  const unsorted = inventory.components.filter((component) => component.layerBy === 'unsorted');

  const problems = [];
  const judgedPath = join(out, 'judged.json');
  const judged = readJudged(judgedPath, { ...lists, unsorted: unsorted.map((c) => c.name), names: inventory.components.map((c) => c.name) }, (reason) => { problems.push(`${relative(root, judgedPath)}: ${reason}`); return false; });
  for (const row of judged.layers) Object.assign(inventory.components.find((component) => component.name === row.name), { layer: row.layer, layerBy: 'judged' });

  const toJudge = [];
  const verdictOf = (scope, id) => judged.lines.find((row) => row.scope === scope && row.id === id);
  const judgedLine = (scope, entry, evidence, cannot) => {
    if (cannot) return { status: 'not-measured', detail: cannot };
    toJudge.push({ scope, id: entry.id, question: entry.question, evidence });
    const verdict = verdictOf(scope, entry.id);
    return verdict ? { status: verdict.verdict, detail: verdict.why } : { status: 'to-judge', detail: '' };
  };
  const result = (ok, detail) => ({ status: ok ? 'pass' : 'fail', detail: ok ? '' : detail });
  const workshop = workshopLines(out, sourceHash(root, layer, out), (path, reason) => problems.push(`${relative(root, path)}: ${reason}`));

  const components = inventory.components.filter((component) => SCORED.includes(component.layer)).map((component) => {
    const story = component.stories && { names: component.stories.names, text: readFileSync(join(root, component.stories.file), 'utf8') };
    const names = (component.stories?.names ?? []).map((name) => name.toLowerCase());
    // The look rule is for pages. A component that the signals or the agent put in base or patterns may set a look with tokens.
    const raw = values.raw.filter((row) => component.files.includes(row.file) && row.why === 'literal');
    const missing = missingStates(layer, component, story);
    const untyped = component.inputs.filter((input) => !input.type || (layer.variantInputs.includes(input.name) && !input.values && !input.unresolved)).map((input) => input.name);
    const elsewhere = component.inputs.filter((input) => layer.variantInputs.includes(input.name) && input.unresolved).map((input) => input.name);
    const hasText = component.literalText > 0 || component.inputs.some((input) => input.type === 'string');
    const noContent = ['long', 'short', 'empty'].filter((word) => !names.some((name) => name.includes(word)));
    const evidence = [...component.files, ...(component.stories ? [component.stories.file] : [])];
    const decide = {
      'tokens-only': () => result(!raw.length, `${raw.length} raw values: ${first(raw.map((row) => `${row.file}:${row.line}`))}`),
      'no-product': () => result(!component.imports.product.length && !component.imports.against.length, first([...component.imports.product, ...component.imports.against])),
      'composes-lower': () => (component.layer === 'patterns' ? result(!component.rawInTemplate, `${component.rawInTemplate} raw elements`) : { status: 'not-applicable', detail: '' }),
      states: () => result(!missing.length, `no story for: ${first(missing, 8)}`),
      content: () => (hasText ? result(!noContent.length, `no story named: ${noContent.join(', ')}`) : { status: 'not-applicable', detail: '' }),
      'typed-inputs': () => (!untyped.length && elsewhere.length ? { status: 'not-measured', detail: `the type of ${first(elsewhere)} is in another file` } : result(!untyped.length, first(untyped))),
      'no-passthrough': () => result(!component.passthrough.length, component.passthrough.join(', ')),
      'text-inputs': () => result(!component.literalText, `${component.literalText} literal texts`),
    };
    const lines = lists.component.map((entry) => {
      const line = WORKSHOP.includes(entry.id) ? workshop(entry.id, component) : entry.judged ? judgedLine(component.name, entry, evidence, component.stories ? null : 'no stories') : decide[entry.id]();
      return { id: entry.id, how: entry.judged ? 'judged' : 'measured', ...line };
    });
    return { name: component.name, file: component.file, layer: component.layer, status: lines.every((line) => ['pass', 'not-applicable'].includes(line.status)) ? 'stable' : 'candidate', lines };
  });

  const replaced = inventory.elements.filter((entry) => entry.use).map((entry) => ({ ...entry, raw: entry.raw.filter((row) => row.layer !== 'base' && row.layer !== 'tokens') }));
  const share = (uses, raw) => (uses + raw ? Math.round((100 * uses) / (uses + raw)) : 100);
  const usage = replaced.length ? share(replaced.reduce((n, entry) => n + entry.uses, 0), replaced.reduce((n, entry) => n + entry.raw.length, 0)) : null;
  const outside = conformance(root, layer, inventory);
  const tokens = (family) => tokenCount(values, family);
  const over = FAMILIES.filter((family) => values.families[family].length > tokens(family));
  const tokenFiles = [...new Set(values.variables.map((variable) => variable.file))];
  const unused = values.variables.filter((variable) => variable.token && variable.uses === 0);
  const stable = components.filter((component) => component.status === 'stable').length;
  const numbers = { usage, conformance: outside.length, rawValues: values.raw.length, direction: inventory.against.length, stable, total: components.length };
  const decide = {
    usage: () => (usage === null ? { status: 'not-measured', detail: 'the layer names no component in "components"' } : result(replaced.every((entry) => !entry.raw.length), replaced.map((entry) => `${entry.use} ${share(entry.uses, entry.raw.length)}%`).join(', '))),
    conformance: () => result(!outside.length, `${outside.length}: ${first(outside)}`),
    'raw-values': () => result(!values.raw.length, `${values.raw.length} in ${new Set(values.raw.map((row) => row.file)).size} files`),
    'scale-ratio': () => result(!over.length, over.map((family) => `${family} ${values.families[family].length} values, ${tokens(family)} tokens`).join('; ')),
    'token-misuse': () => (layer.layers.tokens.length ? result(!unused.length, `${unused.length} tokens that nothing uses: ${first(unused.map((variable) => variable.name))}`) : { status: 'not-measured', detail: 'no token tiers yet' }),
    direction: () => result(!inventory.against.length, first(inventory.against.map((row) => `${row.file}:${row.line}`))),
    'stable-share': () => result(components.length > 0 && stable === components.length, `${stable} of ${components.length}`),
  };
  const system = lists.system.map((entry) => {
    const evidence = entry.id === 'naming' ? tokenFiles.slice(0, 20) : [relative(root, join(out, 'inventory.json'))];
    const cannot = entry.id === 'naming' && !tokenFiles.length ? 'no tokens' : entry.id === 'duplicates' && !inventory.components.length ? 'no components' : null;
    const line = WORKSHOP.includes(entry.id) ? workshop(entry.id) : entry.judged ? judgedLine('system', entry, evidence, cannot) : decide[entry.id]();
    return { id: entry.id, how: entry.judged ? 'judged' : 'measured', ...line };
  });

  for (const row of judged.lines) if (!toJudge.some((line) => line.scope === row.scope && line.id === row.id)) problems.push(`${relative(root, judgedPath)}: ${row.scope} ${row.id} is not a line to judge`);
  if (problems.length) {
    for (const problem of problems) console.error(problem);
    process.exit(2);
  }

  let commit = null;
  try { commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* no commit yet, or not a repository */ }
  const scorecard = { at: new Date().toISOString(), commit, numbers, system, components };
  const write = (name, data) => writeFileSync(join(out, name), `${JSON.stringify(data, null, 2)}\n`);
  write('values.json', values);
  write('inventory.json', inventory);
  write('scorecard.json', scorecard);
  write('to-judge.json', { unsorted: unsorted.map(({ name, file, inputs, imports, usedBy }) => ({ name, file, inputs, imports, usedBy })), lines: toJudge });
  record('ds-inventory', join(out, 'inventory.json'));
  record('ds-scorecard', join(out, 'scorecard.json'));
  return { stack, values, inventory, scorecard };
}

const percent = (n) => (n === null ? '-' : `${n}%`);

function lines({ stack, values, inventory, scorecard }, before) {
  const all = [...scorecard.system, ...scorecard.components.flatMap((component) => component.lines)];
  const count = (status) => all.filter((line) => line.status === status).length;
  const n = scorecard.numbers;
  const fails = (component) => component.lines.filter((line) => line.status === 'fail').map((line) => line.id);
  const worst = scorecard.components.filter((component) => fails(component).length).sort((a, b) => fails(b).length - fails(a).length || a.name.localeCompare(b.name)).slice(0, 5);
  const printed = [
    stackLine(stack),
    ...inventoryLines(inventory),
    ...valuesLines(values),
    `SCORECARD: ${scorecard.components.length} components — ${n.stable} stable, ${n.total - n.stable} candidate; ${count('not-measured')} lines not measured, ${count('to-judge')} to judge`,
    `SYSTEM: usage ${percent(n.usage)} · conformance ${n.conformance} · raw values ${n.rawValues} · direction ${n.direction} · stable ${n.stable} of ${n.total}`,
    ...worst.map((component) => `WORST: ${component.name} — ${fails(component).join(', ')}`),
  ];
  if (before) {
    const o = before.numbers;
    printed.push(`BEFORE: usage ${percent(o.usage)} → ${percent(n.usage)} · raw values ${o.rawValues} → ${n.rawValues} · stable ${o.stable} → ${n.stable} of ${n.total}`);
    for (const old of before.components) if (!scorecard.components.some((component) => component.name === old.name)) printed.push(`GONE: ${old.name}`);
  }
  return printed;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const stop = (message, code = 2) => { console.error(message); process.exit(code); };
  const out = flag('--out');
  const beforeDir = flag('--before');
  if (!out || args.length !== (args.includes('--before') ? 4 : 2) || (args.includes('--before') && !beforeDir)) stop('usage: scorecard.mjs --out <dir> [--before <dir of an older scorecard>]');
  let before = null;
  if (beforeDir) {
    try { before = JSON.parse(readFileSync(join(beforeDir, 'scorecard.json'), 'utf8')); } catch { stop(`SCORECARD: no scorecard.json in ${beforeDir} — --before names the directory of an older scorecard`); }
  }
  mkdirSync(out, { recursive: true });
  for (const line of lines(score(gitRoot(), out), before)) console.log(line);
}
