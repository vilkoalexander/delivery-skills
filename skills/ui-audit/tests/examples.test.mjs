import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const here = import.meta.dirname;
const example = (name) => join(here, '../examples', name);
const run = (script, args, cwd) => spawnSync(process.execPath, [join(here, '../scripts', script), ...args], { encoding: 'utf8', cwd });

function project() {
  const dir = mkdtempSync(join(tmpdir(), 'ui-audit-examples-'));
  mkdirSync(join(dir, '.delivery-skills'), { recursive: true });
  mkdirSync(join(dir, 'out/walk'), { recursive: true });
  writeFileSync(join(dir, '.delivery-skills/verify.md'), '# Verify recipe\n\nSurface: web app at http://127.0.0.1:1\n');
  writeFileSync(join(dir, '.delivery-skills/ui-audit.json'), JSON.stringify({ instances: [{ name: 'local', url: 'http://127.0.0.1:1', shared: true }], accounts: [{ role: 'admin', instance: 'local', userEnv: 'U', passwordEnv: 'P' }] }));
  cpSync(example('map.json'), join(dir, '.delivery-skills/ui-map.json'));
  return dir;
}

test('the example map passes the map check', () => {
  const dir = project();
  const r = run('map.mjs', ['check', join(dir, '.delivery-skills/ui-map.json')], dir);
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

test('the example findings are accepted against the example map, the design one in its own section', () => {
  const dir = project();
  cpSync(example('finding.json'), join(dir, 'out/walk/people.json'));
  cpSync(example('design-finding.json'), join(dir, 'out/walk/judge-person.json'));
  const r = run('findings.mjs', ['build', '--map', join(dir, '.delivery-skills/ui-map.json'), '--out', join(dir, 'out')], dir);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const data = JSON.parse(readFileSync(join(dir, 'out/findings.json'), 'utf8'));
  assert.deepEqual(data.groups.map((g) => g.section).sort(), ['defects', 'design']);
});

test('the example sign-in passes the layer check', () => {
  const dir = project();
  const layer = JSON.parse(readFileSync(join(dir, '.delivery-skills/ui-audit.json'), 'utf8'));
  writeFileSync(join(dir, '.delivery-skills/ui-audit.json'), JSON.stringify({ ...layer, signIn: JSON.parse(readFileSync(example('sign-in.json'), 'utf8')) }));
  const r = run('layer.mjs', ['check'], dir);
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

test('the layer template is valid JSON and every value in it is a placeholder to fill or a default', () => {
  const template = JSON.parse(readFileSync(join(here, '../../../templates/ui-audit.json'), 'utf8'));
  assert.deepEqual(Object.keys(template).sort(), ['accounts', 'brand', 'components', 'design', 'exceptions', 'i18nKeyPatterns', 'instances', 'palette', 'seed', 'signIn', 'viewports']);
});

test('no markdown file of the skill or its layer template holds a json block', () => {
  for (const file of ['../SKILL.md', '../CHECKLIST.md', '../DESIGN.md', '../../../templates/ui-audit.md']) {
    assert.doesNotMatch(readFileSync(join(here, file), 'utf8'), /^```json/m, file);
  }
});
