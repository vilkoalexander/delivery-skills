import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { promisify } from 'node:util';
import { makeProject, screenOf } from './helpers/capture-project.mjs';

const exec = promisify(execFile);
const script = (name) => join(import.meta.dirname, '../scripts', name);
const site = join(import.meta.dirname, 'fixtures/site');
const skip = process.env.UI_AUDIT_BROWSER === '1' ? false : 'set UI_AUDIT_BROWSER=1 to run the browser sign-in tests (needs bash browser.sh ensure)';

const CODE = 'code-of-admin';
const print = (text) => [process.execPath, '-e', `process.stdout.write(${JSON.stringify(text)} + process.argv[1] + "\\n")`, '$USER'];
const steps = (command = print('code-of-')) => [
  { wait: '#code' },
  { fill: '#code', command },
  { press: 'Enter' },
  { click: '#no-such-picker', optional: true },
  { click: '#org', optional: true },
];
const map = (role = 'admin') => ({ asOf: null, app: '.', screens: [screenOf('expire', { roles: [role] })] });

async function run(name, project, args = []) {
  const out = join(project.dir, 'out');
  const env = { ...process.env, UI_AUDIT_TEST_USER: 'admin', UI_AUDIT_TEST_PASSWORD: 'secret' };
  const done = await exec(process.execPath, [script(name), '--map', project.mapPath, '--out', out, ...args], { cwd: project.dir, env, timeout: 240000 })
    .catch((error) => ({ stdout: error.stdout ?? '', stderr: error.stderr ?? '' }));
  return { out, said: done.stdout + done.stderr };
}
const rowsOf = (file) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const textOf = (dir) => readdirSync(dir, { recursive: true }).map((name) => join(dir, name)).filter((file) => statSync(file).isFile() && !file.endsWith('.png')).map((file) => readFileSync(file, 'utf8')).join('\n');

describe('sign-in with more steps, in a browser', { skip }, () => {
  let server;
  let url;
  const project = (more = {}) => makeProject({ url, viewports: [1440], map: map(), ready: 'role=heading[name="All good"]', ...more, signIn: { url: '/login-code.html', steps: steps(), ...more.signIn } });

  before(async () => {
    server = createServer((req, res) => {
      const path = new URL(req.url, 'http://x').pathname;
      if (path === '/expire.html' && !/(^|;\s*)s=1/.test(req.headers.cookie ?? '')) {
        res.writeHead(302, { location: '/login-code.html' });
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
  });

  after(() => server?.close());

  test('capture: the code of a local command signs in, an optional step with no element is skipped, and the code is in no output', async () => {
    const marker = join(mkdtempSync(join(tmpdir(), 'ui-audit-before-')), 'before.txt');
    const q = project({ signIn: { before: [process.execPath, '-e', 'require("fs").writeFileSync(process.argv[1], process.argv[2])', marker, 'cleared $USER'] } });
    const { out, said } = await run('capture.mjs', q);
    const [row] = rowsOf(join(out, 'capture/capture.jsonl'));
    assert.equal(row.status, 'ok', row.reason);
    assert.equal(readFileSync(marker, 'utf8'), 'cleared admin');
    assert.doesNotMatch(said + textOf(out), new RegExp(CODE));
  });

  test('crawl signs in by the same steps', async () => {
    const { out } = await run('crawl.mjs', project());
    assert.ok(rowsOf(join(out, 'crawl/admin@1440.jsonl')).some((row) => row.screen === 'expire' && row.done));
  });

  test('a shared instance: the command is refused and never runs', async () => {
    const marker = join(mkdtempSync(join(tmpdir(), 'ui-audit-before-')), 'before.txt');
    const q = project({ shared: true, signIn: { before: [process.execPath, '-e', 'require("fs").writeFileSync(process.argv[1], "ran")', marker] } });
    const { out } = await run('capture.mjs', q);
    const [row] = rowsOf(join(out, 'capture/capture.jsonl'));
    assert.equal(row.status, 'UNREACHED');
    assert.match(row.reason, /instance local is shared/);
    assert.equal(existsSync(marker), false);
    const plain = await run('capture.mjs', project({ shared: true }));
    assert.match(rowsOf(join(plain.out, 'capture/capture.jsonl'))[0].reason, /instance local is shared/);
  });

  test('a command that fails: the reason names the step and holds none of its output', async () => {
    const fails = [process.execPath, '-e', 'console.log("out-secret"); console.error("err-secret"); process.exit(3)'];
    const { out, said } = await run('capture.mjs', project({ signIn: { steps: steps(fails) } }));
    const [row] = rowsOf(join(out, 'capture/capture.jsonl'));
    assert.match(row.reason, /sign-in step 2: the command .* failed \(3\)/);
    assert.doesNotMatch(said + textOf(out), /secret/);
  });

  test('a wrong code: the role is signed out and the code is in no output', async () => {
    const { out, said } = await run('capture.mjs', project({ signIn: { steps: steps(print('wrong-')) } }));
    const [row] = rowsOf(join(out, 'capture/capture.jsonl'));
    assert.equal(row.status, 'UNREACHED');
    assert.match(row.reason, /signed out/);
    assert.doesNotMatch(said + textOf(out), /wrong-admin/);
  });

  test('an app with no account and no sign-in: each page opens with no session', async () => {
    const open = { asOf: null, app: '.', screens: [screenOf('ok', { roles: ['visitor'] })] };
    const p = makeProject({ url, viewports: [1440], map: open, accounts: [], signIn: null });
    const { out } = await run('capture.mjs', p);
    assert.equal(rowsOf(join(out, 'capture/capture.jsonl'))[0].status, 'ok');
    const crawled = await run('crawl.mjs', p);
    assert.ok(rowsOf(join(crawled.out, 'crawl/visitor@1440.jsonl')).some((row) => row.done));
  });
});
