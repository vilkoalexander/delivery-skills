#!/usr/bin/env node
// usage: screens.mjs baseline [--fresh] [--allow-unreached] | settle | compare --named <a,b> | accept --named <a,b>   [--instance <name>] [--out <dir>]      run in the project
// Keeps what each state of the map of ui-audit showed before the migration, and proves that a chunk
// changed only the screens that it names. The capture is capture.mjs of ui-audit, with its own --out.
//   baseline  the capture of each state at each viewport of the audit layer, in <dir>/screens/baseline.
//             A state that is UNREACHED stops it, and no baseline is kept; with --allow-unreached such a
//             state is not compared later. A capture with no ok state is never a baseline.
//   compare   a new capture in <dir>/screens/now against the baseline, one row for each state in
//             <dir>/screens.json. Compared: the looks of the controls and the geometry findings; the
//             pixels too when the instance is not shared and the layer has a seed. On a shared instance
//             the parts of a look that follow the records are not compared. A difference fails, but not
//             on a named screen when an approved merge of proposal.json explains each changed value:
//             a merge explains a value only in a part of a look that the merged value was used with.
//             A state that was ok and is not reached now fails. A screen that left the map is GONE and
//             fails when it is not named. --named '' names no screen.
//   accept    the rows of the named screens in <dir>/screens/now become the baseline. Only a row that
//             the last compare gave same or explained, with the baseline and the capture of that compare.
//   settle    for the start of the stage migrate: a compare with each approved merge allowed on each
//             screen; when no state is changed or unreached, the capture becomes the baseline.
// accept and settle need the approval of the design. <dir> is .delivery-skills/design-system when not given.
// --instance names an instance of the audit layer; the first one when not given. The baseline is of one
// instance, and a command for another one stops.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { gitRoot } from './layer.mjs';
import { difference, keyOf, lineOf, noProps } from './lib/census.mjs';
import { approved, loadBrowser, pixels } from './stories.mjs';

const here = import.meta.dirname;
const AUDIT = join(here, '../../ui-audit/scripts');
const ARTIFACTS = join(here, '../../delivery-pipeline/scripts/artifacts.mjs');
const LABEL = { changed: 'CHANGED', explained: 'EXPLAINED', unreached: 'UNREACHED', 'not-compared': 'NOT COMPARED' };
const STATUSES = ['same', 'explained', 'changed', 'unreached', 'not-compared'];
const USAGE = 'usage: screens.mjs baseline [--fresh] [--allow-unreached] | settle | compare --named <a,b> | accept --named <a,b>   [--instance <name>] [--out <dir>]';

const stop = (message, code) => { console.error(message); process.exit(code); };
const node = (file, args, env = process.env) => spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env });
const lastLine = (done) => (done.stderr || done.stdout || '').trim().split('\n').pop() || `exit ${done.status}`;
const byKey = (rows) => new Map(rows.map((row) => [keyOf(row), row]));
const keysOf = (...maps) => [...new Set(maps.flatMap((map) => [...map.keys()]))].sort();
const instanceOf = (rows) => [...new Set(rows.map((row) => row.instance ?? 'none'))].sort().join(', ');
const filesOf = (row) => [row.screenshot, row.snapshot].filter(Boolean);

function mapOf(root) {
  const path = node(ARTIFACTS, ['get', 'ui-map']).stdout.match(/^ARTIFACT: ui-map (.+) at \S+ behind/)?.[1];
  if (!path) stop('COULD NOT RUN: no map of ui-audit — run the UI audit to step 4 first', 1);
  const file = join(root, path);
  let map;
  try { map = JSON.parse(readFileSync(file, 'utf8')); } catch (error) { stop(`${file} does not parse: ${error.message}`, 2); }
  if (!Array.isArray(map?.screens)) stop(`${file}: screens must be a list`, 2);
  return { file, screens: map.screens.map((screen) => screen.id) };
}

function known(command, named, map, base = []) {
  const missing = named.filter((name) => !map.screens.includes(name) && !base.some((row) => row.screen === name));
  if (missing.length) stop(`${command}: no screen ${missing.join(', ')} in the map`, 2);
}

