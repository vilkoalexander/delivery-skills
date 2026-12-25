import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { promisify } from 'node:util';
import { censusScript } from '../../ui-audit/scripts/checks.mjs';
import { loadBrowser } from '../scripts/lib/stories.mjs';
import { project, readJson, run, script, SKILL, write } from './helpers.mjs';

const exec = promisify(execFile);
const browserDir = spawnSync('bash', [join(SKILL, '../delivery-pipeline/scripts/browser.sh'), 'path'], { encoding: 'utf8' }).stdout.trim();
const skip = existsSync(join(browserDir, 'node_modules/playwright')) ? false : 'browser not installed — run bash skills/delivery-pipeline/scripts/browser.sh ensure';
const MAP = '.delivery-skills/ui-map.json';
const screenOf = (id) => ({ id, area: 'site', route: `/${id}.html`, params: {}, component: `site/${id}.html`, roles: ['admin'], states: [{ id: 'default', kind: 'page', reach: [], write: false }] });
const PEOPLE = 'local/people/default/admin/1280';

describe('screens: a real capture of two screens', { skip }, () => {
  let server;
  let dir;
  const edit = (file, from, to) => {
    const text = readFileSync(join(dir, 'site', file), 'utf8');
    assert.ok(text.includes(from), `${file} has no ${from}`);
    write(dir, { [`site/${file}`]: text.replace(from, to) });
  };
  // The server of the test runs in this process, so the script cannot be a synchronous child.
  const screens = async (...args) => {
    const env = { ...process.env, UI_AUDIT_LAYER: '', DESIGN_SYSTEM_CAPTURE: '', SCREENS_TEST_USER: 'admin', SCREENS_TEST_PASSWORD: 'secret' };
    try {
      const done = await exec(process.execPath, [script('screens.mjs'), ...args, '--out', 'out'], { cwd: dir, env, timeout: 240000 });
      return { code: 0, out: done.stdout, all: done.stdout + done.stderr };
    } catch (error) {
      return { code: error.code, out: error.stdout ?? '', all: `${error.stdout ?? ''}${error.stderr ?? ''}` };
    }
  };
  const rows = () => Object.fromEntries(readJson(dir, 'out/screens.json').map((row) => [row.key, row]));

  before(async () => {
    dir = project({ 'out/proposal.json': { merges: [{ id: 'colour-1', family: 'colour', into: '#6A757B', intoName: 'slate', values: [{ value: '#757575', props: ['background'] }] }] } });
    cpSync(join(SKILL, 'tests/fixtures/screens/site'), join(dir, 'site'), { recursive: true });
    server = createServer((request, response) => {
      const file = join(dir, 'site', new URL(request.url, 'http://local').pathname);
      if (!existsSync(file) || !statSync(file).isFile()) { response.writeHead(404); return response.end(); }
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return response.end(readFileSync(file));
    });
    await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
    const url = `http://127.0.0.1:${server.address().port}`;
    write(dir, {
      '.delivery-skills/verify.md': `# Verify recipe\n\nSurface: web app at ${url}\n`,
      '.delivery-skills/ui-audit.json': {
        viewports: [1280, 390],
        seed: 'npm run seed',
        instances: [{ name: 'local', url, shared: false }],
        accounts: [{ role: 'admin', instance: 'local', userEnv: 'SCREENS_TEST_USER', passwordEnv: 'SCREENS_TEST_PASSWORD' }],
        signIn: { url: '/login.html', fill: { '#user': '$USER', '#pass': '$PASSWORD' }, submit: 'role=button[name=Submit]', ready: 'role=heading[name=People]' },
      },
      [MAP]: { asOf: null, app: '.', screens: [screenOf('people'), screenOf('orders')] },
    });
    assert.equal(spawnSync(process.execPath, [join(SKILL, '../delivery-pipeline/scripts/artifacts.mjs'), 'put', 'ui-map', MAP], { cwd: dir }).status, 0);
    assert.equal(run(dir, 'state.mjs', ['approve', 'design', '--out', 'out']).code, 0);
    const done = await screens('baseline');
    assert.deepEqual([done.code, done.all], [0, 'SCREENS: baseline of 4 states, 0 not compared\n']);
  });

  test('the capture of the screens is not the capture of the audit', () => {
    const got = spawnSync(process.execPath, [join(SKILL, '../delivery-pipeline/scripts/artifacts.mjs'), 'get', 'ui-capture'], { cwd: dir, encoding: 'utf8' });
    assert.deepEqual([got.status, got.stderr], [1, 'ARTIFACT: no record of ui-capture\n']);
    assert.ok(existsSync(join(dir, 'out/screens/baseline/capture/capture.jsonl')));
  });

  after(() => { server?.closeAllConnections(); server?.close(); });

  test('nothing changed: each state is the same, with 0 pixels', async () => {
    const done = await screens('compare', '--named', '');
    assert.deepEqual([done.code, done.all], [0, 'SCREENS: 4 same, 0 explained, 0 changed, 0 unreached, 0 not compared\n']);
    assert.deepEqual(Object.values(rows()).map((row) => row.pixels), [0, 0, 0, 0]);
  });

  test('a new colour of a button fails when the other screen is named, and passes with the merge when its screen is named', async () => {
    edit('people.html', 'background: #757575', 'background: #6a757b');
    const other = await screens('compare', '--named', 'orders');
    assert.equal(other.code, 1, other.all);
    assert.deepEqual(other.out.split('\n').slice(0, 3), [
      'CHANGED: local/people/default/admin/1280 — button: #757575 → #6a757b',
      'CHANGED: local/people/default/admin/390 — button: #757575 → #6a757b',
      'SCREENS: 2 same, 0 explained, 2 changed, 0 unreached, 0 not compared',
    ]);
    const named = await screens('compare', '--named', 'people');
    assert.deepEqual([named.code, named.out.split('\n').slice(0, 3)], [0, [
      'EXPLAINED: local/people/default/admin/1280 — button: #757575 → #6a757b (merge colour-1)',
      'EXPLAINED: local/people/default/admin/390 — button: #757575 → #6a757b (merge colour-1)',
      'SCREENS: 2 same, 2 explained, 0 changed, 0 unreached, 0 not compared',
    ]]);
    assert.ok(rows()[PEOPLE].pixels > 0);
    assert.equal(rows()['local/orders/default/admin/1280'].pixels, 0);
  });

  test('accept makes the named screen the baseline; then a change that only the pixels show fails', async () => {
    const accepted = await screens('accept', '--named', 'people');
    assert.deepEqual([accepted.code, accepted.all], [0, 'ACCEPT: 2 states of people in out/screens/baseline\n']);
    edit('orders.html', '<main>', '<main><div style="width: 20px; height: 10px; background: #cc0000"></div>');
    const done = await screens('compare', '--named', 'people,orders');
    assert.equal(done.code, 1, done.all);
    const found = rows();
    assert.deepEqual([found[PEOPLE].status, found[PEOPLE].pixels], ['same', 0]);
    const orders = found['local/orders/default/admin/1280'];
    assert.deepEqual([orders.status, orders.changes], ['changed', [{ type: 'pixels', was: '0', now: String(orders.pixels) }]]);
    assert.ok(orders.pixels >= 200);
    assert.match(done.out, /^CHANGED: local\/orders\/default\/admin\/1280 — pixels: 0 → \d+$/m);
  });

  test('settle: pixels that no merge explains keep the baseline; a merge on each screen becomes the baseline', async () => {
    const moved = await screens('settle');
    assert.equal(moved.code, 1, moved.all);
    assert.match(moved.out, /^SCREENS: not settled, the baseline stays — 2 same, 0 explained, 2 changed, 0 unreached, 0 not compared$/m);
    edit('orders.html', '<main><div style="width: 20px; height: 10px; background: #cc0000"></div>', '<main>');
    edit('orders.html', 'background: #757575', 'background: #6a757b');
    const done = await screens('settle');
    assert.deepEqual([done.code, done.out.split('\n').slice(-2)[0]], [0, 'SCREENS: settled — 2 same, 2 explained'], done.all);
    assert.ok(rows()['local/orders/default/admin/1280'].pixels > 0);
    const after = await screens('compare', '--named', '');
    assert.deepEqual([after.code, after.all], [0, 'SCREENS: 4 same, 0 explained, 0 changed, 0 unreached, 0 not compared\n']);
  });

  test('a state that the capture reached before and does not reach now is unreached', async () => {
    write(dir, { [MAP]: { asOf: null, app: '.', screens: [screenOf('people'), { ...screenOf('orders'), states: [{ id: 'default', kind: 'dialog', reach: [{ click: 'role=button[name=Open]' }], write: false }] }] } });
    const done = await screens('compare', '--named', 'orders');
    assert.equal(done.code, 1, done.all);
    assert.match(done.out, /^UNREACHED: local\/orders\/default\/admin\/1280 — locator role=button\[name=Open\] matched 0$/m);
    assert.match(done.out, /^SCREENS: 2 same, 0 explained, 0 changed, 2 unreached, 0 not compared$/m);
  });
});

