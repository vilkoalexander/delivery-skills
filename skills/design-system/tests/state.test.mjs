import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { commit, project, readJson, run, SKILL, write } from './helpers.mjs';

// What scorecard.mjs does at its end: the scorecard on disk, and its record at the commit that it read.
function score(dir, body) {
  write(dir, { 'out/scorecard.json': body });
  commit(dir);
  spawnSync(process.execPath, [join(SKILL, '../delivery-pipeline/scripts/artifacts.mjs'), 'put', 'ds-scorecard', 'out/scorecard.json'], { cwd: dir });
}

const state = (dir, ...args) => run(dir, 'state.mjs', [...args, '--out', 'out']);

test('require before an approval, after it, and after the file changed', () => {
  const dir = project({ 'out/proposal.json': '{"a":1}' });
  assert.deepEqual([state(dir, 'require', 'design').code, state(dir, 'require', 'design').err], [1, 'STATE: no approval of design\n']);
  assert.match(state(dir, 'approve', 'design').out, /^APPROVED: design proposal\.json [0-9a-f]{64}\n$/);
  assert.deepEqual([state(dir, 'require', 'design').code, state(dir, 'require', 'design').all], [0, '']);
  assert.match(state(dir, 'status').out, /^STAGE: build\nAPPROVED: design proposal\.json \S+ current\n$/);
  write(dir, { 'out/proposal.json': '{"a":2}' });
  assert.deepEqual([state(dir, 'require', 'design').code, state(dir, 'require', 'design').err], [1, 'STATE: approval is for another version of proposal.json\n']);
  assert.match(state(dir, 'status').out, /^STAGE: evaluate\nAPPROVED: design proposal\.json \S+ changed since\n$/);
  assert.equal(readJson(dir, 'out/state.json').approvals.length, 1);
});

test('the stage is design when a scorecard exists and nothing is approved', () => {
  assert.equal(state(project({ 'out/scorecard.json': '{}' }), 'status').out, 'STAGE: design\n');
  assert.equal(state(project(), 'status').out, 'STAGE: evaluate\n');
});

test('approve with no proposal could not run; a state file that does not parse; wrong usage', () => {
  const dir = project({ 'out/x': '' });
  assert.deepEqual([state(dir, 'approve', 'design').code, state(dir, 'approve', 'design').err], [1, 'COULD NOT RUN: no proposal.json in out\n']);
  write(dir, { 'out/state.json': '{' });
  assert.equal(state(dir, 'status').code, 2);
  assert.equal(state(project(), 'approve', 'build').code, 2);
  assert.equal(state(project(), 'require', 'migrate').code, 2);
  assert.equal(state(project(), 'nothing').code, 2);
});

test('an approval in state.json that names another file or has no hash is refused', () => {
  const dir = project({ 'out/proposal.json': '{"a":1}', 'out/other.txt': 'x', 'out/state.json': { approvals: [{ stage: 'design', file: 'nope.json', hash: null }] } });
  assert.equal(state(dir, 'require', 'design').code, 2);
  write(dir, { 'out/state.json': { approvals: [null] } });
  assert.equal(state(dir, 'status').code, 2);
  write(dir, { 'out/state.json': { approvals: [{ stage: 'design', file: 'other.txt', hash: '2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881' }] } });
  assert.deepEqual([state(dir, 'require', 'design').code, state(dir, 'require', 'design').err], [1, 'STATE: approval is for another version of proposal.json\n']);
});

