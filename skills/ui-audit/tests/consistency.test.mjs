import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const script = join(import.meta.dirname, '../scripts/consistency.mjs');
const item = (type, sig, source, n = 1, text = 'Save') => ({ type, sig, source, n, text });
const row = (screen, census, extra = {}) => ({ screen, state: 'default', role: 'admin', width: 1440, status: 'ok', census, ...extra });
function audit(rows, files = {}) {
  const out = mkdtempSync(join(tmpdir(), 'ui-audit-consistency-'));
  mkdirSync(join(out, 'capture'));
  writeFileSync(join(out, 'capture/capture.jsonl'), rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(out, name, '..'), { recursive: true });
    writeFileSync(join(out, name), typeof body === 'string' ? body : JSON.stringify(body));
  }
  return out;
}
const run = (out, args = []) => spawnSync(process.execPath, [script, '--out', out, ...args], { encoding: 'utf8' });
const load = (out) => JSON.parse(readFileSync(join(out, 'consistency.json'), 'utf8'));
const A = '#55679c|#ffffff|none|r4|14px|700|h48';
const B = '#ffffff|#000000|#cccccc|r0|16px|400|h40';

test('a look is a signature and a source; counts add up over states and screens are listed once', () => {
  const out = audit([
    row('s1', [item('button', A, 'ui-button', 2), item('button', B, 'raw')]),
    row('s2', [item('button', A, 'ui-button')]),
    row('s2', [item('button', A, 'ui-button', 3)], { state: 'dialog' }),
  ]);
  const r = run(out);
  assert.equal(r.status, 0, r.stderr);
  const [button] = load(out).elements;
  assert.equal(button.looks, 2);
  assert.deepEqual(button.variants.map((v) => [v.source, v.count, v.screens]), [['ui-button', 6, ['s1', 's2']], ['raw', 1, ['s1']]]);
  assert.deepEqual(button.sources, { 'ui-button': 6, raw: 1 });
  assert.match(r.stdout, /^CONSISTENCY: 3 states of admin at 1440 px$/m);
  assert.match(r.stdout, /^  button: 2 looks on 2 screens — ui-button 6, raw 1  NO STANDARD$/m);
});

test('one look needs no standard; a type with no element is left out', () => {
  const out = audit([row('s1', [item('field', B, 'raw')])]);
  const r = run(out);
  assert.doesNotMatch(r.stdout, /NO STANDARD/);
  assert.deepEqual(load(out).elements.map((e) => e.type), ['field']);
});

test('the widest width with a census is used; --width picks another; rows of other widths are not mixed in', () => {
  const rows = [row('s1', [item('button', A, 'ui-button')]), row('s1', [item('button', B, 'raw')], { width: 390 })];
  assert.equal(load((() => { const o = audit(rows); run(o); return o; })()).elements[0].variants[0].source, 'ui-button');
  const out = audit(rows);
  assert.equal(run(out, ['--width', '390']).status, 0);
  assert.equal(load(out).elements[0].variants[0].source, 'raw');
  assert.equal(load(out).elements[0].looks, 1);
});

test('rows in census/*.jsonl are read too, and a later row replaces the same state', () => {
  const out = audit([row('s1', [item('button', A, 'ui-button')])], { 'census/more.jsonl': `${JSON.stringify(row('s1', [item('button', B, 'raw')]))}\n${JSON.stringify(row('s9', [item('tab', B, 'raw')]))}\n` });
  assert.equal(run(out).status, 0);
  const data = load(out);
  assert.equal(data.states, 2);
  assert.deepEqual(data.elements.map((e) => [e.type, e.variants[0].source]), [['button', 'raw'], ['tab', 'raw']]);
});

test('standards.json names the look to keep; the NO STANDARD mark goes away', () => {
  const rows = [row('s1', [item('button', A, 'ui-button'), item('button', B, 'raw')])];
  const out = audit(rows, { 'standards.json': [{ type: 'button', standard: 'ui-button 48 px filled', why: 'most used' }] });
  const r = run(out);
  assert.doesNotMatch(r.stdout, /NO STANDARD/);
  assert.equal(load(out).elements[0].standard, 'ui-button 48 px filled');
  const bad = run(audit(rows, { 'standards.json': [{ type: 'knob', standard: 'x', why: 'y' }] }));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /standards\.json item 0 needs type/);
});

test('no census rows: exit 1 with what to do', () => {
  const r = run(audit([{ screen: 's1', state: 'default', role: 'admin', width: 1440, status: 'ok' }]));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^CONSISTENCY: no census rows in /);
});

test('a line that was cut in the capture log is skipped', () => {
  const out = audit([row('s1', [item('button', A, 'ui-button')])]);
  writeFileSync(join(out, 'capture/capture.jsonl'), `${readFileSync(join(out, 'capture/capture.jsonl'), 'utf8')}{"screen": "s2", "cen`);
  const done = run(out);
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stdout, /^CONSISTENCY: 1 states/);
});
