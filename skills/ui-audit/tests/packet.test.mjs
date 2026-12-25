import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { makeProject, screenOf } from './helpers/capture-project.mjs';

const script = join(import.meta.dirname, '../scripts/packet.mjs');
const dialog = { id: 'edit', kind: 'dialog', reach: [{ click: 'role=button[name=Edit]' }], write: false };
const map = () => ({ asOf: null, app: 'web', screens: [
  screenOf('people', { area: 'people', component: 'src/people/list.component.ts', states: [{ id: 'default', kind: 'page', reach: [], write: false }, dialog] }),
  screenOf('units', { area: 'units', component: 'src/units/units.component.ts' }),
  screenOf('empty', { area: 'units', component: 'src/units/empty.component.ts' }),
] });
function audit(files = {}) {
  const project = makeProject({ url: 'http://127.0.0.1:1', map: map(), viewports: [1440, 390] });
  const out = join(project.dir, 'out');
  const all = { 'capture/admin/people/default@1440.png': 'png', 'capture/admin/people/default@390.png': 'png', 'capture/admin/people/edit@1440.png': 'png', 'capture/admin/units/default@1440.png': 'png', ...files };
  for (const [name, body] of Object.entries(all)) {
    const file = name.startsWith('.delivery-skills/') ? join(project.dir, name) : join(out, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body));
  }
  return { ...project, out };
}
const run = (p, args = []) => spawnSync(process.execPath, [script, '--map', p.mapPath, '--out', p.out, ...args], { encoding: 'utf8', cwd: p.dir });
const packet = (p, screen, args = []) => {
  const r = run(p, ['--screen', screen, ...args]);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test('the list has one line per screen with its screenshots and whether it is judged', () => {
  const r = run(audit({ 'walk/judge-units.json': [] }));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split('\n'), [
    'JUDGE people (people): 3 screenshots, to judge',
    'JUDGE units (units): 1 screenshots, done',
    'JUDGE empty (units): 0 screenshots, no screenshots',
    'JUDGE: 3 screens, 1 done, 1 to judge, 1 with no screenshots',
  ]);
  assert.equal(run(audit(), ['--area', 'units']).stdout.trim().split('\n').length, 3);
});

test('a packet lists each state with the screenshots that exist, by width', () => {
  const p = audit();
  const data = packet(p, 'people');
  assert.deepEqual(data.states.map((s) => [s.state, s.shots]), [
    ['default', { 1440: 'capture/admin/people/default@1440.png', 390: 'capture/admin/people/default@390.png' }],
    ['edit', { 1440: 'capture/admin/people/edit@1440.png' }],
  ]);
  assert.equal(data.writeTo, join(p.out, 'walk/judge-people.json'));
  assert.equal(data.component, 'web/src/people/list.component.ts');
  assert.deepEqual(data.design, { users: null, references: [], principles: [] });
});

test('--shots reads clean screenshots from another directory of the audit; crawl and paths outside are refused', () => {
  const p = audit({ 'walk/shots/admin/empty/default@390.png': 'png' });
  assert.deepEqual(packet(p, 'empty', ['--shots', 'walk/shots']).states[0].shots, { 390: 'walk/shots/admin/empty/default@390.png' });
  for (const dir of ['crawl', 'crawl/admin', '../elsewhere']) {
    const r = run(p, ['--shots', dir]);
    assert.equal(r.status, 2, dir);
    assert.match(r.stderr, /never crawl/);
  }
});

test('a packet carries what was measured: capture flags, the looks few screens share, raw controls of its folder, dead controls', () => {
  const look = (sig, source, screens) => ({ sig, source, count: screens.length, screens, example: 'Save' });
  const p = audit({
    'capture/capture.jsonl': `${JSON.stringify({ screen: 'people', state: 'default', role: 'admin', width: 390, status: 'ok', overflow: [{ selector: '#table', by: 40 }], axe: [{ id: 'button-name' }], console: [] })}\n${JSON.stringify({ screen: 'units', state: 'default', role: 'admin', width: 390, status: 'ok', overflow: [{ selector: '#u', by: 4 }] })}\n`,
    'consistency.json': { width: 1440, role: 'admin', states: 2, elements: [{ type: 'button', standard: 'ui-button 48', variants: [look('A', 'ui-button', ['people', 'units', 'empty']), look('B', 'raw', ['people']), look('C', 'raw', ['units'])] }] },
    'components.json': { root: 'web', components: [{ use: 'ui-button', uses: 4, raw: [{ file: 'src/people/list.component.html', line: 7, tag: 'button', matcher: 'button' }, { file: 'src/units/units.component.html', line: 2, tag: 'button', matcher: 'button' }] }] },
    'crawl/admin@1440.jsonl': `${JSON.stringify({ screen: 'people', state: 'default', role: 'admin', width: 1440, control: 'button "Export"', result: 'nothing' })}\n${JSON.stringify({ screen: 'people', state: 'default', role: 'admin', width: 1440, control: 'button "Add"', result: 'changed' })}\n`,
  });
  const data = packet(p, 'people');
  assert.deepEqual(data.states[0].measured, { overflow: ['#table'], axe: ['button-name'] });
  assert.deepEqual(data.states[1].measured, {});
  assert.deepEqual(data.variants, [{ type: 'button', look: 'B', source: 'raw', example: 'Save', onScreens: 1, mostCommon: 'A from ui-button, 3 screens', standard: 'ui-button 48' }]);
  assert.deepEqual(data.rawControls, [{ use: 'ui-button', at: 'src/people/list.component.html:7', tag: 'button' }]);
  assert.deepEqual(data.dead, [{ state: 'default', width: 1440, control: 'button "Export"', result: 'nothing' }]);
});

test('a packet names the feature files of its area as the tasks to walk', () => {
  const p = audit({ '.delivery-skills/features/enrol.md': '# Enrol a person\n\nArea: people, units\n', '.delivery-skills/features/pay.md': '# Pay\n\nArea: billing\n', '.delivery-skills/features/README.md': 'Area: people\n' });
  assert.deepEqual(packet(p, 'people').tasks, [join(p.dir, '.delivery-skills/features/enrol.md')]);
});

test('an unknown screen is refused', () => {
  const r = run(audit(), ['--screen', 'nope']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^PACKET: no screen nope in the map/);
});