test('the stage build shows how many components of the chunks are stable', () => {
  const chunk = (name, kind = 'component') => ({ id: `${kind}:${name}`, kind, name, ...(kind === 'component' ? { components: name.split(' + ').map((one) => ({ name: one, file: `src/${one}.tsx` })) } : {}) });
  const scored = (name, status, file = `src/${name}.tsx`) => ({ name, file, status });
  const dir = project({ 'out/proposal.json': '{"a":1}' });
  const hash = state(dir, 'approve', 'design').out.trim().split(' ').at(-1);
  const list = { proposal: hash, chunks: [chunk('install', 'workshop'), chunk('colour', 'tokens'), chunk('Button'), chunk('Badge'), chunk('List + Row'), chunk('Card')] };
  write(dir, { 'out/chunks.json': list });
  assert.match(state(dir, 'status').out, /^STAGE: build — 0 of 5 components\nAPPROVED: /);
  write(dir, { 'out/scorecard.json': { components: [scored('Button', 'stable'), scored('Badge', 'candidate'), scored('List', 'stable'), scored('Row', 'stable'), scored('Card', 'stable', 'src/other/Card.tsx')] } });
  assert.match(state(dir, 'status').out, /^STAGE: build — 3 of 5 components\nAPPROVED: /);
  write(dir, { 'out/chunks.json': { ...list, chunks: list.chunks.slice(2, 3) } });
  assert.match(state(dir, 'status').out, /^STAGE: build — 1 of 1 components, the scorecard is older than the code\nAPPROVED: /);
  score(dir, readJson(dir, 'out/scorecard.json'));
  assert.match(state(dir, 'status').out, /^STAGE: migrate\nAPPROVED: /);
  write(dir, { 'out/chunks.json': { ...list, proposal: 'f'.repeat(64) } });
  assert.match(state(dir, 'status').out, /^STAGE: build — chunks\.json is for another proposal\nAPPROVED: /);
  write(dir, { 'out/chunks.json': '[' });
  assert.deepEqual([state(dir, 'status').code, state(dir, 'status').err.split(':')[0]], [2, 'out/chunks.json']);
  write(dir, { 'out/chunks.json': list, 'out/proposal.json': '{"a":2}' });
  assert.equal(state(dir, 'status').out.split('\n')[0], 'STAGE: design');
});

const BUTTON = "export const A = () => <button>a</button>;\n";
const CLEAN = "import { Button } from '../../ui/Button';\nexport const A = () => <Button>a</Button>;\n";
const LAYER = { roots: ['src'], layers: { base: ['^src/ui/'], pages: ['^src/pages/'] }, components: [{ use: 'Button', replaces: ['button'] }] };
const component = (name) => ({ id: `component:src/ui/${name}.tsx#${name}`, kind: 'component', name, components: [{ name, file: `src/ui/${name}.tsx` }] });
const area = (name, more = {}) => ({ id: `pages/${name}`, area: `pages/${name}`, files: [`src/pages/${name}/A.tsx`], ...more });

function built(files = {}) {
  const dir = project({ 'out/proposal.json': '{"a":1}', '.delivery-skills/design-system.json': LAYER, 'src/ui/Button.tsx': 'export const Button = (props) => <button {...props} />;\n', ...files });
  const hash = state(dir, 'approve', 'design').out.trim().split(' ').at(-1);
  write(dir, { 'out/chunks.json': { proposal: hash, chunks: [{ id: 'workshop', kind: 'workshop', name: 'install' }, component('Button'), component('Badge')] } });
  return { dir, hash };
}
const stable = (...names) => ({ components: names.map((name) => ({ name, file: `src/ui/${name}.tsx`, status: 'stable' })) });

test('require build names each component that is not stable', () => {
  const { dir, hash } = built();
  assert.deepEqual([state(dir, 'require', 'build').code, state(dir, 'require', 'build').err], [1, 'STATE: not stable: Button (src/ui/Button.tsx)\nSTATE: not stable: Badge (src/ui/Badge.tsx)\n']);
  write(dir, { 'out/scorecard.json': stable('Button') });
  assert.deepEqual([state(dir, 'require', 'build').code, state(dir, 'require', 'build').err], [1, 'STATE: not stable: Badge (src/ui/Badge.tsx)\n']);
  score(dir, stable('Button', 'Badge'));
  assert.deepEqual([state(dir, 'require', 'build').code, state(dir, 'require', 'build').all], [0, '']);
  write(dir, { 'out/chunks.json': { proposal: 'f'.repeat(64), chunks: [] } });
  assert.deepEqual([state(dir, 'require', 'build').code, state(dir, 'require', 'build').err], [1, 'STATE: chunks.json is for another proposal\n']);
  write(dir, { 'out/chunks.json': { proposal: hash, chunks: [] }, 'out/proposal.json': '{"a":2}' });
  assert.deepEqual([state(dir, 'require', 'build').code, state(dir, 'require', 'build').err], [1, 'STATE: approval is for another version of proposal.json\n']);
  const none = project({ 'out/proposal.json': '{"a":1}' });
  state(none, 'approve', 'design');
  assert.deepEqual([state(none, 'require', 'build').code, state(none, 'require', 'build').err], [1, 'STATE: no chunks.json — run chunks.mjs first\n']);
});

