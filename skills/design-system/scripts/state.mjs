#!/usr/bin/env node
// usage: state.mjs status | approve design|migrate | require design|build   [--out <dir>]      run in the project
// Keeps the approvals of the owner in <dir>/state.json: the stage, the file, its sha256 and
// the date. A stage that needs an approval asks with `require`: exit 1 when there is none
// or when the file changed after it. The stage is computed from the approvals, not stored.
// In the stage build, status counts the base and pattern components of the proposal, and
// those of the component chunks of <dir>/chunks.json, that the scorecard has as stable.
// `require build` passes when each one is stable and no file of them changed after the
// record of the scorecard; the stage is then migrate, and status counts the areas of
// <dir>/areas.json whose files have no meter row. `approve migrate` is Stop 2: it needs the
// first chunk done and no changed, unreached or gone row in <dir>/screens.json, and it holds
// until the layer file changes.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gitRoot, layerOrExit } from './layer.mjs';

// The file that the owner approves at the end of each stage that has a stop.
const APPROVED = { design: 'proposal.json', migrate: 'areas.json' };
const REQUIRED = ['design', 'build'];
const SCORED = ['base', 'patterns'];
const STALE = 'the scorecard is older than the code';
const NONE = 'STATE: the proposal has no base or pattern component';

const stop = (message, code) => { console.error(message); process.exit(code); };
const args = process.argv.slice(2);
const at = args.indexOf('--out');
const out = at === -1 ? join(gitRoot(), '.delivery-skills/design-system') : args[at + 1];
const [command, stage, ...rest] = at === -1 ? args : [...args.slice(0, at), ...args.slice(at + 2)];
if (!['status', 'approve', 'require'].includes(command) || rest.length || (at !== -1 && !out) || (command === 'status' ? stage !== undefined : !(command === 'approve' ? Object.keys(APPROVED) : REQUIRED).includes(stage))) {
  stop(`usage: state.mjs status | approve ${Object.keys(APPROVED).join('|')} | require ${REQUIRED.join('|')} [--out <dir>]`, 2);
}

const path = join(out, 'state.json');
let state = { approvals: [] };
if (existsSync(path)) {
  try { state = JSON.parse(readFileSync(path, 'utf8')); } catch (error) { stop(`state.json: does not parse: ${error.message}`, 2); }
  if (!Array.isArray(state?.approvals)) stop('state.json: approvals must be a list', 2);
  state.approvals.forEach((approval, i) => {
    if (!APPROVED[approval?.stage] || !/^[0-9a-f]{64}$/.test(approval.hash ?? '')) stop(`state.json: approvals[${i}] must have a known stage and a sha256 hash`, 2);
  });
}
const sha = (file) => (existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : null);
const hashOf = (file) => sha(join(out, file));
const layerHash = () => sha(process.env.DESIGN_SYSTEM_LAYER || join(gitRoot(), '.delivery-skills/design-system.json')) ?? 'none';
const last = (name) => state.approvals.filter((approval) => approval.stage === name).at(-1);
// The file of a stage is fixed here: the name in state.json is for the reader, not for the check.
// Stop 2 approves the layer and the proposal: areas.json loses each file that is done, so its hash is not the check.
const current = (approval) => Boolean(approval) && (approval.stage === 'migrate' ? approval.layer === layerHash() : approval.hash === hashOf(APPROVED[approval.stage]));
const read = (file) => { try { return JSON.parse(readFileSync(join(out, file), 'utf8')); } catch (error) { return stop(`${file}: does not parse: ${error.message}`, 2); } };

const keyOf = (component) => `${component.file}#${component.name}`;

// The base and pattern components that the proposal keeps, then those of the component chunks, each with `stable`; null with no chunks.json, a text when the list is of no use.
function components() {
  if (!existsSync(join(out, 'chunks.json'))) return null;
  const list = read('chunks.json');
  if (!Array.isArray(list?.chunks)) stop('chunks.json: chunks must be a list', 2);
  if (list.proposal !== hashOf(APPROVED.design)) return 'chunks.json is for another proposal';
  const proposal = read(APPROVED.design);
  const moved = new Set((Array.isArray(proposal?.merged) ? proposal.merged : []).flatMap((group) => (group.others ?? []).map(keyOf)));
  const planned = (Array.isArray(proposal?.components) ? proposal.components : []).filter((component) => SCORED.includes(component.layer) && !moved.has(keyOf(component)));
  const chunked = list.chunks.filter((chunk) => chunk.kind === 'component').flatMap((chunk) => chunk.components ?? []);
  const scored = existsSync(join(out, 'scorecard.json')) ? read('scorecard.json').components ?? [] : [];
  const stable = new Set(scored.filter((component) => component.status === 'stable').map(keyOf));
  return [...new Map([...planned, ...chunked].map((component) => [keyOf(component), component])).values()].map(({ name, file }) => ({ name, file, stable: stable.has(keyOf({ name, file })) }));
}

