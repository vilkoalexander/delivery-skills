import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { project, readJson, run, SKILL, write } from './helpers.mjs';

const FAKE = join(SKILL, 'tests/fixtures/screens/capture.mjs');
const ARTIFACTS = join(SKILL, '../delivery-pipeline/scripts/artifacts.mjs');
const GREY = '#757575|#ffffff|none|r4|14px|500|h36';
const SLATE = '#6a757b|#ffffff|none|r4|14px|500|h36';
const RED = '#ff0000|#ffffff|none|r4|14px|500|h36';
const MERGE = { id: 'colour-1', family: 'colour', into: '#6a757b', intoName: 'slate', values: [{ value: '#757575', props: ['background'] }] };
const MAP = '.delivery-skills/ui-map.json';

const screenOf = (id) => ({ id, area: 'site', route: `/${id}.html`, params: {}, component: 'page.html', roles: ['admin'], states: [{ id: 'default', kind: 'page', reach: [], write: false }] });
const row = (screen, sig = GREY, more = {}) => ({ screen, state: 'default', role: 'admin', width: 1440, instance: 'local', status: 'ok', screenshot: `admin/${screen}/default@1440.png`, census: [{ type: 'button', sig, source: 'raw', n: 3, text: 'Add' }], geometry: [], ...more });
const bare = (screen, status, more = {}) => ({ screen, state: 'default', role: 'admin', width: 1440, instance: 'local', status, ...more });
const BASE = [row('people'), row('orders')];

const TWO = [{ name: 'local', url: 'http://127.0.0.1:1', shared: true }, { name: 'staging', url: 'http://127.0.0.1:2', shared: false }];
const staged = (rows) => rows.map((one) => ({ ...one, instance: 'staging' }));