// `why` is null when the layer lets the pixels be compared. With no name it is the first instance, as in capture.mjs.
function layerOf(name) {
  const done = node(join(AUDIT, 'layer.mjs'), ['json']);
  if (done.status !== 0) stop(`COULD NOT RUN: the layer of ui-audit is not valid — ${lastLine(done)}`, 1);
  const layer = JSON.parse(done.stdout);
  const instance = name ? layer.instances.find((one) => one.name === name) : layer.instances[0];
  if (!instance) stop(`COULD NOT RUN: no instance ${name} in the layer of ui-audit`, 1);
  const shared = Boolean(instance.shared);
  return { instance: instance.name, shared, why: shared ? 'the instance is shared' : layer.seed ? null : 'the layer has no seed' };
}

function sameInstance(base, instance) {
  if (instanceOf(base) !== instance) stop(`COULD NOT RUN: the baseline is of the instance ${instanceOf(base)} and this capture is of the instance ${instance} — capture the instance ${instanceOf(base)}, or run screens.mjs baseline --fresh`, 1);
}

function rowsOf(dir) {
  const file = join(dir, 'capture/capture.jsonl');
  if (!existsSync(file)) return null;
  try { return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)); } catch (error) { return stop(`${file} does not parse: ${error.message}`, 2); }
}

// A mark of one row and its screenshot: accept takes a row only with the marks of the last compare.
function markOf(dir, row) {
  if (!row) return 'none';
  const file = join(dir, 'capture', row.screenshot ?? '');
  return createHash('sha256').update(JSON.stringify(row)).update(row.screenshot && existsSync(file) ? readFileSync(file) : '').digest('hex').slice(0, 16);
}

function capture(root, map, dir, instance) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dirname(dir), '.gitignore'), '*\n');
  // capture.mjs records its --out as the capture of the audit, in the index of the git root of --out.
  // With this ceiling git finds no root from --out, so no record is made, also when this process is killed.
  const ceiling = [process.env.GIT_CEILING_DIRECTORIES, resolve(dirname(dir)), realpathSync(dirname(dir))].filter(Boolean).join(delimiter);
  const done = node(process.env.DESIGN_SYSTEM_CAPTURE || join(AUDIT, 'capture.mjs'), ['--map', map.file, '--out', realpathSync(dir), ...(instance ? ['--instance', instance] : [])], { ...process.env, GIT_CEILING_DIRECTORIES: ceiling });
  const rows = done.status === 0 ? rowsOf(dir) : null;
  if (!rows?.length) {
    rmSync(dir, { recursive: true, force: true });
    stop(`COULD NOT RUN: the capture did not end — ${done.status === 0 ? 'it wrote no row' : lastLine(done)}`, 1);
  }
  return rows;
}

// The old baseline goes only after the new one has its place.
function replace(kept, next) {
  const old = `${kept}.old`;
  rmSync(old, { recursive: true, force: true });
  if (existsSync(kept)) renameSync(kept, old);
  renameSync(next, kept);
  rmSync(old, { recursive: true, force: true });
}

function baseline(root, out, fresh, allowUnreached, instance) {
  const map = mapOf(root);
  const dir = join(out, 'screens/baseline');
  if (rowsOf(dir) && !fresh) stop(`SCREENS: a baseline is in ${dir} — use --fresh to replace it`, 1);
  const next = join(out, 'screens/next');
  const rows = capture(root, map, next, instance);
  const ok = rows.filter((row) => row.status === 'ok');
  const unreached = rows.filter((row) => row.status === 'UNREACHED');
  const bare = ok.filter((row) => !Array.isArray(row.census));
  const refuse = (why) => {
    rmSync(next, { recursive: true, force: true });
    console.log(`SCREENS: no baseline — ${why}`);
    return 1;
  };
  for (const row of unreached) console.log(`UNREACHED: ${keyOf(row)} — ${row.reason ?? 'no reason'}`);
  if (!ok.length) return refuse('the capture reached no state');
  if (bare.length) return refuse(`no census of ${bare.map(keyOf).join(', ')}`);
  if (unreached.length && !allowUnreached) return refuse(`${unreached.length} states are unreached; correct the map or the instance, or give --allow-unreached`);
  replace(dir, next);
  console.log(`SCREENS: baseline of ${rows.length} states, ${rows.length - ok.length} not compared`);
  return 0;
}

function mergesOf(out) {
  const path = join(out, 'proposal.json');
  if (!existsSync(path) || node(join(here, 'state.mjs'), ['require', 'design', '--out', out]).status !== 0) return [];
  try { return JSON.parse(readFileSync(path, 'utf8')).merges ?? []; } catch (error) { return stop(`${path} does not parse: ${error.message}`, 2); }
}