// The record of the scorecard must be for this directory, with no commit and no change in the files of the components after it.
function isStale(list) {
  const root = gitRoot();
  const known = existsSync(join(out, 'inventory.json')) ? read('inventory.json').components ?? [] : [];
  const beside = new Map(known.map((component) => [keyOf(component), component.files ?? []]));
  const files = [...new Set(list.flatMap((component) => [component.file, ...(beside.get(keyOf(component)) ?? [])]))];
  const got = spawnSync(process.execPath, [join(import.meta.dirname, '../../delivery-pipeline/scripts/artifacts.mjs'), 'get', 'ds-scorecard', '--', ...files], { cwd: root, encoding: 'utf8' });
  const found = got.status === 0 ? /^ARTIFACT: ds-scorecard (.+) at \S+ behind (\S+)( dirty)?$/m.exec(got.stdout) : null;
  return !found || resolve(root, found[1]) !== resolve(out, 'scorecard.json') || found[2] !== '0' || Boolean(found[3]);
}

// Why the build is not done, one line for each reason; empty when it is.
function notBuilt() {
  if (!last('design')) return ['STATE: no approval of design'];
  if (!current(last('design'))) return [`STATE: approval is for another version of ${APPROVED.design}`];
  const list = components();
  if (list === null) return ['STATE: no chunks.json — run chunks.mjs first'];
  if (typeof list === 'string') return [`STATE: ${list}`];
  const open = list.filter((component) => !component.stable).map((component) => `STATE: not stable: ${component.name} (${component.file})`);
  return open.length || !list.length || !isStale(list) ? open : [`STATE: ${STALE} — run scorecard.mjs`];
}

function areaChunks() {
  const list = read('areas.json');
  if (!Array.isArray(list?.chunks)) stop('areas.json: chunks must be a list', 2);
  return list;
}

async function rowsLeft(files) {
  const root = gitRoot();
  return (await import('./areas.mjs')).meterRows(root, layerOrExit(root), files).length;
}

async function migrateCount() {
  if (!existsSync(join(out, 'areas.json'))) return '';
  const list = areaChunks();
  if (list.proposal !== hashOf(APPROVED.design)) return ' — areas.json is for another proposal';
  const areas = Map.groupBy(list.chunks, (chunk) => chunk.area);
  let done = 0;
  for (const chunks of areas.values()) if (await rowsLeft(chunks.flatMap((chunk) => chunk.files ?? [])) === 0) done += 1;
  const stop2 = !last('migrate') ? 'open' : current(last('migrate')) ? 'approved' : 'open — the layer changed';
  return ` — ${done} of ${areas.size} areas, stop 2 ${stop2}`;
}

if (command === 'status') {
  const list = current(last('design')) ? components() : null;
  const reasons = notBuilt();
  const next = !current(last('design')) ? (existsSync(join(out, 'scorecard.json')) ? 'design' : 'evaluate') : reasons.length ? 'build' : 'migrate';
  const count = next === 'migrate' ? await migrateCount() : next !== 'build' || list === null ? '' : typeof list === 'string' ? ` — ${list}` : ` — ${list.filter((component) => component.stable).length} of ${list.length} components${reasons[0].includes(STALE) ? `, ${STALE}` : ''}`;
  console.log(`STAGE: ${next}${count}`);
  for (const name of Object.keys(APPROVED)) if (last(name)) console.log(`APPROVED: ${name} ${last(name).file} ${last(name).date} ${current(last(name)) ? 'current' : 'changed since'}`);
}

if (command === 'approve') {
  const hash = hashOf(APPROVED[stage]);
  if (stage === 'migrate' && notBuilt().length) stop(notBuilt().join('\n'), 1);
  if (!hash) stop(`COULD NOT RUN: no ${APPROVED[stage]} in ${out}`, 1);
  const more = {};
  if (stage === 'migrate') {
    const { chunks } = areaChunks();
    const first = chunks.find((chunk) => chunk.stop) ?? chunks[0];
    if (!first) stop('COULD NOT RUN: areas.json has no chunk', 1);
    const left = await rowsLeft(first.files ?? []);
    if (left) stop(`STATE: the first chunk ${first.id} is not done — the meter gives its files ${left} rows`, 1);
    const screens = existsSync(join(out, 'screens.json')) ? read('screens.json') : [];
    if (!Array.isArray(screens)) stop('screens.json: must be a list', 2);
    const open = screens.filter((row) => ['changed', 'unreached', 'gone'].includes(row?.status)).length;
    if (open) stop(`STATE: screens.json has ${open} rows that are changed, unreached or gone — correct the screens or accept them with screens.mjs`, 1);
    more.layer = layerHash();
  }
  state.approvals.push({ stage, file: APPROVED[stage], hash, ...more, date: new Date().toISOString() });
  mkdirSync(out, { recursive: true });
  writeFileSync(path, `${JSON.stringify(state, null, 2)}\n`);
  console.log(`APPROVED: ${stage} ${APPROVED[stage]} ${hash}`);
}

if (command === 'require') {
  const problems = stage === 'build' ? notBuilt() : !last(stage) ? [`STATE: no approval of ${stage}`] : !current(last(stage)) ? [`STATE: approval is for another version of ${APPROVED[stage]}`] : [];
  if (problems.length) stop(problems.join('\n'), 1);
  if (stage === 'build' && !components().length) console.log(NONE);
}
