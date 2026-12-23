import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { makeProject } from './helpers/capture-project.mjs';

const capture = join(import.meta.dirname, '../scripts/capture.mjs');
const run = (args, options = {}) => spawnSync(process.execPath, [capture, ...args], { encoding: 'utf8', ...options });

test('no --map: exit 2 with usage', () => {
  const r = run([]);
  assert.equal(r.status, 2, r.stderr + r.stdout);
  assert.match(r.stderr + r.stdout, /usage/i);
});

test('playwright dir missing: exit 1 and names browser.sh ensure', () => {
  const { dir, mapPath } = makeProject({ url: 'http://127.0.0.1:1' });
  const data = join(mkdtempSync(join(tmpdir(), 'ui-audit-data-')), 'delivery-skills-x');
  const r = run(['--map', mapPath, '--out', join(dir, 'out')], {
    cwd: dir,
    env: { ...process.env, CLAUDE_PLUGIN_DATA: data, UI_AUDIT_TEST_USER: 'u', UI_AUDIT_TEST_PASSWORD: 'p' },
  });
  assert.equal(r.status, 1, r.stderr + r.stdout);
  assert.match(r.stderr + r.stdout, /browser\.sh ensure/);
});
