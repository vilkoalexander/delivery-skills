import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { promisify } from 'node:util';
import { makeProject, screenOf } from './helpers/capture-project.mjs';

const exec = promisify(execFile);
const capture = join(import.meta.dirname, '../scripts/capture.mjs');
const site = join(import.meta.dirname, 'fixtures/site');
const skip = process.env.UI_AUDIT_BROWSER === '1' ? false : 'set UI_AUDIT_BROWSER=1 to run the browser capture tests (needs bash browser.sh ensure)';

async function run(project, out, args = [], env = {}) {
  try {
    const r = await exec(process.execPath, [capture, '--map', project.mapPath, '--out', out, ...args], {
      cwd: project.dir,
      env: { ...process.env, UI_AUDIT_TEST_USER: 'admin', UI_AUDIT_TEST_PASSWORD: 'secret', ...env },
      timeout: 240000,
    });
    return { code: 0, stdout: r.stdout, stderr: r.stderr };
  } catch (e) {
    return { code: e.code, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

const rows = (out) => readFileSync(join(out, 'capture/capture.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const pick = (list, screen, state, width) => {
  const hit = list.filter((r) => r.screen === screen && r.state === state && (width === undefined || r.width === width));
  assert.ok(hit.length, `no result for ${screen}/${state}@${width}`);
  return hit[0];
};

describe('capture in a browser', { skip }, () => {
  let server;
  let url;
  let one;
  let out;
  let result;
  let list;
  const hits = {};

  test('examples/capture-row.json has the fields of a real row', () => {
    const row = list.find((r) => r.status === 'ok');
    const example = join(import.meta.dirname, '../examples/capture-row.json');
    const scrubbed = JSON.parse(JSON.stringify(row).replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:4200'));
    if (process.env.EXAMPLES_WRITE) writeFileSync(example, `${JSON.stringify(scrubbed, null, 2)}\n`);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(example, 'utf8'))).sort(), Object.keys(row).sort());
  });

  before(async () => {
    server = createServer((req, res) => {
      const path = new URL(req.url, 'http://x').pathname;
      hits[path] = (hits[path] ?? 0) + 1;
      if (path === '/api/ping') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end('{}');
      }
      if (path === '/api/fail') {
        res.writeHead(500, { 'content-type': 'application/json' });
        return res.end('{"error":"boom"}');
      }
      if (path === '/expire.html' && !/(^|;\s*)s=1/.test(req.headers.cookie ?? '')) {
        res.writeHead(302, { location: '/login.html' });
        return res.end();
      }
      const file = join(site, path.replace(/^\/+/, ''));
      if (!file.startsWith(site) || !existsSync(file) || !statSync(file).isFile()) {
        res.writeHead(404);
        return res.end('not found');
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(readFileSync(file));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${server.address().port}`;
    one = makeProject({ url, shared: false });
    out = join(one.dir, 'out');
    result = await run(one, out);
    assert.equal(result.code, 0, `first run failed:\n${result.stderr}\n${result.stdout}`);
    list = rows(out);
  });

  after(() => server?.close());

  test('wide overflows at 390, not at 1440', () => {
    assert.ok(pick(list, 'wide', 'default', 390).overflow.length > 0);
    assert.deepEqual(pick(list, 'wide', 'default', 1440).overflow, []);
  });

  test('raw i18n key is reported', () => {
    assert.ok(pick(list, 'key', 'default', 1440).rawKeys.includes('PEOPLE.LIST.TITLE'));
  });

  test('failing fetch is a 5xx request', () => {
    assert.ok(pick(list, 'fetch500', 'default', 1440).requests.some((r) => r.kind === '5xx'));
  });

  test('locator matching two elements is UNREACHED, not a click', () => {
    const r = pick(list, 'twice', 'open', 1440);
    assert.equal(r.status, 'UNREACHED');
    assert.match(r.reason, /locator .* matched 2/);
  });

  test('clean page is ok with a screenshot on disk', () => {
    const r = pick(list, 'ok', 'default', 1440);
    assert.equal(r.status, 'ok');
    assert.ok(r.screenshot && existsSync(r.screenshot.startsWith('/') ? r.screenshot : join(out, 'capture', r.screenshot)), `missing screenshot ${r.screenshot}`);
    const snapshot = readFileSync(join(out, 'capture', r.snapshot), 'utf8');
    assert.ok(snapshot.startsWith('<!DOCTYPE html>') && snapshot.includes('<base href=') && !/<script/i.test(snapshot), 'the snapshot is one file with no script');
  });

  test('route with :param and no sample is UNREACHED no param', () => {
    const r = pick(list, 'param', 'default', 1440);
    assert.equal(r.status, 'UNREACHED');
    assert.match(r.reason, /no param/);
  });

  test('write state on a non-shared instance is left to WALK', () => {
    assert.equal(pick(list, 'ok', 'save', 1440).status, 'WALK');
  });

  test('write state on a shared instance is SKIPPED: shared', async () => {
    const shared = makeProject({ url, shared: true });
    const sharedOut = join(shared.dir, 'out');
    const r = await run(shared, sharedOut);
    assert.equal(r.code, 0, r.stderr + r.stdout);
    const row = pick(rows(sharedOut), 'ok', 'save', 1440);
    assert.equal(row.status, 'SKIPPED');
    assert.match(row.reason, /shared/);
  });

  test('page behind a session is ok when signed in', () => {
    assert.equal(pick(list, 'expire', 'default', 1440).status, 'ok');
  });

  test('wrong password: expired page is UNREACHED signed out, never ok', async () => {
    const bad = makeProject({ url, shared: false });
    const badOut = join(bad.dir, 'out');
    await run(bad, badOut, [], { UI_AUDIT_TEST_PASSWORD: 'wrong' });
    const row = pick(rows(badOut), 'expire', 'default', 1440);
    assert.notEqual(row.status, 'ok');
    assert.equal(row.status, 'UNREACHED');
    assert.match(row.reason, /signed out/);
    assert.ok(rows(badOut).every((r) => r.status !== 'ok' || r.screen !== 'expire'));
  });

  test('last stdout line is the CAPTURE summary and matches the file', () => {
    const last = result.stdout.split('\n').filter(Boolean).pop();
    const m = last.match(/^CAPTURE: (\d+) ok, (\d+) unreached, (\d+) skipped, (\d+) to walk$/);
    assert.ok(m, `bad last line: ${last}`);
    const count = (s) => list.filter((r) => r.status === s).length;
    assert.deepEqual(m.slice(1).map(Number), [count('ok'), count('UNREACHED'), count('SKIPPED'), count('WALK')]);
  });

  test('rerun without --fresh appends nothing; --fresh rewrites', async () => {
    const file = join(out, 'capture/capture.jsonl');
    const before = readFileSync(file, 'utf8');
    const again = await run(one, out);
    assert.equal(again.code, 0, again.stderr + again.stdout);
    assert.equal(readFileSync(file, 'utf8'), before);

    const shot = join(out, 'capture', `admin/ok/default@1440.png`);
    const mtime = existsSync(shot) ? statSync(shot).mtimeMs : 0;
    const fresh = await run(one, out, ['--fresh']);
    assert.equal(fresh.code, 0, fresh.stderr + fresh.stdout);
    assert.equal(rows(out).length, list.length);
    if (mtime) assert.ok(statSync(shot).mtimeMs > mtime, 'screenshot not rewritten');
  });

  test('--area nosuch fails with a reason', async () => {
    const r = await run(one, join(one.dir, 'out-area'), ['--area', 'nosuch']);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr + r.stdout, /nosuch/);
  });
  const tolerantRows = (o) => readFileSync(join(o, 'capture/capture.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap((l) => {
    try { return [JSON.parse(l)]; } catch { return []; }
  });
  const shotOf = (o, row) => (row.screenshot.startsWith('/') ? row.screenshot : join(o, 'capture', row.screenshot));
  const mapOf = (...screens) => ({ asOf: null, app: '.', screens });
  const writeMap = (project, map) => writeFileSync(project.mapPath, JSON.stringify(map, null, 2));
  const summaryLine = /^CAPTURE: \d+ ok, \d+ unreached, \d+ skipped, \d+ to walk$/m;

  test('sign-in that never shows ready: run completes, role is UNREACHED signed out, login visited at most twice', async () => {
    const p = makeProject({ url, ready: '#app', viewports: [1440], map: mapOf(screenOf('ok'), screenOf('key')) });
    const o = join(p.dir, 'out');
    const before = hits['/login.html'] ?? 0;
    const r = await run(p, o, [], { UI_AUDIT_TEST_PASSWORD: 'wrong' });
    assert.equal(r.code, 0, r.stderr + r.stdout);
    assert.match(r.stdout, summaryLine);
    const got = rows(o);
    assert.ok(got.length > 0);
    for (const row of got) {
      assert.equal(row.status, 'UNREACHED', `${row.screen}/${row.state}`);
      assert.match(row.reason, /signed out/);
    }
    assert.ok((hits['/login.html'] ?? 0) - before <= 2, `login.html fetched ${(hits['/login.html'] ?? 0) - before} times`);
  });

  test('map role without an account never captures as ok and names the role', async () => {
    const map = mapOf(screenOf('ok', { roles: ['ghost'] }));
    const p = makeProject({ url, viewports: [1440], map });
    const o = join(p.dir, 'out');
    const r = await run(p, o);
    const text = r.stderr + r.stdout;
    assert.match(text, /ghost/);
    if (r.code === 0) {
      const got = rows(o).filter((x) => x.role === 'ghost');
      assert.ok(got.length > 0);
      assert.ok(got.every((x) => x.status === 'UNREACHED' && /ghost|account/.test(x.reason)));
    } else {
      assert.notEqual(r.code, 1, 'exit 1 is for a missing browser; a missing account is a usage error');
    }
  });

  test('page that polls forever is ok and finishes fast', async () => {
    const p = makeProject({ url, viewports: [1440], map: mapOf(screenOf('poll')) });
    const o = join(p.dir, 'out');
    const t = Date.now();
    const r = await run(p, o);
    const took = Date.now() - t;
    assert.equal(r.code, 0, r.stderr + r.stdout);
    assert.equal(pick(rows(o), 'poll', 'default', 1440).status, 'ok');
    assert.ok(took < 20000, `took ${took} ms`);
  });

  test('--fresh --area A keeps the rows of area B', async () => {
    const map = mapOf(screenOf('ok'), screenOf('ok2', { area: 'other', route: '/ok.html' }));
    const p = makeProject({ url, viewports: [1440], map });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    const first = rows(o);
    const other = first.filter((x) => x.screen === 'ok2');
    assert.ok(other.length && first.some((x) => x.screen === 'ok'));
    const r = await run(p, o, ['--fresh', '--area', 'site']);
    assert.equal(r.code, 0, r.stderr + r.stdout);
    const second = rows(o);
    assert.deepEqual(second.filter((x) => x.screen === 'ok2'), other);
    assert.equal(second.filter((x) => x.screen === 'ok').length, first.filter((x) => x.screen === 'ok').length);
    assert.ok(existsSync(shotOf(o, other[0])), 'area B screenshot removed');
  });

  test('truncated last line in capture.jsonl: next run exits 0 and appends parseable lines', async () => {
    const p = makeProject({ url, viewports: [1440], map: mapOf(screenOf('ok')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    const file = join(o, 'capture/capture.jsonl');
    writeFileSync(file, `${readFileSync(file, 'utf8')}{"screen":"x"`);
    writeMap(p, mapOf(screenOf('ok'), screenOf('key')));
    const r = await run(p, o);
    assert.equal(r.code, 0, r.stderr + r.stdout);
    assert.match(r.stdout, summaryLine);
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
    const bad = lines.findIndex((l) => l === '{"screen":"x"');
    const after = bad < 0 ? lines : lines.slice(bad + 1);
    for (const l of after) assert.doesNotThrow(() => JSON.parse(l), `unparseable line: ${l}`);
    assert.ok(tolerantRows(o).some((x) => x.screen === 'key'), 'new rows missing');
  });

  test('--fresh removes the screenshot of a state that is no longer ok', async () => {
    const state = (click) => ({ id: 'btn', kind: 'dialog', reach: [{ click }], write: false });
    const p = makeProject({ url, viewports: [1440], map: mapOf(screenOf('dialog', { states: [state('role=button[name=Menu]')] })) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    const old = pick(rows(o), 'dialog', 'btn', 1440);
    assert.equal(old.status, 'ok');
    const png = shotOf(o, old);
    assert.ok(existsSync(png));
    writeMap(p, mapOf(screenOf('dialog', { states: [state('role=button[name=Nope]')] })));
    assert.equal((await run(p, o, ['--fresh'])).code, 0);
    const now = pick(rows(o), 'dialog', 'btn', 1440);
    assert.equal(now.status, 'UNREACHED');
    assert.ok(!existsSync(png), 'stale screenshot still on disk');
  });

  test('reach: click opens a dialog after 500 ms, second step clicks inside it', async () => {
    const reach = [{ click: 'role=button[name=Menu]' }, { click: 'role=button[name=Confirm]' }];
    const map = mapOf(screenOf('dialog', { states: [{ id: 'confirm', kind: 'dialog', reach, write: false }] }));
    const p = makeProject({ url, viewports: [1440], map });
    const o = join(p.dir, 'out');
    const r = await run(p, o);
    assert.equal(r.code, 0, r.stderr + r.stdout);
    const row = pick(rows(o), 'dialog', 'confirm', 1440);
    assert.doesNotMatch(row.reason ?? '', /matched 0/);
    assert.equal(row.status, 'ok');
  });

  test('--instance picks that instance; unknown name exits 2 with a reason', async () => {
    const env = { userEnv: 'UI_AUDIT_TEST_USER', passwordEnv: 'UI_AUDIT_TEST_PASSWORD' };
    const p = makeProject({
      url,
      viewports: [1440],
      map: mapOf(screenOf('ok')),
      instances: [
        { name: 'dead', url: 'http://127.0.0.1:1', shared: false },
        { name: 'local', url, shared: false },
      ],
      accounts: [
        { role: 'admin', instance: 'dead', ...env },
        { role: 'admin', instance: 'local', ...env },
      ],
    });
    const o = join(p.dir, 'out');
    const r = await run(p, o, ['--instance', 'local']);
    assert.equal(r.code, 0, r.stderr + r.stdout);
    assert.equal(pick(rows(o), 'ok', 'default', 1440).status, 'ok');

    const bad = await run(p, join(p.dir, 'out-bad'), ['--instance', 'nosuch']);
    assert.equal(bad.code, 2, bad.stderr + bad.stdout);
    assert.match(bad.stderr + bad.stdout, /nosuch/);
  });

  const lastRow = (o, screen, state, width = 1440) => {
    const hit = rows(o).filter((r) => r.screen === screen && r.state === state && r.width === width);
    assert.ok(hit.length, `no result for ${screen}/${state}@${width}`);
    return hit[hit.length - 1];
  };

  test('shared instance: state with no write field and a click is SKIPPED shared, the click never happens', async () => {
    const map = mapOf(screenOf('clicker', {
      states: [
        { id: 'default', kind: 'page', reach: [], write: false },
        { id: 'remove', kind: 'dialog', reach: [{ click: 'role=button[name=Remove]' }] },
      ],
    }));
    const p = makeProject({ url, shared: true, viewports: [1440], map });
    const o = join(p.dir, 'out');
    const before = hits['/api/clicked'] ?? 0;
    const r = await run(p, o);
    assert.equal(r.code, 0, r.stderr + r.stdout);
    const row = pick(rows(o), 'clicker', 'remove', 1440);
    assert.equal(row.status, 'SKIPPED');
    assert.match(row.reason, /shared/);
    assert.equal((hits['/api/clicked'] ?? 0) - before, 0, 'the button was clicked');
  });

  test('state with no write field on a non-shared instance is left to WALK', async () => {
    const map = mapOf(screenOf('clicker', {
      states: [{ id: 'remove', kind: 'dialog', reach: [{ click: 'role=button[name=Remove]' }] }],
    }));
    const p = makeProject({ url, shared: false, viewports: [1440], map });
    const o = join(p.dir, 'out');
    const before = hits['/api/clicked'] ?? 0;
    assert.equal((await run(p, o)).code, 0);
    assert.equal(pick(rows(o), 'clicker', 'remove', 1440).status, 'WALK');
    assert.equal((hits['/api/clicked'] ?? 0) - before, 0, 'the button was clicked');
  });

  test('rerun into the same out with another instance and no --fresh: exit 2 holds results of instance', async () => {
    const env = { userEnv: 'UI_AUDIT_TEST_USER', passwordEnv: 'UI_AUDIT_TEST_PASSWORD' };
    const p = makeProject({
      url,
      viewports: [1440],
      map: mapOf(screenOf('ok')),
      instances: [{ name: 'a', url, shared: false }, { name: 'b', url, shared: false }],
      accounts: [{ role: 'admin', instance: 'a', ...env }, { role: 'admin', instance: 'b', ...env }],
    });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o, ['--instance', 'a'])).code, 0);
    assert.ok(rows(o).every((r) => r.instance === 'a'), 'rows carry the instance');
    const before = readFileSync(join(o, 'capture/capture.jsonl'), 'utf8');
    const r = await run(p, o, ['--instance', 'b']);
    assert.equal(r.code, 2, r.stderr + r.stdout);
    assert.match(r.stderr + r.stdout, /holds results of instance/);
    assert.equal(readFileSync(join(o, 'capture/capture.jsonl'), 'utf8'), before);
    const fresh = await run(p, o, ['--instance', 'b', '--fresh']);
    assert.equal(fresh.code, 0, fresh.stderr + fresh.stdout);
  });

  test('rows with no instance field are another instance: exit 2', async () => {
    const p = makeProject({ url, viewports: [1440], map: mapOf(screenOf('ok')) });
    const o = join(p.dir, 'out');
    mkdirSync(join(o, 'capture'), { recursive: true });
    writeFileSync(join(o, 'capture/capture.jsonl'), `${JSON.stringify({ screen: 'ok', state: 'default', role: 'admin', width: 1440, status: 'ok' })}\n`);
    const r = await run(p, o);
    assert.equal(r.code, 2, r.stderr + r.stdout);
    assert.match(r.stderr + r.stdout, /holds results of instance/);
  });

  test('uncaught page error lands in console as "error: <message>"', async () => {
    const p = makeProject({ url, viewports: [1440], map: mapOf(screenOf('throws')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    const row = pick(rows(o), 'throws', 'default', 1440);
    assert.ok(row.console.some((c) => /^error: .*uncaught-fixture-boom/.test(c)), JSON.stringify(row.console));
  });

  test('overflow: table inside overflow-x:auto and ellipsis text are not flagged; the wide page still is', async () => {
    const p = makeProject({ url, viewports: [390], map: mapOf(screenOf('scroller'), screenOf('wide')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    assert.deepEqual(pick(rows(o), 'scroller', 'default', 390).overflow, []);
    assert.ok(pick(rows(o), 'wide', 'default', 390).overflow.length > 0);
  });

  test('rerun without --fresh retries "signed out" rows but not other UNREACHED reasons', async () => {
    const p = makeProject({ url, viewports: [1440], map: mapOf(screenOf('ok'), screenOf('key'), screenOf('twice')) });
    const o = join(p.dir, 'out');
    mkdirSync(join(o, 'capture'), { recursive: true });
    const base = { role: 'admin', width: 1440, state: 'default', instance: 'local', status: 'UNREACHED' };
    const seeded = [
      { ...base, screen: 'ok', reason: 'signed out' },
      { ...base, screen: 'key', reason: 'timed out after 45 s' },
      { ...base, screen: 'twice', reason: 'locator role=button[name=Open] matched 2' },
    ];
    writeFileSync(join(o, 'capture/capture.jsonl'), seeded.map((r) => `${JSON.stringify(r)}\n`).join(''));
    const r = await run(p, o);
    assert.equal(r.code, 0, r.stderr + r.stdout);
    assert.equal(lastRow(o, 'ok', 'default').status, 'ok');
    assert.equal(lastRow(o, 'key', 'default').status, 'ok');
    assert.equal(lastRow(o, 'twice', 'default').status, 'UNREACHED');
    assert.match(lastRow(o, 'twice', 'default').reason, /matched 2/);
  });

  test('a stale "signed out" row for a role is not retried when its reason is something else (kept as seeded)', async () => {
    const p = makeProject({ url, viewports: [1440], map: mapOf(screenOf('ok')) });
    const o = join(p.dir, 'out');
    mkdirSync(join(o, 'capture'), { recursive: true });
    const seeded = { role: 'admin', width: 1440, state: 'default', instance: 'local', status: 'UNREACHED', screen: 'ok', reason: 'no param' };
    writeFileSync(join(o, 'capture/capture.jsonl'), `${JSON.stringify(seeded)}\n`);
    assert.equal((await run(p, o)).code, 0);
    assert.deepEqual(rows(o), [seeded]);
  });

  test('shared instance: page state with empty reach and no write field is captured ok', async () => {
    const p = makeProject({ url, shared: true, viewports: [1440], map: mapOf(screenOf('ok', { states: [{ id: 'default', kind: 'page', reach: [] }] })) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    assert.equal(pick(rows(o), 'ok', 'default', 1440).status, 'ok');
  });

  test('shared instance: page state with a click reach and no write field still counts as a write', async () => {
    const map = mapOf(screenOf('clicker', { states: [{ id: 'default', kind: 'page', reach: [{ click: 'role=button[name=Remove]' }] }] }));
    const p = makeProject({ url, shared: true, viewports: [1440], map });
    const o = join(p.dir, 'out');
    const before = hits['/api/clicked'] ?? 0;
    assert.equal((await run(p, o)).code, 0);
    assert.equal(pick(rows(o), 'clicker', 'default', 1440).status, 'SKIPPED');
    assert.equal((hits['/api/clicked'] ?? 0) - before, 0);
  });

  test('overflow: wide block inside a full-viewport overflow:auto container is flagged', async () => {
    const p = makeProject({ url, viewports: [390], map: mapOf(screenOf('material')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    assert.ok(pick(rows(o), 'material', 'default', 390).overflow.length > 0);
  });

  test('--area B rerun keeps the signed-out rows of area A untouched', async () => {
    const map = mapOf(screenOf('ok'), screenOf('key', { area: 'other' }));
    const p = makeProject({ url, viewports: [1440], map });
    const o = join(p.dir, 'out');
    mkdirSync(join(o, 'capture'), { recursive: true });
    const base = { role: 'admin', width: 1440, state: 'default', instance: 'local', status: 'UNREACHED', reason: 'signed out' };
    const a = { ...base, screen: 'ok' };
    writeFileSync(join(o, 'capture/capture.jsonl'), [a, { ...base, screen: 'key' }].map((r) => `${JSON.stringify(r)}\n`).join(''));
    const r = await run(p, o, ['--area', 'other']);
    assert.equal(r.code, 0, r.stderr + r.stdout);
    assert.deepEqual(rows(o).filter((x) => x.screen === 'ok'), [a]);
    assert.equal(lastRow(o, 'key', 'default').status, 'ok');
  });

  test('overflow: side-mode shell content wider than its area is flagged at 1440 and 1024', async () => {
    const p = makeProject({ url, viewports: [1440, 1024], map: mapOf(screenOf('sidemode')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    for (const w of [1440, 1024]) assert.ok(pick(rows(o), 'sidemode', 'default', w).overflow.length > 0, `not flagged at ${w}`);
  });

  test('overflow: tall table in an overflow-x:auto wrapper is not flagged at 390', async () => {
    const p = makeProject({ url, viewports: [390], map: mapOf(screenOf('tallwrap')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    assert.deepEqual(pick(rows(o), 'tallwrap', 'default', 390).overflow, []);
  });

  test('geometry: crowded rows, text flush under a list, a note at the weight of the name, cut text; small controls only at phone width', async () => {
    const p = makeProject({ url, viewports: [1440, 390], map: mapOf(screenOf('geometry')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    const at = (width) => pick(rows(o), 'geometry', 'default', width).geometry.map((g) => `${g.rule} ${g.selector}`).sort();
    const wide = ['copy-flush-under-list #flush', 'note-in-row-weight #bad > div:nth-of-type(2) > span:nth-of-type(2)', 'row-crowding #bad > div:nth-of-type(2)', 'text-clipped #cut'];
    assert.deepEqual(at(1440), wide);
    assert.deepEqual(at(390), [...wide, 'small-hit-area button:nth-of-type(1)'].sort());
    const crowded = pick(rows(o), 'geometry', 'default', 1440).geometry.find((g) => g.rule === 'row-crowding');
    assert.equal(crowded.measured, 2);
    assert.equal(crowded.threshold, 8);
    assert.match(crowded.sentence, /^a 2-line row leaves 2px between its text and its (top|bottom) edge \(under 8px\)$/);
  });

  test('geometry: text under 11 px, and headings nearer to the block before them when there are two', async () => {
    const p = makeProject({ url, viewports: [1440], map: mapOf(screenOf('type')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    const row = pick(rows(o), 'type', 'default', 1440);
    assert.deepEqual(row.geometry.map((g) => `${g.rule} ${g.selector}`).sort(), ['heading-rhythm #a', 'heading-rhythm #b', 'undersized-text #small']);
    const late = row.geometry.find((g) => g.selector === '#a');
    assert.equal(late.measured, 4);
    assert.equal(late.threshold, 24);
    assert.deepEqual(row.standIns.sort(), ['Lorem ipsum dolor sit amet', 'undefined']);
  });

  test('interaction: no focus style, focus under a fixed bar, a hover that moves the next element; a field and a transform are not flagged', async () => {
    const p = makeProject({ url, viewports: [1440], map: mapOf(screenOf('interact')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    const found = pick(rows(o), 'interact', 'default', 1440).geometry;
    assert.deepEqual(found.map((g) => `${g.rule} ${g.selector}`).sort(), ['focus-hidden #low', 'focus-not-visible #bare', 'hover-shift #bold']);
    assert.match(found.find((g) => g.rule === 'focus-hidden').sentence, /under #bar at \d of 5 points/);
    assert.match(found.find((g) => g.rule === 'hover-shift').sentence, /moves #next by \d/);
  });

  test('interaction: with a layer open the walk stays in it, and a control behind the layer is not a hidden focus', async () => {
    const p = makeProject({ url, viewports: [1440], map: mapOf(screenOf('layer')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    assert.deepEqual(pick(rows(o), 'layer', 'default', 1440).geometry, []);
  });

  test('interaction: a clear backdrop over a control hides nothing', async () => {
    const p = makeProject({ url, viewports: [1440], map: mapOf(screenOf('backdrop')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    assert.deepEqual(pick(rows(o), 'backdrop', 'default', 1440).geometry, []);
  });

  test('geometry: a page with no list and no small control has no rows', async () => {
    const p = makeProject({ url, viewports: [390], map: mapOf(screenOf('ok')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    assert.deepEqual(pick(rows(o), 'ok', 'default', 390).geometry, []);
  });

  test('first viewport row carries styles: button sigs, colours and font sizes; other widths have none', async () => {
    const p = makeProject({ url, viewports: [1440, 390], map: mapOf(screenOf('styles')) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    const wide = pick(rows(o), 'styles', 'default', 1440);
    assert.ok(wide.styles, 'no styles on the 1440 row');
    const sigs = wide.styles.buttons.map((b) => b.sig);
    assert.equal(sigs.length, 3);
    for (const sig of sigs) assert.match(sig, /^#[0-9a-f]{6}\|#[0-9a-f]{6}\|\d+px\|\d+px\|\d+\|\d+px$/);
    assert.equal(new Set(sigs).size, 2);
    assert.ok(wide.styles.buttons.every((b) => typeof b.selector === 'string' && b.selector));
    assert.ok(sigs.some((s) => s.startsWith('#55679c|')));
    assert.ok('#55679c' in wide.styles.colors, JSON.stringify(wide.styles.colors));
    assert.ok('#e91e63' in wide.styles.colors, JSON.stringify(wide.styles.colors));
    const sizes = Object.keys(wide.styles.fonts);
    assert.ok(sizes.some((k) => k.startsWith('14px ')), sizes.join());
    assert.ok(sizes.some((k) => k.startsWith('22px ')), sizes.join());
    assert.equal(pick(rows(o), 'styles', 'default', 390).styles, undefined);
    const census = (width) => pick(rows(o), 'styles', 'default', width).census;
    assert.deepEqual(census(1440).filter((i) => i.type === 'button').map((i) => [i.sig, i.source, i.n, i.text]), [['#eeeeee|#222222|none|r4|14px|400|h36', 'raw', 2, 'One'], ['#55679c|#ffffff|none|r8|14px|400|h36', 'raw', 1, 'Three']]);
    assert.deepEqual(census(1440).filter((i) => i.type === 'heading').map((i) => i.sig), ['h1|14px|700|#333333']);
    assert.ok(census(390).some((i) => i.type === 'button'), 'no census on the 390 row');
  });

  const stylesOf = async (id) => {
    const p = makeProject({ url, viewports: [1440], map: mapOf(screenOf(id)) });
    const o = join(p.dir, 'out');
    assert.equal((await run(p, o)).code, 0);
    const r = pick(rows(o), id, 'default', 1440);
    assert.ok(r.styles, `no styles on ${id}`);
    return r.styles;
  };

  test('styles: oklch and color() colours are drawn to #rrggbb', async () => {
    const st = await stylesOf('colorspaces');
    const hex = /^#[0-9a-f]{6}$/;
    for (const k of Object.keys(st.colors)) assert.match(k, hex);
    for (const b of st.buttons) for (const c of b.sig.split('|').slice(0, 2)) assert.match(c, hex, b.sig);
    const near = (k) => [1, 3, 5].every((i, n) => Math.abs(parseInt(k.slice(i, i + 2), 16) - [0x54, 0x66, 0x9c][n]) <= 1);
    assert.ok(Object.keys(st.colors).some(near), Object.keys(st.colors).join());
  });

  test('styles: disabled, aria-disabled, icon-only, role=button and in-grid buttons are not listed', async () => {
    const st = await stylesOf('buttons');
    assert.equal(st.buttons.length, 1, JSON.stringify(st.buttons));
    assert.ok(st.buttons[0].sig.startsWith('#55679c|'));
  });

  test('styles: border-radius 50% stays a percentage in the sig', async () => {
    const st = await stylesOf('radius');
    assert.equal(st.buttons.length, 1);
    assert.ok(st.buttons[0].sig.includes('50%'), st.buttons[0].sig);
    assert.ok(!st.buttons[0].sig.includes('50px'), st.buttons[0].sig);
  });

  test('styles: no element cap, a colour after 2500 divs is still counted', async () => {
    const st = await stylesOf('manydivs');
    assert.ok('#e91e63' in st.colors, Object.keys(st.colors).join());
  });

  test('styles: mat-icon-button, mat-fab and mat-mini-fab with icon text are not listed', async () => {
    const st = await stylesOf('materialbtns');
    assert.equal(st.buttons.length, 1, JSON.stringify(st.buttons));
    assert.ok(st.buttons[0].sig.startsWith('#55679c|'));
  });

  test('styles: a low-alpha colour is not counted, an opaque one is', async () => {
    const st = await stylesOf('alpha');
    assert.ok('#55679c' in st.colors, Object.keys(st.colors).join());
    const extra = Object.keys(st.colors).filter((k) => !['#55679c', '#000000', '#ffffff'].includes(k));
    assert.deepEqual(extra, [], `low-alpha colour counted: ${JSON.stringify(st.colors)}`);
  });
});