// A new capture against the baseline. `allowed` says if the approved merges can explain a change of a screen.
async function judge(root, out, command, named, allowed, instance) {
  const map = mapOf(root);
  const kept = join(out, 'screens/baseline');
  const base = rowsOf(kept);
  if (!base) stop(`COULD NOT RUN: no baseline in ${kept} — run screens.mjs baseline first`, 1);
  known(command, named, map, base);
  const { shared, why, instance: wanted } = layerOf(instance);
  sameInstance(base, wanted);
  const merges = mergesOf(out);
  rmSync(join(out, 'screens.json'), { force: true });
  const taken = join(out, 'screens/now');
  const now = capture(root, map, taken, instance);
  sameInstance(base, instanceOf(now));
  const [before, after] = [byKey(base), byKey(now)];
  let browser = null;
  let page = null;
  const shot = (dir, row) => {
    const file = join(dir, 'capture', row.screenshot ?? '');
    return row.screenshot && existsSync(file) ? readFileSync(file) : stop(`${dir}: no screenshot of ${keyOf(row)} — capture it again`, 2);
  };
  // The browser starts only for two files with different bytes.
  const count = async (one, two) => {
    if (one.equals(two)) return 0;
    if (!page) {
      browser = await loadBrowser().chromium.launch();
      page = await browser.newPage();
    }
    return pixels(page, one, two);
  };
  const rows = [];
  try {
    for (const key of keysOf(before, after)) {
      const [was, is] = [before.get(key), after.get(key)];
      const { screen } = was ?? is;
      const marks = { baseline: markOf(kept, was), capture: markOf(taken, is) };
      if (!map.screens.includes(screen)) {
        rows.push({ key, screen, status: 'gone', changes: [], pixels: 'not compared', ...marks });
        continue;
      }
      const found = difference(was, is, allowed(screen) ? merges : [], { shared });
      const both = !why && was?.status === 'ok' && is?.status === 'ok';
      const differ = both ? await count(shot(kept, was), shot(taken, is)) : 'not compared';
      // A merge moves pixels, so only a state with no change of its looks fails on its pixels.
      const row = differ > 0 && found.status === 'same' ? { status: 'changed', changes: [{ type: 'pixels', was: '0', now: String(differ) }] } : found;
      rows.push({ key, screen, status: row.status, ...(row.reason ? { reason: row.reason } : {}), changes: row.changes, pixels: differ, ...marks });
    }
  } finally {
    await browser?.close();
  }
  writeFileSync(join(out, 'screens.json'), `${JSON.stringify(rows, null, 2)}\n`);
  record('ds-screens', join(out, 'screens.json'));
  const gone = [...new Set(rows.filter((row) => row.status === 'gone').map((row) => row.screen))];
  const failed = gone.filter((screen) => !allowed(screen) && !named.includes(screen));
  for (const row of rows) if (LABEL[row.status]) console.log(`${LABEL[row.status]}: ${row.key} — ${row.reason ?? row.changes.map(lineOf).join('; ')}`);
  for (const screen of gone) console.log(`GONE: ${screen}${failed.includes(screen) ? ' — the map does not have the screen; name it, then accept it' : ''}`);
  if (noProps(merges)) console.log('MERGES: the proposal has no properties for its merges — build it again');
  const n = (status) => rows.filter((row) => row.status === status).length;
  const counts = `${STATUSES.map((status) => `${n(status)} ${status.replace('-', ' ')}`).join(', ')}${gone.length ? `, ${gone.length} gone` : ''}${why ? ` · pixels: not compared — ${why}` : ''}`;
  return { rows, after, kept, taken, counts, n, fails: n('changed') + n('unreached') + failed.length };
}

// A row that can become the baseline: the compare proved it, or no side has a capture of the state.
const proved = (row, is) => ['same', 'explained', 'gone'].includes(row.status) || (row.status === 'not-compared' && is?.status !== 'ok');

async function compare(root, out, named, instance) {
  const { counts, fails } = await judge(root, out, 'COMPARE', named, (screen) => named.includes(screen), instance);
  console.log(`SCREENS: ${counts}`);
  return fails ? 1 : 0;
}

