import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fixture, readJson, run, SKILL, write } from './helpers.mjs';

const BADGE = "import { Badge } from './Badge';\n\nexport default { title: 'Base/Badge', component: Badge };\n\nexport const Default = {};\nexport const LongLabel = {};\n";
const stories = (dir, ...args) => run(dir, 'stories.mjs', [...args, '--out', 'out']);

// The React fixture with the built workshop of the fixture in out/workshop, and the design approved.
function workshop(extra = {}, { approved = true } = {}) {
  const dir = fixture('react', { 'src/ui/Badge.stories.tsx': BADGE, 'out/proposal.json': '{}', ...extra });
  cpSync(join(SKILL, 'tests/fixtures/workshop'), join(dir, 'out/workshop'), { recursive: true });
  if (approved) assert.equal(run(dir, 'state.mjs', ['approve', 'design', '--out', 'out']).code, 0);
  return dir;
}

const row = (id, component, more = {}) => ({ id, component: `src/ui/${component}.tsx#${component}`, status: 'ok', overflow: [], axe: [], keyboard: { focusable: 0, reached: 0, noFocusStyle: [] }, error: null, ...more });
const ROWS = [row('base-badge--default', 'Badge'), row('base-badge--long-label', 'Badge'), row('base-button--default', 'Button'), row('base-button--disabled', 'Button')];
const safe = (id) => id.replace(/[^a-z0-9_-]/gu, (char) => `~${char.codePointAt(0).toString(16)}~`);
// Shots made by hand: the same bytes are the same picture, so no browser is needed.
function shot(extra = {}, rows = ROWS) {
  const files = Object.fromEntries(rows.filter((one) => one.status === 'ok').flatMap((one) => [1280, 320].map((width) => [`out/shots/${safe(one.id)}@${width}.png`, `${one.id} at ${width}`])));
  return workshop({ 'out/stories.json': rows, ...files, ...extra });
}

test('check: one line for each required state with no story in the built workshop', () => {
  const done = stories(workshop(), 'check');
  assert.equal(done.out, [
    'STORIES: src/ui/Badge.tsx#Badge has no story for disabled',
    'STORIES: src/ui/Button.tsx#Button has no story for variant=secondary',
    'STORIES: src/ui/Button.tsx#Button has no story for size=sm',
    'STORIES: src/ui/Button.tsx#Button has no story for size=md',
    'STORIES: src/ui/Table.tsx#Table has no story for default',
    'STORIES: src/ui/Table.tsx#Table has no story for disabled',
    '',
  ].join('\n'));
  assert.equal(done.code, 1);
});