test('the stage migrate counts the areas from the meter, and stop 2 needs the first chunk done', () => {
  const { dir, hash } = built({ 'src/pages/one/A.tsx': BUTTON, 'src/pages/two/A.tsx': BUTTON });
  score(dir, stable('Button', 'Badge'));
  assert.match(state(dir, 'status').out, /^STAGE: migrate\nAPPROVED: design /);
  assert.deepEqual([state(dir, 'approve', 'migrate').code, state(dir, 'approve', 'migrate').err], [1, 'COULD NOT RUN: no areas.json in out\n']);
  write(dir, { 'out/areas.json': { proposal: hash, chunks: [area('one', { stop: true }), area('two', { id: 'pages/two-1' }), area('two', { id: 'pages/two-2', files: ['src/pages/two/B.tsx'] })] } });
  assert.match(state(dir, 'status').out, /^STAGE: migrate — 0 of 2 areas, stop 2 open\n/);
  assert.deepEqual([state(dir, 'approve', 'migrate').code, state(dir, 'approve', 'migrate').err], [1, 'STATE: the first chunk pages/one is not done — the meter gives its files 1 rows\n']);

  write(dir, { 'src/pages/one/A.tsx': CLEAN });
  assert.match(state(dir, 'status').out, /^STAGE: migrate — 1 of 2 areas, stop 2 open\n/);
  assert.match(state(dir, 'approve', 'migrate').out, /^APPROVED: migrate areas\.json [0-9a-f]{64}\n$/);
  const approval = readJson(dir, 'out/state.json').approvals.at(-1);
  assert.deepEqual([approval.stage, approval.file, /^[0-9a-f]{64}$/.test(approval.layer)], ['migrate', 'areas.json', true]);
  assert.match(state(dir, 'status').out, /^STAGE: migrate — 1 of 2 areas, stop 2 approved\nAPPROVED: design proposal\.json \S+ current\nAPPROVED: migrate areas\.json \S+ current\n$/);
  write(dir, { 'src/pages/two/A.tsx': CLEAN });
  assert.match(state(dir, 'status').out, /^STAGE: migrate — 2 of 2 areas, stop 2 approved\n/);

  write(dir, { '.delivery-skills/design-system.json': { ...LAYER, components: [{ use: 'Button', replaces: ['button', 'a'] }] } });
  assert.match(state(dir, 'status').out, /^STAGE: migrate — 2 of 2 areas, stop 2 open — the layer changed\nAPPROVED: design proposal\.json \S+ current\nAPPROVED: migrate areas\.json \S+ changed since\n$/);
  write(dir, { 'out/areas.json': { proposal: 'f'.repeat(64), chunks: [] } });
  assert.match(state(dir, 'status').out, /^STAGE: migrate — areas\.json is for another proposal\n/);
});

test('approve migrate needs a stable build', () => {
  const { dir, hash } = built({ 'out/scorecard.json': stable('Button') });
  write(dir, { 'out/areas.json': { proposal: hash, chunks: [] } });
  assert.deepEqual([state(dir, 'approve', 'migrate').code, state(dir, 'approve', 'migrate').err], [1, 'STATE: not stable: Badge (src/ui/Badge.tsx)\n']);
  assert.match(state(dir, 'status').out, /^STAGE: build — 1 of 2 components\n/);
});

const PLANNED = { components: [{ name: 'Button', file: 'src/ui/Button.tsx', layer: 'base' }, { name: 'Old', file: 'src/ui/Old.tsx', layer: 'base' }, { name: 'List', file: 'src/ui/List.tsx', layer: 'patterns' }, { name: 'Page', file: 'src/pages/Page.tsx', layer: 'pages' }], merged: [{ id: 'm', keep: { name: 'Button', file: 'src/ui/Button.tsx' }, others: [{ name: 'Old', file: 'src/ui/Old.tsx' }] }] };

function planned(proposal, chunks) {
  const dir = project({ 'out/proposal.json': proposal, 'src/ui/Button.tsx': 'export const Button = () => null;\n', 'src/ui/Button.css': '.a { }\n' });
  const hash = state(dir, 'approve', 'design').out.trim().split(' ').at(-1);
  write(dir, { 'out/chunks.json': { proposal: hash, chunks } });
  return dir;
}