async function settle(root, out, instance) {
  approved(out);
  const { rows, after, kept, taken, counts, n, fails } = await judge(root, out, 'SETTLE', [], () => true, instance);
  const open = rows.filter((row) => !proved(row, after.get(row.key)));
  if (fails || open.length) {
    for (const row of open.filter((one) => one.status === 'not-compared')) console.log(`NOT SETTLED: ${row.key} — the baseline has no capture of the state`);
    console.log(`SCREENS: not settled, the baseline stays — ${counts}`);
    return 1;
  }
  replace(kept, taken);
  console.log(`SCREENS: settled — ${n('same')} same, ${n('explained')} explained${n('not-compared') ? `, ${n('not-compared')} not compared` : ''}`);
  return 0;
}

function accept(root, out, named, instance) {
  approved(out);
  const map = mapOf(root);
  const [kept, taken, result] = [join(out, 'screens/baseline'), join(out, 'screens/now'), join(out, 'screens.json')];
  const [base, now] = [rowsOf(kept), rowsOf(taken)];
  known('ACCEPT', named, map, base ?? []);
  if (!base) stop(`COULD NOT RUN: no baseline in ${kept} — run screens.mjs baseline first`, 1);
  sameInstance(base, layerOf(instance).instance);
  if (!now || !existsSync(result)) stop(`COULD NOT RUN: no capture in ${taken} — run screens.mjs compare first`, 1);
  const mine = (row) => named.includes(row.screen);
  const [before, after] = [byKey(base.filter(mine)), byKey(now.filter(mine))];
  let judged;
  try { judged = new Map(JSON.parse(readFileSync(result, 'utf8')).map((row) => [row.key, row])); } catch (error) { stop(`${result} does not parse: ${error.message}`, 2); }
  const refusal = (key) => {
    const row = judged.get(key);
    if (!row || row.baseline !== markOf(kept, before.get(key)) || row.capture !== markOf(taken, after.get(key))) return 'not of the last compare — run screens.mjs compare again';
    return proved(row, after.get(key)) ? null : `${row.status.replace('-', ' ')} — not accepted`;
  };
  const refused = keysOf(before, after).filter(refusal);
  if (refused.length) {
    for (const key of refused) console.log(`ACCEPT: ${key} is ${refusal(key)}`);
    return 1;
  }
  const at = (dir, file) => join(dir, 'capture', file);
  for (const file of [...after.values()].flatMap(filesOf)) {
    mkdirSync(dirname(at(kept, file)), { recursive: true });
    copyFileSync(at(taken, file), `${at(kept, file)}.tmp`);
    renameSync(`${at(kept, file)}.tmp`, at(kept, file));
  }
  const rows = [...base.filter((row) => !mine(row)), ...after.values()];
  writeFileSync(at(kept, 'capture.jsonl.tmp'), rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
  renameSync(at(kept, 'capture.jsonl.tmp'), at(kept, 'capture.jsonl'));
  const used = new Set(rows.flatMap(filesOf));
  for (const file of [...before.values()].flatMap(filesOf).filter((one) => !used.has(one))) rmSync(at(kept, file), { force: true });
  for (const screen of named.filter((name) => !map.screens.includes(name))) console.log(`GONE: ${screen} — its rows left the baseline`);
  console.log(`ACCEPT: ${after.size} states of ${named.join(', ')} in ${kept}`);
  return 0;
}

const [command, ...rest] = process.argv.slice(2);
const usage = () => stop(USAGE, 2);
const SWITCHES = ['--fresh', '--allow-unreached'];
const flags = {};
for (let i = 0; i < rest.length; i++) {
  if (rest[i] in flags || !['--out', '--named', '--instance', ...SWITCHES].includes(rest[i])) usage();
  if (SWITCHES.includes(rest[i])) flags[rest[i]] = true;
  else if (rest[i + 1] === undefined) usage();
  else flags[rest[i]] = rest[++i];
}
const named = flags['--named']?.split(',').map((name) => name.trim()).filter(Boolean);
const switched = SWITCHES.some((name) => flags[name]);
const wrong = { baseline: named, settle: named || switched, compare: !named || switched, accept: !named?.length || switched };
if (!(command in wrong) || wrong[command] || flags['--out'] === '' || flags['--instance'] === '') usage();
const root = gitRoot();
const out = flags['--out'] ?? join(root, '.delivery-skills/design-system');
const instance = flags['--instance'];
const run = { baseline: () => baseline(root, out, flags['--fresh'], flags['--allow-unreached'], instance), settle: () => settle(root, out, instance), compare: () => compare(root, out, named, instance), accept: () => accept(root, out, named, instance) };
process.exit(await run[command]());
