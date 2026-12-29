import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { screenOf } from './helpers/capture-project.mjs';

const here = import.meta.dirname;
const SCREENS = join(here, '../../design-system/scripts/screens.mjs');
const FAKE = join(here, '../../design-system/tests/fixtures/screens/capture.mjs');
const SIG = '#757575|#ffffff|none|r4|14px|500|h36';
const row = (screen, role) => ({ screen, state: 'default', role, width: 1440, instance: 'local', status: 'ok', screenshot: `${role}/${screen}/default@1440.png`, census: [{ type: 'button', sig: SIG, source: 'raw', n: 1, text: 'Add' }], geometry: [] });
const instances = (port) => [{ name: 'local', url: `http://127.0.0.1:${port}`, shared: true }];

// A project with two apps: the default one with an account, and `site` with no sign-in.
function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ui-audit-app-')));
  spawnSync('git', ['init', '-q'], { cwd: dir });
  const write = (file, body) => {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), typeof body === 'string' ? body : `${JSON.stringify(body, null, 2)}\n`);
  };
  write('.delivery-skills/verify.md', '# Verify recipe\n\nSurface: web app at http://127.0.0.1:1\n');
  write('.delivery-skills/ui-audit.json', { viewports: [1440], instances: instances(1), accounts: [{ role: 'admin', instance: 'local', userEnv: 'U', passwordEnv: 'P' }] });
  write('.delivery-skills/ui-map.json', { asOf: null, app: 'admin', screens: [screenOf('people')] });
  write('.delivery-skills/ui-audit.site.json', { viewports: [390], instances: instances(2) });
  write('.delivery-skills/ui-map.site.json', { asOf: null, app: 'site', screens: [screenOf('home', { roles: ['visitor'] })] });
  return { dir, write };
}
const run = (dir, file, args, env = {}) => {
  const done = spawnSync(process.execPath, [file, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, UI_AUDIT_LAYER: '', UI_AUDIT_APP: '', ...env } });
  return { code: done.status, all: done.stdout + done.stderr };
};
const script = (name) => join(here, '../scripts', name);
const index = (dir) => (existsSync(join(dir, '.delivery-skills/.artifacts.json')) ? JSON.parse(readFileSync(join(dir, '.delivery-skills/.artifacts.json'), 'utf8')) : {});

test('findings and packet read the layer of the app that --app names', () => {
  const { dir, write } = project();
  const site = join(dir, '.delivery-skills/ui-map.site.json');
  write('out/capture/capture.jsonl', `${JSON.stringify({ ...row('home', 'visitor'), width: 390, console: [], requests: [], axe: [], overflow: [], rawKeys: [], brokenImages: [] })}\n`);
  write('out/capture/visitor/home/default@390.png', 'a picture');
  const built = run(dir, script('findings.mjs'), ['build', '--map', site, '--out', 'out', '--app', 'site']);
  assert.equal(built.code, 0, built.all);
  assert.match(built.all, /visitor/);
  assert.equal(index(dir)['ui-findings'], undefined);
  const packet = run(dir, script('packet.mjs'), ['--map', site, '--out', 'out', '--screen', 'home', '--app', 'site']);
  assert.equal(packet.code, 0, packet.all);
  assert.match(packet.all, /default@390\.png/);
});

test('components.mjs takes --app before or after the root', () => {
  const { dir, write } = project();
  write('.delivery-skills/ui-audit.site.json', { instances: instances(2), components: [{ use: 'ui-button', replaces: ['button'] }] });
  write('site/home.html', '<button>Go</button>\n');
  for (const args of [['site', '--app', 'site'], ['--app', 'site', 'site']]) {
    const done = run(dir, script('components.mjs'), args);
    assert.equal(done.code, 0, done.all);
    assert.match(done.all, /home\.html/);
  }
  assert.doesNotMatch(run(dir, script('components.mjs'), ['site']).all, /home\.html/);
});

test('screens.mjs --app: the map and the layer of that app, and its own baseline beside the one of the default app', () => {
  const { dir, write } = project();
  assert.equal(run(dir, script('map.mjs'), ['check', '.delivery-skills/ui-map.json']).code, 0);
  write('rows.json', [row('people', 'admin')]);
  write('site-rows.json', [row('home', 'visitor')]);
  const screens = (args, rows) => run(dir, SCREENS, [...args, '--out', 'out'], { DESIGN_SYSTEM_CAPTURE: FAKE, FAKE_ROWS: join(dir, rows), FAKE_ARGS: join(dir, 'args.json') });
  assert.deepEqual(screens(['baseline'], 'rows.json'), { code: 0, all: 'SCREENS: baseline of 1 states, 0 not compared\n' });
  assert.deepEqual(screens(['baseline', '--app', 'site'], 'site-rows.json'), { code: 0, all: 'SCREENS: baseline of 1 states, 0 not compared\n' });
  assert.equal(JSON.parse(readFileSync(join(dir, 'args.json'), 'utf8'))[1], join(dir, '.delivery-skills/ui-map.site.json'));
  assert.ok(existsSync(join(dir, 'out/screens/baseline/capture/admin/people/default@1440.png')));
  assert.ok(existsSync(join(dir, 'out/screens.site/baseline/capture/visitor/home/default@1440.png')));
  const compared = screens(['compare', '--named', '', '--app', 'site'], 'site-rows.json');
  assert.equal(compared.code, 0, compared.all);
  assert.ok(existsSync(join(dir, 'out/screens.site.json')));
  assert.equal(existsSync(join(dir, 'out/screens.json')), false);
  assert.equal(index(dir)['ds-screens'], undefined);
  assert.equal(spawnSync('git', ['status', '--porcelain', '--', 'out/screens.site'], { cwd: dir, encoding: 'utf8' }).stdout, '');
  const missing = screens(['baseline', '--app', 'shop'], 'rows.json');
  assert.deepEqual([missing.code, missing.all], [1, 'COULD NOT RUN: no map of ui-audit — run the UI audit to step 4 first\n']);
});

test('the capture of another app starts scripts that read the layer of that app', () => {
  const { dir } = project();
  const done = run(dir, script('capture.mjs'), ['--map', '.delivery-skills/ui-map.site.json', '--out', 'out', '--app', 'site', '--instance', 'nowhere'], { CLAUDE_PLUGIN_DATA: join(dir, 'no-browser') });
  assert.doesNotMatch(done.all, /is not set/);
  assert.match(done.all, /browser not installed|unknown instance nowhere/);
});