test('require build needs a stable row for each base and pattern component of the proposal, with or without a chunk', () => {
  const tokens = [{ id: 'workshop', kind: 'workshop' }, { id: 'tokens:colour', kind: 'tokens' }];
  for (const chunks of [[], tokens]) {
    const dir = planned(PLANNED, chunks);
    assert.deepEqual([state(dir, 'require', 'build').code, state(dir, 'require', 'build').err], [1, 'STATE: not stable: Button (src/ui/Button.tsx)\nSTATE: not stable: List (src/ui/List.tsx)\n']);
    assert.match(state(dir, 'status').out, /^STAGE: build — 0 of 2 components\n/);
    score(dir, { components: [{ name: 'Button', file: 'src/ui/Button.tsx', status: 'stable' }, { name: 'List', file: 'src/ui/List.tsx', status: 'stable' }] });
    assert.deepEqual([state(dir, 'require', 'build').code, state(dir, 'require', 'build').all], [0, '']);
  }
});

test('require build passes with no base or pattern component and prints that fact', () => {
  for (const proposal of [{ a: 1 }, { components: [{ name: 'Page', file: 'src/pages/Page.tsx', layer: 'pages' }] }]) {
    const done = state(planned(proposal, [{ id: 'workshop', kind: 'workshop' }]), 'require', 'build');
    assert.deepEqual([done.code, done.all], [0, 'STATE: the proposal has no base or pattern component\n']);
  }
});

test('require build fails when the scorecard is older than the code of a component', () => {
  const STALE = 'STATE: the scorecard is older than the code — run scorecard.mjs\n';
  const card = { components: [{ name: 'Button', file: 'src/ui/Button.tsx', status: 'stable' }] };
  const dir = planned({ components: [PLANNED.components[0]] }, []);
  write(dir, { 'out/scorecard.json': card });
  assert.deepEqual([state(dir, 'require', 'build').code, state(dir, 'require', 'build').err], [1, STALE]);
  score(dir, card);
  assert.equal(state(dir, 'require', 'build').code, 0);
  write(dir, { 'src/pages/Page.tsx': 'export const Page = () => null;\n' });
  commit(dir, 'a page');
  assert.equal(state(dir, 'require', 'build').code, 0);

  write(dir, { 'src/ui/Button.tsx': 'export const Button = () => <b />;\n' });
  assert.deepEqual([state(dir, 'require', 'build').code, state(dir, 'require', 'build').err], [1, STALE]);
  commit(dir, 'button');
  assert.deepEqual([state(dir, 'require', 'build').code, state(dir, 'require', 'build').err], [1, STALE]);
  assert.match(state(dir, 'status').out, /^STAGE: build — 1 of 1 components, the scorecard is older than the code\n/);
  score(dir, card);
  assert.equal(state(dir, 'require', 'build').code, 0);

  write(dir, { 'out/inventory.json': { components: [{ name: 'Button', file: 'src/ui/Button.tsx', files: ['src/ui/Button.tsx', 'src/ui/Button.css'] }] }, 'src/ui/Button.css': '.a { color: red; }\n' });
  assert.deepEqual([state(dir, 'require', 'build').code, state(dir, 'require', 'build').err], [1, STALE]);
});

test('approve migrate is refused while screens.json has a changed, an unreached or a gone row', () => {
  const { dir, hash } = built({ 'src/pages/one/A.tsx': CLEAN });
  score(dir, stable('Button', 'Badge'));
  const row = (status) => ({ key: `one/${status}`, screen: 'one', status, changes: [] });
  write(dir, { 'out/areas.json': { proposal: hash, chunks: [area('one', { stop: true })] }, 'out/screens.json': [row('changed'), row('same'), row('unreached'), row('explained'), row('gone')] });
  assert.deepEqual([state(dir, 'approve', 'migrate').code, state(dir, 'approve', 'migrate').err], [1, 'STATE: screens.json has 3 rows that are changed, unreached or gone — correct the screens or accept them with screens.mjs\n']);
  write(dir, { 'out/screens.json': [row('same'), row('explained'), row('not-compared')] });
  assert.equal(state(dir, 'approve', 'migrate').code, 0);
});