describe('screens: the sizing of the census on a shared instance', { skip }, () => {
  let server;
  let dir;
  const edit = (from, to) => {
    const text = readFileSync(join(dir, 'site/sizing.html'), 'utf8');
    assert.ok(text.includes(from), `no ${from}`);
    write(dir, { 'site/sizing.html': text.replace(from, to) });
  };
  const screens = async (...args) => {
    const env = { ...process.env, UI_AUDIT_LAYER: '', DESIGN_SYSTEM_CAPTURE: '', SCREENS_TEST_USER: 'admin', SCREENS_TEST_PASSWORD: 'secret' };
    try {
      const done = await exec(process.execPath, [script('screens.mjs'), ...args, '--out', 'out'], { cwd: dir, env, timeout: 240000 });
      return { code: 0, out: done.stdout, all: done.stdout + done.stderr };
    } catch (error) {
      return { code: error.code, out: error.stdout ?? '', all: `${error.stdout ?? ''}${error.stderr ?? ''}` };
    }
  };
  const SHARED = ' · pixels: not compared — the instance is shared';

  before(async () => {
    dir = project({ 'out/proposal.json': { merges: [] } });
    cpSync(join(SKILL, 'tests/fixtures/screens/site'), join(dir, 'site'), { recursive: true });
    server = createServer((request, response) => {
      const file = join(dir, 'site', new URL(request.url, 'http://local').pathname);
      if (!existsSync(file) || !statSync(file).isFile()) { response.writeHead(404); return response.end(); }
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return response.end(readFileSync(file));
    });
    await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
    const url = `http://127.0.0.1:${server.address().port}`;
    write(dir, {
      '.delivery-skills/verify.md': `# Verify recipe\n\nSurface: web app at ${url}\n`,
      '.delivery-skills/ui-audit.json': {
        viewports: [1280],
        instances: [{ name: 'first', url: 'http://127.0.0.1:1', shared: false }, { name: 'team', url, shared: true }],
        accounts: [{ role: 'admin', instance: 'team', userEnv: 'SCREENS_TEST_USER', passwordEnv: 'SCREENS_TEST_PASSWORD' }],
        signIn: { url: '/login.html', fill: { '#user': '$USER', '#pass': '$PASSWORD' }, submit: 'role=button[name=Submit]', ready: 'role=heading[name=People]' },
      },
      [MAP]: { asOf: null, app: '.', screens: [screenOf('sizing')] },
    });
    assert.equal(spawnSync(process.execPath, [join(SKILL, '../delivery-pipeline/scripts/artifacts.mjs'), 'put', 'ui-map', MAP], { cwd: dir }).status, 0);
    const done = await screens('baseline', '--instance', 'team');
    assert.deepEqual([done.code, done.all], [0, 'SCREENS: baseline of 1 states, 0 not compared\n']);
  });

  after(() => { server?.closeAllConnections(); server?.close(); });

  test('the census says which sizes the stylesheet fixes, with a short and a long label', () => {
    const [row] = readFileSync(join(dir, 'out/screens/baseline/capture/capture.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
    assert.equal(row.instance, 'team');
    const sizing = Object.fromEntries(row.census.filter((item) => item.sizing).map((item) => [`${item.type} ${item.text}`, `${item.sizing.width} ${item.sizing.height}`]));
    assert.deepEqual(sizing, {
      'button OK': 'content content',
      'button Add a new person to the list': 'content content',
      'button Go': 'fixed fixed',
      'button Go to the next page of the people': 'fixed fixed',
      'button Min': 'fixed content',
      'tab A clipped label of a tab in a cell': 'fixed fixed',
      'field Name': 'fixed fixed',
      'field Note': 'content content',
      'dialog Fit width': 'content content',
      'dialog Set width': 'fixed content',
    });
    assert.deepEqual(row.census.filter((item) => !item.sizing).map((item) => item.type), ['heading', 'table']);
    assert.deepEqual(row.geometry, []);
  });

  test('the census leaves the text and the scroll position of the page as they were', async () => {
    const browser = await loadBrowser().chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 200 } });
      await page.goto(`http://127.0.0.1:${server.address().port}/sizing.html`);
      const state = () => page.evaluate(() => { scrollTo(0, 9999); return [document.body.innerHTML, document.querySelector('textarea').value, scrollY]; });
      const was = await state();
      const census = await page.evaluate(`(() => {${censusScript}})()`);
      assert.ok(was[2] > 0 && census.some((item) => item.sizing?.height === 'content'));
      assert.deepEqual(await page.evaluate(() => [document.body.innerHTML, document.querySelector('textarea').value, scrollY]), was);
    } finally {
      await browser.close();
    }
  });

  test('a command for the first instance stops: the baseline is of the instance team', async () => {
    const done = await screens('compare', '--named', '');
    assert.deepEqual([done.code, done.all], [1, 'COULD NOT RUN: the baseline is of the instance team and this capture is of the instance first — capture the instance team, or run screens.mjs baseline --fresh\n']);
  });

  test('other records are the same: a label on two lines, a longer note, a wider dialog, a text that is cut', async () => {
    edit('>OK<', '>OK<br>then<');
    edit('>Min<', '>Min of two lines<');
    edit('>Note</textarea>', '>Note\nof\nthree lines</textarea>');
    edit('>Fit width<', '>Fit a width that is much wider<');
    edit('<p>Set width</p>', '<p>Set width</p><div style="overflow: hidden; white-space: nowrap">A text that the dialog cuts off because it is longer than the dialog</div>');
    const done = await screens('compare', '--named', '', '--instance', 'team');
    assert.deepEqual([done.code, done.all], [0, `SCREENS: 1 same, 0 explained, 0 changed, 0 unreached, 0 not compared${SHARED}\n`]);
    assert.match(readFileSync(join(dir, 'out/screens/now/capture/capture.jsonl'), 'utf8'), /"rule":"text-clipped"/);
  });

  test('a size that the stylesheet fixes and that is different now is changed', async () => {
    edit('.fixed { background: #303030; height: 40px;', '.fixed { background: #303030; height: 48px;');
    edit('input { height: 32px;', 'input { height: 44px;');
    edit('.set { width: 300px; }', '.set { width: 340px; }');
    const done = await screens('compare', '--named', '', '--instance', 'team');
    assert.deepEqual([done.code, done.out.split('\n')[0]], [1, 'CHANGED: team/sizing/default/admin/1280 — field: h32 → h44; button: h40 → h48; dialog: w300 → w340']);
  });
});