test('check: a story in the source that the workshop did not build is not a story', () => {
  const dir = workshop();
  const index = readJson(dir, 'out/workshop/index.json');
  delete index.entries['base-button--disabled'];
  write(dir, { 'out/workshop/index.json': index });
  assert.match(stories(dir, 'check').out, /^STORIES: src\/ui\/Button\.tsx#Button has no story for disabled$/m);
});

test('check: each required state has a story; an exception of the layer file removes a line', () => {
  const dir = workshop();
  const layer = readJson(dir, '.delivery-skills/design-system.json');
  write(dir, { '.delivery-skills/design-system.json': { ...layer, states: { base: ['default'] }, variantInputs: [], exceptions: [{ match: 'src/ui/Table.tsx state default', reason: 'a table has no story yet', until: '2999-01-01' }] } });
  const done = stories(dir, 'check');
  assert.deepEqual([done.code, done.all], [0, 'STORIES: 3 components, each required state has a story\n']);
});

test('check: no built workshop could not run; an index that is not one is exit 2; wrong usage', () => {
  const dir = workshop();
  write(dir, { 'out/workshop/index.json': { v: 3 } });
  assert.deepEqual([stories(dir, 'check').code, stories(dir, 'check').err], [2, 'out/workshop/index.json is version 3 — versions 4 and 5 are read\n']);
  rmSync(join(dir, 'out/workshop'), { recursive: true });
  assert.deepEqual([stories(dir, 'check').code, stories(dir, 'check').err], [1, 'COULD NOT RUN: no index.json in out/workshop — build the workshop first\n']);
  for (const args of [[], ['look', '--out', 'out'], ['check'], ['check', '--out', 'out', '--only', 'Button'], ['compare', '--out', 'out'], ['shoot', '--out', 'out', '--only']]) assert.equal(run(dir, 'stories.mjs', args).code, 2, args.join(' '));
});

test('accept needs the approval of the design; shoot does not', () => {
  const dir = workshop({ 'out/stories.json': ROWS }, { approved: false });
  assert.deepEqual([stories(dir, 'accept').code, stories(dir, 'accept').err], [1, 'STATE: no approval of design\n']);
  assert.notEqual(stories(dir, 'shoot').err, 'STATE: no approval of design\n');
});

test('shoot: a component in --only that the project does not have is exit 2', () => {
  const done = stories(workshop(), 'shoot', '--only', 'Button,Nope');
  assert.deepEqual([done.code, done.err], [2, 'SHOOT: no component Nope in the project\n']);
});

test('--only with a name that two components have is exit 2 and asks for the file', () => {
  const dir = workshop({ 'src/ui/forms/Button.tsx': 'export function Button() {\n  return <button className="btn">Save</button>;\n}\n' });
  const done = stories(dir, 'shoot', '--only', 'Button');
  assert.deepEqual([done.code, done.err], [2, 'SHOOT: 2 components have the name Button — give <file>#<name>: src/ui/Button.tsx#Button, src/ui/forms/Button.tsx#Button\n']);
  const rows = [...ROWS, { ...row('forms-button--default', 'Button'), component: 'src/ui/forms/Button.tsx#Button' }];
  const shots = shot({}, rows);
  assert.equal(stories(shots, 'accept', '--only', 'Button').code, 2);
  assert.match(stories(shots, 'accept', '--only', 'Button').err, /^ACCEPT: 2 components have the name Button — give <file>#<name>: /);
  assert.equal(stories(shots, 'accept', '--only', 'src/ui/forms/Button.tsx#Button').out, 'ACCEPT: 1 stories of src/ui/forms/Button.tsx#Button in out/baseline\n');
});

test('check: an importPath is read from the directory of the workshop in workshop.json', () => {
  const dir = workshop();
  const index = readJson(dir, 'out/workshop/index.json');
  for (const entry of Object.values(index.entries)) entry.importPath = entry.importPath.replace('./src/', '../');
  write(dir, { 'out/workshop/index.json': index, 'out/workshop.json': { dir: 'src/tools', version: '8', built: true, stories: 4, error: null } });
  assert.doesNotMatch(stories(dir, 'check').out, /Button has no story for (default|disabled)$/m);
  assert.match(stories(dir, 'check').out, /Button has no story for size=sm$/m);
});

test('accept: the accepted rows become baseline same in stories.json; the others stay', () => {
  const rows = ROWS.map((one) => ({ ...one, baseline: one.id.startsWith('base-badge') ? 'changed' : 'none' }));
  const dir = shot({}, rows);
  assert.equal(stories(dir, 'accept', '--only', 'Button').code, 0);
  assert.deepEqual(readJson(dir, 'out/stories.json').map((one) => one.baseline), ['changed', 'changed', 'same', 'same']);
  assert.deepEqual(readJson(dir, 'out/stories.json')[2], { ...ROWS[2], baseline: 'same' });
});

const DOCS = { id: 'base-button--docs', kind: 'docs', component: 'src/ui/Button.tsx#Button', status: 'error', error: 'the block did not render' };

test('a row of a Docs page is not a story: accept and compare leave it, and it stays in stories.json', () => {
  const dir = shot({}, [...ROWS, DOCS]);
  assert.equal(stories(dir, 'accept').out, 'ACCEPT: 4 stories of each component in out/baseline\n');
  assert.deepEqual(readJson(dir, 'out/stories.json')[4], DOCS);
  assert.equal('base-button--docs' in readJson(dir, 'out/baseline/index.json'), false);
  assert.equal(stories(dir, 'compare', '--only', '').out, 'COMPARE: 4 stories — 4 same, 0 changed in no component, 0 changed elsewhere\n');
  const bad = stories(shot({}, [...ROWS, { ...DOCS, kind: 'page' }]), 'accept');
  assert.deepEqual([bad.code, bad.err], [2, 'out/stories.json: must be a list of rows with an id, a component and a status\n']);
});

test('shots: the path of each picture of the named component, with its states and its Docs page', () => {
  const dir = shot({ 'out/shots/base-button--default@1280.hover.png': 'h', 'out/shots/base-button--default@1280.open-1.png': 'o', 'out/shots/base-button--docs@1280.docs.png': 'd', 'out/stories.json': [...ROWS, { ...DOCS, status: 'ok', error: null }] });
  const done = stories(dir, 'shots', '--only', 'Button');
  assert.deepEqual([done.code, done.out.split('\n')], [0, [
    'out/shots/base-button--default@1280.hover.png', 'out/shots/base-button--default@1280.open-1.png', 'out/shots/base-button--default@1280.png', 'out/shots/base-button--default@320.png',
    'out/shots/base-button--disabled@1280.png', 'out/shots/base-button--disabled@320.png', 'out/shots/base-button--docs@1280.docs.png', 'SHOTS: 7 pictures of Button', '',
  ]]);
  assert.deepEqual([stories(dir, 'shots', '--only', 'Nope').code, stories(dir, 'shots').code], [2, 2]);
  rmSync(join(dir, 'out/shots'), { recursive: true });
  assert.deepEqual([stories(dir, 'shots', '--only', 'Button').code, stories(dir, 'shots', '--only', 'Button').err], [1, 'COULD NOT RUN: no shot of Button in out/shots — run shoot first\n']);
});

test('an id with a letter that is not ASCII: the file name is safe, the id stays', () => {
  const rows = [...ROWS, row('Проверка--кнопка', 'Badge')];
  const dir = shot({}, rows);
  assert.equal(stories(dir, 'accept').out, 'ACCEPT: 5 stories of each component in out/baseline\n');
  assert.ok('Проверка--кнопка' in readJson(dir, 'out/baseline/index.json'));
  for (const name of readdirSync(join(dir, 'out/baseline'))) assert.match(name, /^[a-z0-9_~-]+(@\d+\.png|\.json)$/);
  assert.equal(stories(dir, 'compare', '--only', '').out, 'COMPARE: 5 stories — 5 same, 0 changed in no component, 0 changed elsewhere\n');
});

test('shoot with no browser exits 1 and names browser.sh ensure', () => {
  const dir = workshop();
  mkdirSync(join(dir, 'delivery-skills-none'));
  const done = run(dir, 'stories.mjs', ['shoot', '--out', 'out'], { CLAUDE_PLUGIN_DATA: join(dir, 'delivery-skills-none') });
  assert.equal(done.code, 1);
  assert.match(done.err, /^COULD NOT RUN: browser not installed — run bash \S+\/delivery-pipeline\/scripts\/browser\.sh ensure\n$/);
  assert.equal(existsSync(join(dir, 'out/stories.json')), false);
});

test('accept writes the baseline; compare of the same shots passes', () => {
  const dir = shot();
  assert.deepEqual([stories(dir, 'accept').code, stories(dir, 'accept').out], [0, 'ACCEPT: 4 stories of each component in out/baseline\n']);
  const index = readJson(dir, 'out/baseline/index.json');
  assert.deepEqual(Object.keys(index), ROWS.map((one) => one.id));
  assert.equal(index['base-button--default'].component, 'src/ui/Button.tsx#Button');
  assert.match(index['base-button--default'].sha256[1280], /^[0-9a-f]{64}$/);
  assert.notEqual(index['base-button--default'].sha256[1280], index['base-button--default'].sha256[320]);
  assert.equal(readdirSync(join(dir, 'out/baseline')).length, 9);
  const done = stories(dir, 'compare', '--only', 'Button');
  assert.deepEqual([done.code, done.all], [0, 'COMPARE: 4 stories — 4 same, 0 changed in Button, 0 changed elsewhere\n']);
  assert.equal(stories(dir, 'compare', '--only', '').out, 'COMPARE: 4 stories — 4 same, 0 changed in no component, 0 changed elsewhere\n');
});

test('accept --only changes the baseline of the named components only', () => {
  const dir = shot();
  stories(dir, 'accept');
  const before = readJson(dir, 'out/baseline/index.json');
  write(dir, { 'out/shots/base-button--default@1280.png': 'new', 'out/shots/base-badge--default@1280.png': 'new', 'out/stories.json': ROWS.filter((one) => one.id !== 'base-button--disabled') });
  assert.equal(stories(dir, 'accept', '--only', 'Button').out, 'ACCEPT: 1 stories of Button in out/baseline\n');
  const after = readJson(dir, 'out/baseline/index.json');
  assert.deepEqual(Object.keys(after), ['base-badge--default', 'base-badge--long-label', 'base-button--default']);
  assert.notDeepEqual(after['base-button--default'], before['base-button--default']);
  assert.deepEqual(after['base-badge--default'], before['base-badge--default']);
  assert.equal(existsSync(join(dir, 'out/baseline/base-button--disabled@320.png')), false);
});

test('accept refuses a story that is unstable or an error, and writes nothing', () => {
  const rows = [...ROWS.slice(0, 2), row('base-button--default', 'Button', { status: 'unstable' }), row('base-button--disabled', 'Button', { status: 'error', error: 'the story broke' })];
  const dir = shot({}, rows);
  const done = stories(dir, 'accept');
  assert.deepEqual([done.code, done.out], [1, 'ACCEPT: base-button--default is unstable — not accepted\nACCEPT: base-button--disabled is error — not accepted\n']);
  assert.equal(existsSync(join(dir, 'out/baseline')), false);
  assert.equal(stories(dir, 'accept', '--only', 'Badge').code, 0);
});

test('accept and compare: a name with no story is exit 2', () => {
  const dir = shot();
  assert.deepEqual([stories(dir, 'accept', '--only', 'Nope').code, stories(dir, 'accept', '--only', 'Nope').err], [2, 'ACCEPT: no story of Nope in the shots or the baseline\n']);
  stories(dir, 'accept');
  const done = stories(dir, 'compare', '--only', 'Button,Nope');
  assert.deepEqual([done.code, done.err], [2, 'COMPARE: no story of Nope in the shots or the baseline\n']);
});

test('compare: a story that is gone or new fails outside --only', () => {
  const dir = shot();
  stories(dir, 'accept');
  const more = row('base-badge--short', 'Badge');
  write(dir, { 'out/stories.json': [...ROWS.filter((one) => one.id !== 'base-badge--default'), more], 'out/shots/base-badge--short@1280.png': 'a', 'out/shots/base-badge--short@320.png': 'b' });
  const other = stories(dir, 'compare', '--only', 'Button');
  assert.deepEqual([other.code, other.out], [1, 'GONE: base-badge--default\nNEW: base-badge--short\nCOMPARE: 5 stories — 3 same, 0 changed in Button, 2 changed elsewhere\n']);
  const own = stories(dir, 'compare', '--only', 'Badge');
  assert.deepEqual([own.code, own.out], [0, 'GONE: base-badge--default\nNEW: base-badge--short\nCOMPARE: 5 stories — 3 same, 2 changed in Badge, 0 changed elsewhere\n']);
});

test('compare --wave: a change in a component of the wave does not fail and is not accepted; a change outside the two fails', () => {
  const dir = shot();
  stories(dir, 'accept');
  const more = row('base-badge--short', 'Badge');
  write(dir, { 'out/stories.json': [...ROWS.filter((one) => one.id !== 'base-badge--default'), more], 'out/shots/base-badge--short@1280.png': 'a', 'out/shots/base-badge--short@320.png': 'b' });
  const mate = stories(dir, 'compare', '--only', 'Button', '--wave', 'Badge,Later');
  assert.deepEqual([mate.code, mate.out], [0, 'GONE: base-badge--default\nNEW: base-badge--short\nCOMPARE: 5 stories — 3 same, 0 changed in Button, 2 changed in the wave, 0 changed elsewhere\n']);
  assert.equal(stories(dir, 'accept', '--only', 'Button').code, 0);
  assert.equal(stories(dir, 'compare', '--only', 'Button').code, 1);
  const outside = stories(dir, 'compare', '--only', '', '--wave', 'Button');
  assert.deepEqual([outside.code, outside.out.split('\n').at(-2)], [1, 'COMPARE: 5 stories — 3 same, 0 changed in no component, 0 changed in the wave, 2 changed elsewhere']);
  for (const args of [['accept', '--only', 'Button', '--wave', 'Badge'], ['shoot', '--wave', 'Badge'], ['compare', '--only', 'Button', '--wave']]) assert.equal(stories(dir, ...args).code, 2, args.join(' '));
});

test('compare: a story that is an error or unstable now is changed', () => {
  const dir = shot();
  stories(dir, 'accept');
  write(dir, { 'out/stories.json': [...ROWS.slice(0, 3), row('base-button--disabled', 'Button', { status: 'error', error: 'the story broke' })] });
  const done = stories(dir, 'compare', '--only', 'Badge');
  assert.deepEqual([done.code, done.out], [1, 'CHANGED: base-button--disabled (Button) is error\nCOMPARE: 4 stories — 3 same, 0 changed in Badge, 1 changed elsewhere\n']);
  assert.equal(stories(dir, 'compare', '--only', 'Button').code, 0);
});

test('compare: no shots, no baseline, a baseline that does not parse', () => {
  const dir = shot();
  assert.deepEqual([stories(dir, 'compare', '--only', '').code, stories(dir, 'compare', '--only', '').err], [1, 'COULD NOT RUN: no baseline in out/baseline — run accept first\n']);
  write(dir, { 'out/baseline/index.json': '{' });
  assert.equal(stories(dir, 'compare', '--only', '').code, 2);
  rmSync(join(dir, 'out/stories.json'));
  assert.deepEqual([stories(dir, 'compare', '--only', '').code, stories(dir, 'compare', '--only', '').err], [1, 'COULD NOT RUN: no stories.json in out — run shoot first\n']);
});

test('compare: different bytes with no browser could not run', () => {
  const dir = shot();
  stories(dir, 'accept');
  write(dir, { 'out/shots/base-badge--default@320.png': 'other' });
  mkdirSync(join(dir, 'delivery-skills-none'));
  const done = run(dir, 'stories.mjs', ['compare', '--out', 'out', '--only', 'Button'], { CLAUDE_PLUGIN_DATA: join(dir, 'delivery-skills-none') });
  assert.equal(done.code, 1);
  assert.match(done.err, /^COULD NOT RUN: browser not installed — run bash \S+browser\.sh ensure\n$/);
});
