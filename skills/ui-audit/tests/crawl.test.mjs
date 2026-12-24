import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { makeProject, screenOf } from './helpers/capture-project.mjs';

const crawl = join(import.meta.dirname, '../scripts/crawl.mjs');
const env = { ...process.env, UI_AUDIT_TEST_USER: 'admin', UI_AUDIT_TEST_PASSWORD: 'secret' };
const run = (project, args) => spawnSync(process.execPath, [crawl, ...args, '--map', project.mapPath, '--out', join(project.dir, 'out')], { encoding: 'utf8', cwd: project.dir, env });
const map = { asOf: null, app: '.', screens: [screenOf('a'), screenOf('b')] };

test('a shared instance is refused before any browser starts', () => {
  const r = run(makeProject({ url: 'http://127.0.0.1:1', shared: true, map }), []);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^CRAWL: instance local is shared/);
});

test('a width that the layer does not have is refused', () => {
  const r = run(makeProject({ url: 'http://127.0.0.1:1', map, viewports: [1440] }), ['--width', '500']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /width 500 is not a viewport/);
});

test('status counts the rows on disk per role and width, with no browser', () => {
  const project = makeProject({ url: 'http://127.0.0.1:1', map });
  const dir = join(project.dir, 'out/crawl');
  mkdirSync(dir, { recursive: true });
  const at = { screen: 'a', state: 'default', role: 'admin', width: 390 };
  const rows = [
    { ...at, control: 'button "Save"', result: 'changed' },
    { ...at, control: 'button "Dead"', result: 'nothing' },
    { ...at, done: true },
    { ...at, screen: 'b', result: 'unreached', reason: 'signed out', retry: true },
  ];
  writeFileSync(join(dir, 'admin@390.jsonl'), rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
  const r = run(project, ['status']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'CRAWL: admin@390 1/2 states, 1 unreached; 2 controls: 1 changed, 1 nothing, 0 failed, 0 disabled, 0 skipped');
});

test('status with no rows says so', () => {
  assert.equal(run(makeProject({ url: 'http://127.0.0.1:1', map }), ['status']).stdout.trim(), 'CRAWL: no rows');
});