function app({ shared = true, seed = null, map = true, merges = [MERGE], approved = true, instances = [{ name: 'local', url: 'http://127.0.0.1:1', shared }] } = {}) {
  const dir = project({
    '.delivery-skills/verify.md': '# Verify recipe\n\nSurface: web app at http://127.0.0.1:1\n',
    '.delivery-skills/ui-audit.json': { instances, ...(seed ? { seed } : {}) },
    [MAP]: { asOf: null, app: '.', screens: [screenOf('people'), screenOf('orders')] },
    'out/proposal.json': { merges },
  });
  if (map) assert.equal(spawnSync(process.execPath, [ARTIFACTS, 'put', 'ui-map', MAP], { cwd: dir }).status, 0);
  if (approved) assert.equal(run(dir, 'state.mjs', ['approve', 'design', '--out', 'out']).code, 0);
  return dir;
}
const screens = (dir, rows, args, more = {}) => {
  if (rows) write(dir, { 'rows.json': rows });
  return run(dir, 'screens.mjs', [...args, '--out', 'out'], { DESIGN_SYSTEM_CAPTURE: FAKE, FAKE_ROWS: join(dir, 'rows.json'), UI_AUDIT_LAYER: '', ...more });
};
function based(options, rows = BASE) {
  const dir = app(options);
  assert.equal(screens(dir, rows, ['baseline', '--allow-unreached']).code, 0);
  return dir;
}
const jsonl = (dir, file) => readFileSync(join(dir, file), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const plain = ({ baseline, capture, ...one }) => one;
const result = (dir) => readJson(dir, 'out/screens.json').map(plain);
const shots = (dir, ...names) => names.map((name) => existsSync(join(dir, 'out/screens/baseline/capture/admin', name)));
const SHARED = ' · pixels: not compared — the instance is shared';

test('no map of ui-audit could not run', () => {
  const dir = app({ map: false });
  for (const args of [['baseline'], ['settle'], ['compare', '--named', 'people'], ['accept', '--named', 'people']]) {
    assert.deepEqual([screens(dir, BASE, args).code, screens(dir, BASE, args).err], [1, 'COULD NOT RUN: no map of ui-audit — run the UI audit to step 4 first\n'], args[0]);
  }
});

test('wrong usage is exit 2', () => {
  const dir = app();
  for (const args of [[], ['look'], ['baseline', '--named', 'people'], ['compare'], ['compare', '--fresh', '--named', 'people'], ['accept'], ['accept', '--named', ''], ['compare', '--named'], ['baseline', '--out'], ['settle', '--named', 'people'], ['settle', '--fresh'], ['compare', '--allow-unreached', '--named', 'people'], ['baseline', '--fresh', '--fresh'], ['baseline', '--instance'], ['settle', '--instance', '']]) {
    const done = run(dir, 'screens.mjs', args);
    assert.deepEqual([done.code, done.err.split('\n')[0].slice(0, 18)], [2, 'usage: screens.mjs'], args.join(' '));
  }
});

test('baseline: the capture of the map goes to screens/baseline and git does not see it', () => {
  const dir = app();
  const done = screens(dir, [...BASE, bare('orders', 'WALK', { state: 'edit' }), bare('people', 'UNREACHED', { state: 'roles', reason: 'no param' })], ['baseline', '--allow-unreached'], { FAKE_ARGS: join(dir, 'args.json') });
  assert.deepEqual([done.code, done.all], [0, 'UNREACHED: local/people/roles/admin/1440 — no param\nSCREENS: baseline of 4 states, 2 not compared\n']);
  assert.equal(jsonl(dir, 'out/screens/baseline/capture/capture.jsonl').length, 4);
  assert.ok(existsSync(join(dir, 'out/screens/baseline/capture/admin/people/default@1440.png')));
  const args = readJson(dir, 'args.json');
  assert.deepEqual([args[0], args[1], args[2], args.length], ['--map', join(dir, MAP), '--out', 4]);
  assert.ok(args[3].startsWith(join(dir, 'out/screens/')));
  assert.equal(spawnSync('git', ['status', '--porcelain', '--', 'out/screens'], { cwd: dir, encoding: 'utf8' }).stdout, '');
});

test('baseline: an unreached state stops it and keeps nothing; --allow-unreached keeps it', () => {
  const dir = app();
  const rows = [row('people'), bare('orders', 'UNREACHED', { reason: 'signed out' })];
  const done = screens(dir, rows, ['baseline']);
  assert.deepEqual([done.code, done.all], [1, 'UNREACHED: local/orders/default/admin/1440 — signed out\nSCREENS: no baseline — 1 states are unreached; correct the map or the instance, or give --allow-unreached\n']);
  assert.ok(!existsSync(join(dir, 'out/screens/baseline')) && !existsSync(join(dir, 'out/screens/next')));
  assert.equal(screens(dir, rows, ['baseline', '--allow-unreached']).code, 0);
  const kept = screens(dir, rows, ['baseline', '--fresh']);
  assert.equal(kept.code, 1);
  assert.equal(jsonl(dir, 'out/screens/baseline/capture/capture.jsonl').length, 2);
});

test('baseline: a capture with no ok state, or an ok state with no census, is never a baseline', () => {
  const dir = app();
  const none = screens(dir, [bare('people', 'UNREACHED', { reason: 'signed out' }), bare('orders', 'WALK')], ['baseline', '--allow-unreached']);
  assert.deepEqual([none.code, none.out.split('\n')[1]], [1, 'SCREENS: no baseline — the capture reached no state']);
  const bald = screens(dir, [row('people'), row('orders', GREY, { census: undefined })], ['baseline']);
  assert.deepEqual([bald.code, bald.all], [1, 'SCREENS: no baseline — no census of local/orders/default/admin/1440\n']);
  assert.ok(!existsSync(join(dir, 'out/screens/baseline')));
  assert.equal(screens(dir, [row('people', RED)], ['compare', '--named', '']).code, 1);
});

test('baseline: one that exists stays, and the line names --fresh; --fresh replaces it', () => {
  const dir = based();
  const again = screens(dir, [row('people', SLATE)], ['baseline']);
  assert.deepEqual([again.code, again.err], [1, 'SCREENS: a baseline is in out/screens/baseline — use --fresh to replace it\n']);
  assert.equal(jsonl(dir, 'out/screens/baseline/capture/capture.jsonl').length, 2);
  const fresh = screens(dir, [row('people', SLATE)], ['baseline', '--fresh']);
  assert.deepEqual([fresh.code, fresh.out], [0, 'SCREENS: baseline of 1 states, 0 not compared\n']);
  assert.equal(jsonl(dir, 'out/screens/baseline/capture/capture.jsonl')[0].census[0].sig, SLATE);
  assert.ok(!existsSync(join(dir, 'out/screens/baseline/capture/admin/orders/default@1440.png')));
});

test('a capture that fails could not run, and an earlier baseline stays', () => {
  const dir = based();
  const done = screens(dir, BASE, ['baseline', '--fresh'], { FAKE_FAIL: 'CAPTURE: browser not installed' });
  assert.deepEqual([done.code, done.err], [1, 'COULD NOT RUN: the capture did not end — CAPTURE: browser not installed\n']);
  assert.equal(jsonl(dir, 'out/screens/baseline/capture/capture.jsonl').length, 2);
  assert.equal(screens(dir, BASE, ['compare', '--named', 'people'], { FAKE_FAIL: 'CAPTURE: browser not installed' }).code, 1);
  assert.ok(!existsSync(join(dir, 'out/screens.json')));
});

test('the capture of the screens does not become the capture of the audit', () => {
  const dir = app();
  write(dir, { '.delivery-skills/ui-audit/run/x.txt': 'x' });
  assert.equal(spawnSync(process.execPath, [ARTIFACTS, 'put', 'ui-capture', '.delivery-skills/ui-audit/run'], { cwd: dir }).status, 0);
  const index = () => readJson(dir, '.delivery-skills/.artifacts.json')['ui-capture'];
  const before = index();
  assert.equal(screens(dir, BASE, ['baseline'], { FAKE_RECORD: '1' }).code, 0);
  assert.equal(screens(dir, BASE, ['compare', '--named', ''], { FAKE_RECORD: '1' }).code, 0);
  assert.deepEqual(index(), before);
});

test('a stop of the script in the capture does not make it the capture of the audit', async () => {
  const dir = app();
  write(dir, { '.delivery-skills/ui-audit/run/x.txt': 'x', 'rows.json': BASE });
  assert.equal(spawnSync(process.execPath, [ARTIFACTS, 'put', 'ui-capture', '.delivery-skills/ui-audit/run'], { cwd: dir }).status, 0);
  const before = readFileSync(join(dir, '.delivery-skills/.artifacts.json'), 'utf8');
  const env = { ...process.env, DESIGN_SYSTEM_LAYER: '', UI_AUDIT_LAYER: '', DESIGN_SYSTEM_CAPTURE: FAKE, FAKE_ROWS: join(dir, 'rows.json'), FAKE_RECORD: '1', FAKE_WAIT: '700' };
  const child = spawn(process.execPath, [join(SKILL, 'scripts/screens.mjs'), 'baseline', '--out', 'out'], { cwd: dir, env });
  const ended = new Promise((done) => { child.on('exit', (code, signal) => done(signal)); });
  setTimeout(() => child.kill('SIGTERM'), 350);
  assert.equal(await ended, 'SIGTERM');
  const written = join(dir, 'out/screens/next/capture/capture.jsonl');
  for (let i = 0; i < 100 && !existsSync(written); i++) await new Promise((done) => { setTimeout(done, 50); });
  assert.ok(existsSync(written));
  await new Promise((done) => { setTimeout(done, 300); });
  assert.equal(readFileSync(join(dir, '.delivery-skills/.artifacts.json'), 'utf8'), before);
});

test('compare: a capture of another instance could not run, and the line names the instance of the baseline', () => {
  const dir = based();
  const done = screens(dir, BASE.map((one) => ({ ...one, instance: 'staging' })), ['compare', '--named', '']);
  assert.deepEqual([done.code, done.all], [1, 'COULD NOT RUN: the baseline is of the instance local and this capture is of the instance staging — capture the instance local, or run screens.mjs baseline --fresh\n']);
  assert.ok(!existsSync(join(dir, 'out/screens.json')));
});

test('compare: no baseline is exit 1; a named screen that the map does not have is exit 2', () => {
  const dir = app();
  const none = screens(dir, BASE, ['compare', '--named', 'people']);
  assert.deepEqual([none.code, none.err], [1, 'COULD NOT RUN: no baseline in out/screens/baseline — run screens.mjs baseline first\n']);
  const unknown = screens(based(), BASE, ['compare', '--named', 'people,nope,gone']);
  assert.deepEqual([unknown.code, unknown.err], [2, 'COMPARE: no screen nope, gone in the map\n']);
});

test('compare: the same looks with more records are the same, and screens.json has one row for each state', () => {
  const dir = based();
  const more = [row('orders', GREY, { census: [{ type: 'button', sig: GREY, source: 'ui-button', n: 9, text: 'Add' }] }), row('people')];
  const done = screens(dir, more, ['compare', '--named', '']);
  assert.deepEqual([done.code, done.all], [0, `SCREENS: 2 same, 0 explained, 0 changed, 0 unreached, 0 not compared${SHARED}\n`]);
  assert.deepEqual(result(dir), [
    { key: 'local/orders/default/admin/1440', screen: 'orders', status: 'same', changes: [], pixels: 'not compared' },
    { key: 'local/people/default/admin/1440', screen: 'people', status: 'same', changes: [], pixels: 'not compared' },
  ]);
  assert.match(spawnSync(process.execPath, [ARTIFACTS, 'get', 'ds-screens'], { cwd: dir, encoding: 'utf8' }).stdout, /^ARTIFACT: ds-screens out\/screens\.json at /);
  assert.equal(jsonl(dir, 'out/screens/now/capture/capture.jsonl').length, 2);
});

test('compare: a change on a screen that is not named fails, with or without a merge', () => {
  const done = screens(based(), [row('people', SLATE), row('orders')], ['compare', '--named', 'orders']);
  assert.deepEqual([done.code, done.all], [1, `CHANGED: local/people/default/admin/1440 — button: #757575 → #6a757b\nSCREENS: 1 same, 0 explained, 1 changed, 0 unreached, 0 not compared${SHARED}\n`]);
});

test('compare --wave: a change on a screen of the wave does not fail and is not accepted; a change outside the two fails', () => {
  const dir = based();
  const now = [row('people', SLATE), row('orders')];
  const done = screens(dir, now, ['compare', '--named', 'orders', '--wave', 'people']);
  assert.deepEqual([done.code, done.all], [0, `CHANGED: local/people/default/admin/1440 — button: #757575 → #6a757b\nSCREENS: 1 same, 0 explained, 1 changed, 0 unreached, 0 not compared · 1 of the wave not judged${SHARED}\n`]);
  assert.equal(result(dir)[1].status, 'changed');
  assert.equal(screens(dir, null, ['accept', '--named', 'orders']).code, 0);
  assert.equal(screens(dir, now, ['compare', '--named', 'orders']).code, 1);
  const outside = screens(dir, now, ['compare', '--named', '', '--wave', 'orders']);
  assert.deepEqual([outside.code, outside.all.split('\n').at(-2)], [1, `SCREENS: 1 same, 0 explained, 1 changed, 0 unreached, 0 not compared · 0 of the wave not judged${SHARED}`]);
  const unreached = screens(dir, [row('people'), row('orders', GREY, { status: 'UNREACHED', reason: 'no param' })], ['compare', '--named', 'people', '--wave', 'orders']);
  assert.equal(unreached.code, 0, unreached.all);
  assert.equal(screens(dir, now, ['compare', '--named', 'orders', '--wave', 'nope']).code, 2);
  for (const args of [['accept', '--named', 'orders', '--wave', 'people'], ['baseline', '--wave', 'people'], ['settle', '--wave', 'people']]) assert.equal(screens(dir, now, args).code, 2, args.join(' '));
});

test('compare: a change on a named screen fails with no merge and passes with the merge', () => {
  const now = [row('people', SLATE), row('orders')];
  const none = screens(based({ merges: [] }), now, ['compare', '--named', 'people']);
  assert.deepEqual([none.code, none.out.split('\n')[0]], [1, 'CHANGED: local/people/default/admin/1440 — button: #757575 → #6a757b']);
  const dir = based();
  const done = screens(dir, now, ['compare', '--named', 'people']);
  assert.deepEqual([done.code, done.all], [0, `EXPLAINED: local/people/default/admin/1440 — button: #757575 → #6a757b (merge colour-1)\nSCREENS: 1 same, 1 explained, 0 changed, 0 unreached, 0 not compared${SHARED}\n`]);
  assert.deepEqual(result(dir)[1], { key: 'local/people/default/admin/1440', screen: 'people', status: 'explained', changes: [{ type: 'button', was: '#757575', now: '#6a757b', explainedBy: 'colour-1' }], pixels: 'not compared' });
});

test('compare: a merge of a proposal that the owner did not approve explains nothing', () => {
  const done = screens(based({ approved: false }), [row('people', SLATE), row('orders')], ['compare', '--named', 'people']);
  assert.deepEqual([done.code, done.out.split('\n')[0]], [1, 'CHANGED: local/people/default/admin/1440 — button: #757575 → #6a757b']);
});

test('compare: another difference on a named screen with a merge still fails, and the line has both', () => {
  const done = screens(based(), [row('people', '#6a757b|#ffffff|none|r8|14px|500|h36'), row('orders')], ['compare', '--named', 'people']);
  assert.deepEqual([done.code, done.out.split('\n')[0]], [1, 'CHANGED: local/people/default/admin/1440 — button: #757575 → #6a757b (merge colour-1); button: r4 → r8']);
});

test('compare: a state that was ok and is not reached now fails on a named screen too', () => {
  const now = [bare('people', 'UNREACHED', { reason: 'locator role=button[name=Add] matched 0' })];
  const done = screens(based(), now, ['compare', '--named', 'people,orders']);
  assert.deepEqual([done.code, done.all], [1, [
    'UNREACHED: local/orders/default/admin/1440 — this capture has no row of the state',
    'UNREACHED: local/people/default/admin/1440 — locator role=button[name=Add] matched 0',
    `SCREENS: 0 same, 0 explained, 0 changed, 2 unreached, 0 not compared${SHARED}`,
    '',
  ].join('\n')]);
});

test('compare: a state that the baseline did not capture is not compared and does not fail', () => {
  const rows = [row('people'), bare('people', 'WALK', { state: 'edit' }), bare('orders', 'UNREACHED', { reason: 'no param' })];
  const dir = based({}, rows);
  const done = screens(dir, [...rows.slice(0, 2), row('orders', SLATE), row('orders', GREY, { state: 'new' })], ['compare', '--named', '']);
  assert.deepEqual([done.code, done.all], [0, [
    'NOT COMPARED: local/orders/default/admin/1440 — the baseline did not reach the state: no param',
    'NOT COMPARED: local/orders/new/admin/1440 — the baseline has no row of the state',
    'NOT COMPARED: local/people/edit/admin/1440 — the capture does not walk a state',
    `SCREENS: 1 same, 0 explained, 0 changed, 0 unreached, 3 not compared${SHARED}`,
    '',
  ].join('\n')]);
  assert.deepEqual(result(dir)[3], { key: 'local/people/edit/admin/1440', screen: 'people', status: 'not-compared', reason: 'the capture does not walk a state', changes: [], pixels: 'not compared' });
});

test('compare: only the capture of this run counts', () => {
  const dir = based();
  assert.equal(screens(dir, BASE, ['compare', '--named', '']).code, 0);
  const done = screens(dir, [row('people')], ['compare', '--named', '']);
  assert.deepEqual([done.code, done.out.split('\n')[0]], [1, 'UNREACHED: local/orders/default/admin/1440 — this capture has no row of the state']);
});

test('pixels: an instance that is not shared and has a seed gets a count; the same bytes are 0 with no browser', () => {
  const dir = based({ shared: false, seed: 'npm run seed' });
  const done = screens(dir, BASE, ['compare', '--named', '']);
  assert.deepEqual([done.code, done.all], [0, 'SCREENS: 2 same, 0 explained, 0 changed, 0 unreached, 0 not compared\n']);
  assert.deepEqual(readJson(dir, 'out/screens.json').map((one) => one.pixels), [0, 0]);
});

test('pixels: no seed is not compared, and the line says why', () => {
  const dir = based({ shared: false });
  const done = screens(dir, [row('people', GREY, { shot: 'another picture' }), row('orders')], ['compare', '--named', '']);
  assert.deepEqual([done.code, done.all], [0, 'SCREENS: 2 same, 0 explained, 0 changed, 0 unreached, 0 not compared · pixels: not compared — the layer has no seed\n']);
});

test('accept needs the approval of the design, a comparison, and a screen of the map', () => {
  const dir = based({ approved: false });
  const accept = (...named) => screens(dir, null, ['accept', '--named', named.join(',')]);
  assert.deepEqual([accept('people').code, accept('people').err], [1, 'STATE: no approval of design\n']);
  assert.equal(run(dir, 'state.mjs', ['approve', 'design', '--out', 'out']).code, 0);
  assert.deepEqual([accept('people').code, accept('people').err], [1, 'COULD NOT RUN: no capture in out/screens/now — run screens.mjs compare first\n']);
  assert.deepEqual([accept('nope').code, accept('nope').err], [2, 'ACCEPT: no screen nope in the map\n']);
});

test('accept: the rows and the files of the named screens become the baseline; the others stay', () => {
  const dir = based();
  const now = [row('people', SLATE, { shot: 'people now' }), row('orders', SLATE, { shot: 'orders now' })];
  assert.equal(screens(dir, now, ['compare', '--named', 'people']).code, 1);
  const done = screens(dir, null, ['accept', '--named', 'people']);
  assert.deepEqual([done.code, done.all], [0, 'ACCEPT: 1 states of people in out/screens/baseline\n']);
  const base = Object.fromEntries(jsonl(dir, 'out/screens/baseline/capture/capture.jsonl').map((one) => [`${one.screen}/${one.state}`, one.census[0].sig]));
  assert.deepEqual(base, { 'orders/default': GREY, 'people/default': SLATE });
  const shot = (name) => readFileSync(join(dir, 'out/screens/baseline/capture/admin', name), 'utf8');
  assert.deepEqual([shot('people/default@1440.png'), shot('orders/default@1440.png')], ['people now', 'a picture']);
  const after = screens(dir, now, ['compare', '--named', '']);
  assert.deepEqual([after.code, after.out.split('\n')[0]], [1, 'CHANGED: local/orders/default/admin/1440 — button: #757575 → #6a757b']);
});

test('accept refuses a row that the last compare gave changed, unreached or not compared, and changes nothing', () => {
  const dir = based({ merges: [] });
  const now = [row('people', RED), bare('orders', 'UNREACHED', { reason: 'timed out after 45 s' }), row('people', GREY, { state: 'list', screenshot: 'admin/people/list@1440.png' })];
  assert.equal(screens(dir, now, ['compare', '--named', 'people,orders']).code, 1);
  const done = screens(dir, null, ['accept', '--named', 'people,orders']);
  assert.deepEqual([done.code, done.all], [1, [
    'ACCEPT: local/orders/default/admin/1440 is unreached — not accepted',
    'ACCEPT: local/people/default/admin/1440 is changed — not accepted',
    'ACCEPT: local/people/list/admin/1440 is not compared — not accepted',
    '',
  ].join('\n')]);
  assert.deepEqual(jsonl(dir, 'out/screens/baseline/capture/capture.jsonl').map((one) => one.census[0].sig), [GREY, GREY]);
  assert.equal(screens(dir, now, ['compare', '--named', '']).code, 1);
  rmSync(join(dir, 'out/screens/baseline'), { recursive: true });
  assert.equal(screens(dir, null, ['accept', '--named', 'orders']).code, 1);
});

test('accept takes a state that no side captured, and a row only with the capture and the baseline of the last compare', () => {
  const walk = bare('people', 'WALK', { state: 'edit' });
  const dir = based({}, [...BASE, walk]);
  const now = [row('people', SLATE), row('orders'), walk];
  assert.equal(screens(dir, now, ['compare', '--named', 'people']).code, 0);
  write(dir, { 'out/screens/now/capture/capture.jsonl': `${now.map((one) => JSON.stringify(one.screen === 'people' && one.status === 'ok' ? row('people', RED) : one)).join('\n')}\n` });
  const stale = screens(dir, null, ['accept', '--named', 'people']);
  assert.deepEqual([stale.code, stale.all], [1, 'ACCEPT: local/people/default/admin/1440 is not of the last compare — run screens.mjs compare again\n']);
  assert.equal(screens(dir, now, ['compare', '--named', 'people']).code, 0);
  assert.deepEqual(screens(dir, null, ['accept', '--named', 'people']).all, 'ACCEPT: 2 states of people in out/screens/baseline\n');
  const again = screens(dir, null, ['accept', '--named', 'people']);
  assert.deepEqual([again.code, again.all.split('\n')[0]], [1, 'ACCEPT: local/people/default/admin/1440 is not of the last compare — run screens.mjs compare again']);
});

test('accept with a file of the capture gone stops before it changes the baseline', () => {
  const dir = based();
  assert.equal(screens(dir, [row('people', GREY, { screenshot: 'admin/people/new@1440.png' }), row('orders')], ['compare', '--named', 'people,orders']).code, 0);
  rmSync(join(dir, 'out/screens/now/capture/admin/orders/default@1440.png'));
  assert.equal(screens(dir, null, ['accept', '--named', 'people,orders']).code, 1);
  assert.deepEqual(shots(dir, 'people/default@1440.png', 'orders/default@1440.png', 'people/new@1440.png'), [true, true, false]);
  assert.equal(screens(dir, BASE, ['compare', '--named', '']).code, 0);
});

test('accept removes the old file of a row only after the new row is the baseline', () => {
  const dir = based();
  assert.equal(screens(dir, [row('people', GREY, { screenshot: 'admin/people/new@1440.png' }), row('orders')], ['compare', '--named', 'people']).code, 0);
  assert.equal(screens(dir, null, ['accept', '--named', 'people']).code, 0);
  assert.deepEqual(shots(dir, 'people/default@1440.png', 'orders/default@1440.png', 'people/new@1440.png'), [false, true, true]);
});

test('a screen that left the map is GONE: it fails a compare that does not name it, and accept removes it', () => {
  const dir = based({}, [...BASE, row('gone')]);
  const unnamed = screens(dir, BASE, ['compare', '--named', '']);
  assert.deepEqual([unnamed.code, unnamed.all], [1, `GONE: gone — the map does not have the screen; name it, then accept it\nSCREENS: 2 same, 0 explained, 0 changed, 0 unreached, 0 not compared, 1 gone${SHARED}\n`]);
  const named = screens(dir, BASE, ['compare', '--named', 'gone']);
  assert.deepEqual([named.code, named.out.split('\n')[0]], [0, 'GONE: gone']);
  assert.deepEqual(result(dir)[0], { key: 'local/gone/default/admin/1440', screen: 'gone', status: 'gone', changes: [], pixels: 'not compared' });
  const done = screens(dir, null, ['accept', '--named', 'gone']);
  assert.deepEqual([done.code, done.all], [0, 'GONE: gone — its rows left the baseline\nACCEPT: 0 states of gone in out/screens/baseline\n']);
  assert.deepEqual(jsonl(dir, 'out/screens/baseline/capture/capture.jsonl').map((one) => one.screen), ['people', 'orders']);
  assert.deepEqual(shots(dir, 'gone/default@1440.png'), [false]);
  assert.equal(screens(dir, BASE, ['compare', '--named', 'gone']).code, 2);
});

test('settle: each approved merge is allowed on each screen, and the capture becomes the baseline', () => {
  const dir = based({}, [...BASE, row('gone')]);
  const now = [row('people', SLATE, { shot: 'people now' }), row('orders')];
  assert.equal(screens(dir, now, ['compare', '--named', '']).code, 1);
  const done = screens(dir, now, ['settle']);
  assert.deepEqual([done.code, done.all], [0, 'EXPLAINED: local/people/default/admin/1440 — button: #757575 → #6a757b (merge colour-1)\nGONE: gone\nSCREENS: settled — 1 same, 1 explained\n']);
  assert.deepEqual(jsonl(dir, 'out/screens/baseline/capture/capture.jsonl').map((one) => one.census[0].sig), [SLATE, GREY]);
  assert.equal(readFileSync(join(dir, 'out/screens/baseline/capture/admin/people/default@1440.png'), 'utf8'), 'people now');
  assert.ok(!existsSync(join(dir, 'out/screens/now')) && !existsSync(join(dir, 'out/screens/baseline.old')));
  assert.deepEqual(screens(dir, now, ['compare', '--named', '']).code, 0);
});

test('settle: a change that no merge explains, or a state that is not reached, keeps the baseline', () => {
  const dir = based();
  const done = screens(dir, [row('people', SLATE), row('orders', RED)], ['settle']);
  assert.deepEqual([done.code, done.all], [1, [
    'CHANGED: local/orders/default/admin/1440 — button: #757575 → #ff0000',
    'EXPLAINED: local/people/default/admin/1440 — button: #757575 → #6a757b (merge colour-1)',
    `SCREENS: not settled, the baseline stays — 0 same, 1 explained, 1 changed, 0 unreached, 0 not compared${SHARED}`,
    '',
  ].join('\n')]);
  assert.equal(screens(dir, [row('people')], ['settle']).code, 1);
  const added = screens(dir, [...BASE, row('people', GREY, { state: 'list', screenshot: 'admin/people/list@1440.png' })], ['settle']);
  assert.deepEqual([added.code, added.out.split('\n')[1]], [1, 'NOT SETTLED: local/people/list/admin/1440 — the baseline has no capture of the state']);
  assert.deepEqual(jsonl(dir, 'out/screens/baseline/capture/capture.jsonl').map((one) => one.census[0].sig), [GREY, GREY]);
});

test('settle needs the approval of the design, and a state that no side captured does not stop it', () => {
  const walk = bare('people', 'WALK', { state: 'edit' });
  const dir = based({ approved: false }, [...BASE, walk]);
  const none = screens(dir, [...BASE, walk], ['settle']);
  assert.deepEqual([none.code, none.err], [1, 'STATE: no approval of design\n']);
  assert.equal(run(dir, 'state.mjs', ['approve', 'design', '--out', 'out']).code, 0);
  const done = screens(dir, [...BASE, walk], ['settle']);
  assert.deepEqual([done.code, done.out.split('\n').pop() || done.out.split('\n').at(-2)], [0, 'SCREENS: settled — 2 same, 0 explained, 1 not compared']);
});

test('compare on a shared instance: a type that is gone fails; a label on two lines does not', () => {
  const tall = '#757575|#ffffff|none|r4|14px|500|h52';
  const table = { type: 'table', sig: 'none|#000000|14px|500', source: 'raw', n: 1, text: '' };
  const dir = based({}, [row('people', GREY, { census: [...row('people').census, table] }), row('orders')]);
  const done = screens(dir, [row('people'), row('orders', tall)], ['compare', '--named', 'people']);
  assert.deepEqual([done.code, done.out.split('\n')[0]], [1, 'CHANGED: local/people/default/admin/1440 — the type table is gone — if the list is empty now, capture again with records']);
  assert.equal(result(dir)[0].status, 'same');
  const own = based({ shared: false });
  assert.equal(screens(own, [row('people'), row('orders', tall)], ['compare', '--named', '']).out.split('\n')[0], 'CHANGED: local/orders/default/admin/1440 — button: h36 → h52');
});

test('compare: a merge of a value that was a text colour does not explain a new background', () => {
  const text = { ...MERGE, values: [{ value: '#757575', props: ['color', 'border-color'] }] };
  const done = screens(based({ merges: [text] }), [row('people', SLATE), row('orders')], ['compare', '--named', 'people']);
  assert.deepEqual([done.code, done.all], [1, `CHANGED: local/people/default/admin/1440 — button: #757575 → #6a757b\nSCREENS: 1 same, 0 explained, 1 changed, 0 unreached, 0 not compared${SHARED}\n`]);
});

test('a proposal with no properties for its merges explains nothing, and the output says to build it again', () => {
  const old = { ...MERGE, values: [{ value: '#757575' }] };
  const now = [row('people', SLATE), row('orders')];
  const lines = ['CHANGED: local/people/default/admin/1440 — button: #757575 → #6a757b', 'MERGES: the proposal has no properties for its merges — build it again'];
  const done = screens(based({ merges: [old] }), now, ['compare', '--named', 'people']);
  assert.deepEqual([done.code, done.out.split('\n').slice(0, 2)], [1, lines]);
  const settled = screens(based({ merges: [old] }), now, ['settle']);
  assert.deepEqual([settled.code, settled.out.split('\n').slice(0, 2)], [1, lines]);
  assert.ok(!screens(based(), now, ['compare', '--named', 'people']).out.includes('MERGES:'));
});

test('--instance goes to the capture, and the instance that it names says if the pixels are compared', () => {
  const dir = app({ instances: TWO, seed: 'npm run seed' });
  const args = () => readJson(dir, 'args.json').slice(4);
  const more = { FAKE_ARGS: join(dir, 'args.json') };
  assert.equal(screens(dir, staged(BASE), ['baseline', '--instance', 'staging'], more).code, 0);
  assert.deepEqual(args(), ['--instance', 'staging']);
  const done = screens(dir, staged(BASE), ['compare', '--named', '', '--instance', 'staging'], more);
  assert.deepEqual([done.code, done.all, args()], [0, 'SCREENS: 2 same, 0 explained, 0 changed, 0 unreached, 0 not compared\n', ['--instance', 'staging']]);
  assert.equal(screens(dir, staged(BASE), ['settle', '--instance', 'staging'], more).code, 0);
  assert.deepEqual(args(), ['--instance', 'staging']);
  assert.equal(screens(dir, BASE, ['baseline', '--fresh'], more).code, 0);
  assert.deepEqual(args(), []);
});

test('a command for another instance than the one of the baseline is exit 1 with no capture', () => {
  const dir = app({ instances: TWO });
  assert.equal(screens(dir, staged(BASE), ['baseline', '--instance', 'staging']).code, 0);
  const line = (was, now) => `COULD NOT RUN: the baseline is of the instance ${was} and this capture is of the instance ${now} — capture the instance ${was}, or run screens.mjs baseline --fresh\n`;
  const more = { FAKE_ARGS: join(dir, 'args.json') };
  for (const args of [['compare', '--named', ''], ['settle'], ['compare', '--named', '', '--instance', 'local'], ['accept', '--named', 'people', '--instance', 'local']]) {
    const done = screens(dir, BASE, args, more);
    assert.deepEqual([done.code, done.err], [1, line('staging', 'local')], args.join(' '));
  }
  assert.ok(!existsSync(join(dir, 'args.json')) && !existsSync(join(dir, 'out/screens/now')));
  assert.equal(screens(dir, staged(BASE), ['compare', '--named', 'people', '--instance', 'staging']).code, 0);
  assert.equal(screens(dir, null, ['accept', '--named', 'people', '--instance', 'staging']).code, 0);
  const unknown = screens(dir, BASE, ['compare', '--named', '', '--instance', 'nope']);
  assert.deepEqual([unknown.code, unknown.err], [1, 'COULD NOT RUN: no instance nope in the layer of ui-audit\n']);
});
