import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { promisify } from 'node:util';
import { makeProject, screenOf } from './helpers/capture-project.mjs';

const exec = promisify(execFile);
const crawl = join(import.meta.dirname, '../scripts/crawl.mjs');
const site = join(import.meta.dirname, 'fixtures/site');
const skip = process.env.UI_AUDIT_BROWSER === '1' ? false : 'set UI_AUDIT_BROWSER=1 to run the browser crawl tests (needs bash browser.sh ensure)';

describe('crawl in a browser', { skip }, () => {
  let server;
  let project;
  let out;
  let rows;
  let stdout;
  const deletes = [];
  let sessions = 0;
  const run = async (args = []) => (await exec(process.execPath, [crawl, '--map', project.mapPath, '--out', out, ...args], {
    cwd: project.dir, env: { ...process.env, UI_AUDIT_TEST_USER: 'admin', UI_AUDIT_TEST_PASSWORD: 'secret' }, timeout: 240000,
  })).stdout;
  const read = () => readFileSync(join(out, 'crawl/admin@1440.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const of = (name) => {
    const row = rows.find((r) => r.control?.includes(`"${name}"`));
    assert.ok(row, `no row for ${name}: ${rows.map((r) => r.control).join(' | ')}`);
    return row;
  };

  test('examples/crawl-row.json has the fields of a real row', () => {
    const row = rows.find((r) => r.result === 'changed');
    const example = join(import.meta.dirname, '../examples/crawl-row.json');
    const scrubbed = JSON.parse(JSON.stringify(row).replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:4200'));
    if (process.env.EXAMPLES_WRITE) writeFileSync(example, `${JSON.stringify(scrubbed, null, 2)}\n`);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(example, 'utf8'))).sort(), Object.keys(row).sort());
  });

  before(async () => {
    server = createServer((req, res) => {
      const path = new URL(req.url, 'http://x').pathname;
      if (req.method === 'DELETE') deletes.push(path);
      if (path === '/expire.html') {
        const cookie = /(^|;\s*)s=1/.test(req.headers.cookie ?? '');
        if (!cookie || sessions++ === 0) {
          res.writeHead(302, { location: '/login.html', ...(cookie ? { 'set-cookie': 's=0; path=/' } : {}) });
          return res.end();
        }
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
    const url = `http://127.0.0.1:${server.address().port}`;
    project = makeProject({ url, viewports: [1440], map: { asOf: null, app: '.', screens: [screenOf('controls'), screenOf('expire'), screenOf('param', { route: '/people/:id' })] } });
    out = join(project.dir, 'out');
    stdout = await run();
    rows = read();
  });

  after(() => server?.close());

  test('a button with no handler is "nothing"', () => assert.equal(of('Dead').result, 'nothing'));
  test('a button that changes the page is "changed" by text', () => assert.deepEqual(of('Count').changes, ['text']));
  test('a disabled button is not clicked', () => assert.equal(of('Off').result, 'disabled'));
  test('a text field is filled', () => assert.deepEqual(of('Name').changes, ['value']));
  test('an external link and a sign-out control are skipped', () => {
    assert.equal(of('Elsewhere').reason, 'external link');
    assert.equal(of('Log out').reason, 'signs out');
  });
  test('a DELETE request counts as a change and never reaches the server', () => {
    assert.deepEqual(of('Remove').changes, ['request']);
    assert.deepEqual(deletes, []);
  });
  test('an opened dialog gets a screenshot and an Escape check', () => {
    const row = of('Open');
    assert.ok(row.changes.includes('dialog'));
    assert.equal(row.escape, 'stays');
    assert.ok(existsSync(join(out, 'crawl', row.screenshot)));
  });
  test('a page that signs the session out is crawled after a second sign-in', () => {
    assert.ok(rows.some((r) => r.screen === 'expire' && r.done));
  });
  test('a route with no param value is unreached', () => {
    assert.equal(rows.find((r) => r.screen === 'param').reason, 'no param');
  });
  test('the last line is the CRAWL summary', () => {
    assert.match(stdout.trim().split('\n').pop(), /^CRAWL: admin@1440 2\/3 states, 1 unreached; \d+ controls: \d+ changed, 1 nothing, 0 failed, 1 disabled, 2 skipped$/);
  });
  test('a second run keeps the rows and visits nothing', async () => {
    const again = await run();
    assert.deepEqual(read(), rows);
    assert.match(again, /2\/3 states/);
  });
});
