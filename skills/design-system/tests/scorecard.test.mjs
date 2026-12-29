import assert from 'node:assert/strict';
import { readFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadLayer } from '../scripts/lib/layer.mjs';
import { rubric } from '../scripts/lib/scorecard.mjs';
import { sourceHash } from '../scripts/lib/workshop.mjs';
import { commit, fixture, project, readJson, run, SKILL, write } from './helpers.mjs';

const OLD = { 'libs/ui/old/old.component.ts': "@Component({ selector: 'ui-old', template: `<i></i>` })\nexport class OldComponent {}\n" };
const WHY = 'The two variants take the same tokens for the same job';
const score = (dir, args = []) => {
  const done = run(dir, 'scorecard.mjs', ['--out', 'out', ...args]);
  return { ...done, card: done.code === 0 ? readJson(dir, 'out/scorecard.json') : null };
};
const line = (card, name, id) => (name === 'system' ? card.system : card.components.find((c) => c.name === name).lines).find((l) => l.id === id);
const fails = (card, name) => card.components.find((c) => c.name === name).lines.filter((l) => l.status === 'fail').map((l) => l.id);

test('the lines of the fixture', () => {
  const { out, card } = score(fixture('angular'));
  assert.match(out, /^STACK: angular /m);
  assert.match(out, /^INVENTORY: 4 components /m);
  assert.match(out, /^VALUES: colour 3 values, 3 tokens; font-size 1 values, 1 tokens; spacing 5 values, 2 tokens; radius 1 values, 1 tokens$/m);
  assert.match(out, /^SCORECARD: 3 components — 0 stable, 3 candidate; 23 lines not measured, 4 to judge$/m);
  assert.match(out, /^SYSTEM: usage 50% · conformance 0 · raw values 6 · direction 0 · stable 0 of 3$/m);
  assert.deepEqual(out.match(/^WORST: .*$/gm), [
    'WORST: BadgeComponent — tokens-only, no-product, states, content, no-passthrough',
    'WORST: TableComponent — states, content, text-inputs',
    'WORST: ButtonComponent — states',
  ]);
  assert.deepEqual(card.components.map((c) => [c.name, c.layer, c.status]), [['ButtonComponent', 'base', 'candidate'], ['TableComponent', 'base', 'candidate'], ['BadgeComponent', 'base', 'candidate']].sort((a, b) => card.components.findIndex((c) => c.name === a[0]) - card.components.findIndex((c) => c.name === b[0])));
});

test('badge fails no-product and no-passthrough, with the detail', () => {
  const { card } = score(fixture('angular'));
  assert.deepEqual([line(card, 'BadgeComponent', 'no-product').detail, line(card, 'BadgeComponent', 'no-passthrough').detail], ['@app/api', 'class']);
  assert.match(line(card, 'BadgeComponent', 'tokens-only').detail, /^3 raw values: libs\/ui\/badge\/badge\.component\.ts:8/);
  assert.equal(line(card, 'ButtonComponent', 'states').detail, 'no story for: size=sm, size=md, variant=secondary');
});

test('narrow, axe, keyboard, baseline and the workshop build are not-measured with the reason', () => {
  const { card } = score(fixture('angular'));
  for (const id of ['narrow', 'axe', 'keyboard', 'baseline']) assert.deepEqual(line(card, 'ButtonComponent', id), { id, how: 'measured', status: 'not-measured', detail: 'needs the workshop' });
  assert.equal(line(card, 'system', 'workshop-builds').detail, 'needs the workshop');
});

const BUTTON = 'libs/ui/button/button.component.ts#ButtonComponent';
const BUILT = { dir: '.', version: '10.1.0', built: true, stories: 2, error: null };
const row = (id, more = {}) => ({ id, component: BUTTON, status: 'ok', baseline: 'same', overflow: [], axe: [], keyboard: { focusable: 1, reached: 1, noFocusStyle: [] }, states: [], error: null, ...more });
const STALE = 'the code changed after the workshop was built — build it and shoot the stories again';
const shot = (rows, { workshop = BUILT, extra = {} } = {}) => {
  const dir = fixture('angular', extra);
  write(dir, { 'out/workshop.json': { ...workshop, sources: sourceHash(dir, loadLayer(dir), join(dir, 'out')) }, 'out/stories.json': rows });
  return dir;
};
const workshopLines = (card, name = 'ButtonComponent') => Object.fromEntries(['narrow', 'axe', 'keyboard', 'baseline'].map((id) => [id, [line(card, name, id).status, line(card, name, id).detail]]));

test('workshop-builds: pass when built, fail with the error', () => {
  assert.deepEqual(line(score(shot([])).card, 'system', 'workshop-builds'), { id: 'workshop-builds', how: 'measured', status: 'pass', detail: '' });
  const broken = line(score(shot([], { workshop: { ...BUILT, built: false, stories: null, error: 'Module not found: ./nope' } })).card, 'system', 'workshop-builds');
  assert.deepEqual([broken.status, broken.detail], ['fail', 'Module not found: ./nope']);
});

test('the story lines pass from clean rows in the baseline', () => {
  const { card, out } = score(shot([row('button--default'), row('button--disabled', { keyboard: { focusable: 0, reached: 0, noFocusStyle: [] } })]));
  assert.deepEqual(workshopLines(card), { narrow: ['pass', ''], axe: ['pass', ''], keyboard: ['pass', ''], baseline: ['pass', ''] });
  assert.match(out, /; 16 lines not measured, /);
});

const open = (problem) => ({ state: 'open', selector: 'button.menu', problem });
test('opens fails with the first problem of an open state; not-applicable with no such state; not-measured for a row with no states', () => {
  const opens = (...rows) => { const found = line(score(shot(rows)).card, 'ButtonComponent', 'opens'); return [found.status, found.detail]; };
  assert.deepEqual(opens(row('button--default', { states: [{ state: 'hover', selector: 'button' }] })), ['not-applicable', '']);
  assert.deepEqual(opens(row('button--default'), row('button--menu', { states: [open(null)] })), ['pass', '']);
  assert.deepEqual(opens(row('button--menu', { states: [open(null), open('the click changed no pixel')] })), ['fail', 'button--menu: the click changed no pixel — button.menu']);
  assert.deepEqual(opens(row('button--default'), row('button--old', { states: undefined })), ['not-measured', 'shoot the stories again']);
});

test('docs fails with the error of the Docs page; not-applicable with no Docs page; a docs row is not a story', () => {
  const page = (more = {}) => ({ id: 'button--docs', kind: 'docs', component: BUTTON, status: 'ok', error: null, ...more });
  const docs = (...rows) => { const { card } = score(shot(rows)); return [line(card, 'ButtonComponent', 'docs').status, line(card, 'ButtonComponent', 'docs').detail, line(card, 'ButtonComponent', 'baseline').status]; };
  assert.deepEqual(docs(row('button--default')), ['not-applicable', '', 'pass']);
  assert.deepEqual(docs(row('button--default'), page()), ['pass', '', 'pass']);
  assert.deepEqual(docs(row('button--default'), page({ status: 'error', error: 'the block did not render' })), ['fail', 'button--docs: the block did not render', 'pass']);
  assert.deepEqual(docs(page()), ['not-measured', 'shoot the stories again', 'not-measured']);
});

test('narrow fails with the first overflow at 320; axe with the first violation', () => {
  const rows = [
    row('button--default', { overflow: [{ width: 1280, selector: 'html', by: 9 }], axe: [] }),
    row('button--long', { overflow: [{ width: 320, selector: '.btn > span', by: 80 }, { width: 320, selector: '.x', by: 2 }], axe: [{ id: 'button-name', impact: 'critical', nodes: 1 }, { id: 'color-contrast', impact: 'serious', nodes: 2 }] }),
  ];
  const found = workshopLines(score(shot(rows)).card);
  assert.deepEqual([found.narrow, found.axe], [['fail', 'button--long: .btn > span by 80 px'], ['fail', 'button--long: button-name (critical)']]);
  assert.deepEqual(workshopLines(score(shot([row('button--long', { overflow: [{ selector: 'html', by: 80 }] })])).card).narrow, ['fail', 'button--long: html by 80 px']);
});

test('keyboard fails for an element that the Tab key does not reach, and for no focus style; not-applicable with no focusable element', () => {
  const keyboard = (...rows) => workshopLines(score(shot(rows)).card).keyboard;
  assert.deepEqual(keyboard(row('button--default', { keyboard: { focusable: 3, reached: 2, noFocusStyle: [] } })), ['fail', 'button--default: the Tab key reached 2 of 3']);
  assert.deepEqual(keyboard(row('button--default'), row('button--ghost', { keyboard: { focusable: 1, reached: 1, noFocusStyle: ['button.ghost'] } })), ['fail', 'button--ghost: no focus style on button.ghost']);
  assert.deepEqual(keyboard(row('button--default', { keyboard: { focusable: 0, reached: 0, noFocusStyle: [] } })), ['not-applicable', '']);
});

test('baseline fails for a story that is error, unstable, changed, or not in the baseline', () => {
  const rows = [row('button--default'), row('button--clock', { status: 'unstable' }), row('button--broken', { status: 'error', error: 'x is not defined' }), row('button--new', { baseline: 'none' })];
  const found = workshopLines(score(shot(rows)).card);
  assert.deepEqual(found.baseline, ['fail', 'button--clock unstable, button--broken error, button--new is not in the baseline']);
  assert.deepEqual([found.narrow, found.axe, found.keyboard], Array(3).fill(['not-measured', 'button--broken did not render']));
  const baseline = (more) => workshopLines(score(shot([row('button--default'), row('button--ghost', more)])).card).baseline;
  assert.deepEqual(baseline({ baseline: 'changed' }), ['fail', 'button--ghost differs from the baseline']);
  assert.deepEqual(baseline({ baseline: undefined }), ['fail', 'button--ghost is not in the baseline']);
  assert.deepEqual(baseline({ baseline: 'nope' }), ['fail', 'button--ghost is not in the baseline']);
});

test('a story id in baseline/index.json does not make the baseline line pass', () => {
  const dir = shot([row('button--default', { baseline: 'changed' })]);
  write(dir, { 'out/baseline/index.json': { 'button--default': { component: BUTTON, sha256: { 1280: 'a', 320: 'b' } } } });
  assert.deepEqual(workshopLines(score(dir).card).baseline, ['fail', 'button--default differs from the baseline']);
});

test('the code changed after the build, or workshop.json has no hash: the workshop lines are not-measured', () => {
  const stale = { narrow: ['not-measured', STALE], axe: ['not-measured', STALE], keyboard: ['not-measured', STALE], baseline: ['not-measured', STALE] };
  const dir = shot([row('button--default')]);
  assert.deepEqual(workshopLines(score(dir).card).baseline, ['pass', '']);
  write(dir, { 'libs/ui/button/button.component.scss': '.btn { outline: none; }' });
  const { card } = score(dir);
  assert.deepEqual(workshopLines(card), stale);
  assert.deepEqual(line(card, 'system', 'workshop-builds'), { id: 'workshop-builds', how: 'measured', status: 'not-measured', detail: STALE });
  const none = shot([row('button--default')]);
  write(none, { 'out/workshop.json': BUILT });
  assert.deepEqual(workshopLines(score(none).card), stale);
  assert.equal(line(score(none).card, 'system', 'workshop-builds').status, 'not-measured');
});

test('a component with no story row, or stories older than the workshop: shoot the stories again', () => {
  const again = Object.fromEntries(['narrow', 'axe', 'keyboard', 'baseline'].map((id) => [id, ['not-measured', 'shoot the stories again']]));
  const dir = shot([row('button--default')]);
  assert.deepEqual(workshopLines(score(dir).card, 'TableComponent'), again);
  assert.deepEqual(workshopLines(score(dir).card).narrow, ['pass', '']);
  utimesSync(join(dir, 'out/stories.json'), new Date(Date.now() - 60000), new Date(Date.now() - 60000));
  assert.deepEqual(workshopLines(score(dir).card), again);
  const none = shot([]);
  assert.deepEqual(workshopLines(score(none).card), again);
});

test('a workshop that does not build keeps the story lines not-measured', () => {
  const { card } = score(shot([row('button--default')], { workshop: { ...BUILT, built: false, error: 'boom' } }));
  assert.deepEqual(workshopLines(card).narrow, ['not-measured', 'the workshop does not build']);
});

test('a row may name its component by name only', () => {
  assert.deepEqual(workshopLines(score(shot([row('button--default', { component: 'ButtonComponent' })])).card).baseline, ['pass', '']);
});

test('a workshop file that is not valid is refused', () => {
  const refused = (files, pattern) => { const dir = shot([row('button--default')]); write(dir, files); const done = score(dir); assert.equal(done.code, 2); assert.match(done.err, pattern); };
  refused({ 'out/workshop.json': '{ nope' }, /^out\/workshop\.json: does not parse/);
  refused({ 'out/stories.json': { rows: [] } }, /^out\/stories\.json: must be a list of story rows/);
});

test('a component becomes stable when each line passes', () => {
  const key = 'libs/ui/icon/icon.component.ts#IconComponent';
  const rows = ['icon--default', 'icon--disabled'].map((id) => row(id, { component: key, keyboard: { focusable: 0, reached: 0, noFocusStyle: [] } }));
  const dir = shot(rows, { extra: { 'libs/ui/icon/icon.component.ts': "@Component({ selector: 'ui-icon', template: `<i></i>` })\nexport class IconComponent {}\n", 'libs/ui/icon/icon.stories.ts': "export default { component: IconComponent };\nexport const Default = {};\nexport const Disabled = {};\n" } });
  write(dir, { 'out/judged.json': { lines: ['family', 'composes'].map((id) => ({ scope: 'IconComponent', id, verdict: 'pass', why: WHY })) } });
  const { card, out } = score(dir);
  const icon = card.components.find((c) => c.name === 'IconComponent');
  assert.deepEqual(icon.lines.filter((l) => !['pass', 'not-applicable'].includes(l.status)), []);
  assert.equal(icon.status, 'stable');
  assert.match(out, / 1 stable, 3 candidate; /);
});

test('a component with only not-measured lines left is candidate, never stable', () => {
  const dir = fixture('angular', { 'libs/ui/icon/icon.component.ts': "@Component({ selector: 'ui-icon', template: `<i></i>` })\nexport class IconComponent {}\n", 'libs/ui/icon/icon.stories.ts': "export default { component: IconComponent };\nexport const Default = {};\nexport const Disabled = {};\n" });
  write(dir, { 'out/judged.json': { lines: ['family', 'composes'].map((id) => ({ scope: 'IconComponent', id, verdict: 'pass', why: WHY })) } });
  const { card } = score(dir);
  const icon = card.components.find((c) => c.name === 'IconComponent');
  assert.deepEqual([...new Set(icon.lines.map((l) => l.status))].sort(), ['not-applicable', 'not-measured', 'pass']);
  assert.equal(icon.status, 'candidate');
});

test('with no layer file a base component that uses tokens only passes tokens-only', () => {
  const dir = project({ 'package.json': { dependencies: { react: '19' } }, 'src/ui/Btn.tsx': "import './Btn.css';\nexport function Btn() { return <i className=\"btn\" />; }", 'src/ui/Btn.css': '.btn { color: var(--fg); }', 'src/App.tsx': "export function App() { return <Btn />; }" });
  const { card } = score(dir);
  assert.deepEqual(card.components.map((c) => [c.name, c.layer, line(card, c.name, 'tokens-only').status]), [['Btn', 'base', 'pass']]);
});

test('a variant input whose type is in another file is not-measured, not a fail', () => {
  const dir = fixture('react', { 'src/ui/Tag.tsx': "import type { TagProps } from './types';\nexport function Tag({ variant }: TagProps) { return <i />; }" });
  write(dir, { 'src/pages/People.tsx': 'export function People() { return <Tag />; }' });
  assert.deepEqual(line(score(dir).card, 'Tag', 'typed-inputs'), { id: 'typed-inputs', how: 'measured', status: 'not-measured', detail: 'the type of variant is in another file' });
});

test('token-misuse does not count a variable outside the token files', () => {
  const dir = fixture('angular');
  write(dir, { 'apps/web/src/app/people/local.scss': '$unused-local: 3px;' });
  assert.equal(line(score(dir).card, 'system', 'token-misuse').status, 'pass');
});

test('a judged line of a component with no stories is not-measured', () => {
  assert.deepEqual(line(score(fixture('angular')).card, 'TableComponent', 'family'), { id: 'family', how: 'judged', status: 'not-measured', detail: 'no stories' });
});

test('usage: 2 of 4 buttons is 50%, fail', () => {
  assert.deepEqual(line(score(fixture('angular')).card, 'system', 'usage'), { id: 'usage', how: 'measured', status: 'fail', detail: 'ui-button 50%' });
});

test('conformance counts ::ng-deep and a class on a system component in a page', () => {
  const dir = fixture('angular');
  write(dir, {
    'apps/web/src/app/people/people.page.scss': ':host ::ng-deep .btn { margin: var(--gap-sm) !important; }\n',
    'apps/web/src/app/people/people.page.html': '<ui-button class="wide">Save</ui-button>\n<ui-button>Go</ui-button>\n<ui-table style="width: 100%"></ui-table>',
    'libs/ui/table/table.component.scss': '.a { margin: var(--gap-sm) !important; }',
  });
  const found = line(score(dir).card, 'system', 'conformance');
  assert.equal(found.status, 'fail');
  assert.match(found.detail, /^4: apps\/web\/src\/app\/people\/people\.page\.html:1 <ui-button> class or style, /);
});

test('scale-ratio, token-misuse, direction and raw-values', () => {
  const { card } = score(fixture('angular', { 'libs/ui/x.ts': "import { PeoplePage } from '../../apps/web/src/app/people/people.page';\n", 'libs/ui/tokens/more.css': ':root { --gap-xl: 32px; }' }));
  assert.deepEqual([line(card, 'system', 'scale-ratio').status, line(card, 'system', 'scale-ratio').detail], ['fail', 'spacing 6 values, 3 tokens']);
  assert.equal(line(card, 'system', 'token-misuse').detail, '1 tokens that nothing uses: --gap-xl');
  assert.equal(line(score(fixture('angular')).card, 'system', 'token-misuse').status, 'pass');
  assert.deepEqual([line(card, 'system', 'direction').status, line(card, 'system', 'direction').detail], ['fail', 'libs/ui/x.ts:1']);
  assert.equal(line(card, 'system', 'raw-values').detail, '6 in 2 files');
});

test('each line id of CHECKLIST.md is in scorecard.json, and each id of scorecard.json is in CHECKLIST.md', () => {
  const { card } = score(fixture('angular'));
  const text = readFileSync(join(SKILL, 'CHECKLIST.md'), 'utf8');
  const ids = [...text.split('## A component')[1].matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => m[1]);
  assert.deepEqual(card.components[0].lines.map((l) => l.id), ids.slice(0, 16));
  assert.deepEqual(card.system.map((l) => l.id), ids.slice(16));
  assert.deepEqual(rubric().component.filter((l) => l.judged).map((l) => l.id), ['family', 'composes']);
  assert.deepEqual(rubric().system.filter((l) => l.judged).map((l) => l.id), ['duplicates', 'naming']);
  for (const entry of [...rubric().component, ...rubric().system]) assert.equal(entry.question !== '', entry.judged, entry.id);
});

test('to-judge.json holds a question for each judged line and each unsorted component', () => {
  const dir = fixture('angular');
  const layer = readJson(dir, '.delivery-skills/design-system.json');
  write(dir, { ...OLD, '.delivery-skills/design-system.json': { ...layer, layers: { tokens: layer.layers.tokens } } });
  score(dir);
  const todo = readJson(dir, 'out/to-judge.json');
  assert.deepEqual(todo.unsorted.map((c) => [c.name, c.file, c.usedBy]), [['OldComponent', 'libs/ui/old/old.component.ts', 0]]);
  assert.deepEqual(todo.lines.map((l) => [l.scope, l.id]), [['ButtonComponent', 'family'], ['ButtonComponent', 'composes'], ['system', 'duplicates'], ['system', 'naming']]);
  assert.match(todo.lines[0].question, /same tokens for the same job/);
  assert.deepEqual(todo.lines[0].evidence, ['libs/ui/button/button.component.ts', 'libs/ui/button/button.component.html', 'libs/ui/button/button.component.scss', 'libs/ui/button/button.stories.ts']);
  assert.deepEqual(todo.lines[3].evidence, ['libs/ui/tokens/tokens.css']);
});

test('judged.json: a verdict sets the line; a missing one stays to-judge; a layer row sorts a component', () => {
  const dir = fixture('angular');
  const layer = readJson(dir, '.delivery-skills/design-system.json');
  write(dir, { ...OLD, '.delivery-skills/design-system.json': { ...layer, layers: { tokens: layer.layers.tokens } } });
  write(dir, { 'out/judged.json': { layers: [{ name: 'OldComponent', layer: 'base', why: 'It takes no input and uses no other component' }], lines: [{ scope: 'ButtonComponent', id: 'family', verdict: 'fail', why: WHY }] } });
  const { card, out } = score(dir);
  assert.deepEqual(line(card, 'ButtonComponent', 'family'), { id: 'family', how: 'judged', status: 'fail', detail: WHY });
  assert.equal(line(card, 'ButtonComponent', 'composes').status, 'to-judge');
  assert.equal(card.components.find((c) => c.name === 'OldComponent').layer, 'base');
  assert.match(out, /; \d+ lines not measured, 3 to judge$/m);
});

test('judged.json: a why under 24 characters is refused with the index', () => {
  const dir = fixture('angular', { 'out/judged.json': { lines: [{ scope: 'ButtonComponent', id: 'family', verdict: 'pass', why: 'ok' }] } });
  const done = score(dir);
  assert.equal(done.code, 2);
  assert.match(done.err, /^out\/judged\.json: lines\[0\]: why must say why/m);
});

test('judged.json: a verdict for a measured id is refused', () => {
  const done = score(fixture('angular', { 'out/judged.json': { lines: [{ scope: 'ButtonComponent', id: 'tokens-only', verdict: 'pass', why: WHY }] } }));
  assert.equal(done.code, 2);
  assert.match(done.err, /tokens-only is measured/);
});

test('judged.json: an unknown scope, id, verdict, layer and key, and a line that is not to judge', () => {
  const refused = (judged, pattern) => { const done = score(fixture('angular', { 'out/judged.json': judged })); assert.equal(done.code, 2); assert.match(done.err, pattern); };
  refused({ lines: [{ scope: 'Nope', id: 'family', verdict: 'pass', why: WHY }] }, /lines\[0\]: unknown scope "Nope"/);
  refused({ lines: [{ scope: 'system', id: 'family', verdict: 'pass', why: WHY }] }, /lines\[0\]: unknown id "family"/);
  refused({ lines: [{ scope: 'system', id: 'naming', verdict: 'maybe', why: WHY }] }, /verdict must be pass or fail/);
  refused({ lines: [{ scope: 'TableComponent', id: 'family', verdict: 'pass', why: WHY }] }, /TableComponent family is not a line to judge/);
  refused({ verdicts: [] }, /unknown key "verdicts"/);
  refused('{ nope', /does not parse/);
});

test('judged.json: a layer for a component that is not unsorted is refused', () => {
  const done = score(fixture('angular', { 'out/judged.json': { layers: [{ name: 'ButtonComponent', layer: 'patterns', why: WHY }] } }));
  assert.equal(done.code, 2);
  assert.match(done.err, /layers\[0\]: "ButtonComponent" is not an unsorted component/);
});

test('--before prints the BEFORE line and GONE', () => {
  const dir = fixture('angular', OLD);
  run(dir, 'scorecard.mjs', ['--out', 'old']);
  write(dir, { 'apps/web/src/app/people/people.page.html': '<ui-button>Save</ui-button>', 'libs/ui/badge/badge.component.ts': '' });
  const { out } = score(dir, ['--before', 'old']);
  assert.match(out, /^BEFORE: usage 50% → 100% · raw values 6 → 3 · stable 0 → 0 of 3$/m);
  assert.deepEqual(out.match(/^GONE: .*$/gm), ['GONE: BadgeComponent']);
  assert.equal(score(dir, ['--before', 'nope']).code, 2);
});

test('a project with no layer file and an unknown framework: SYSTEM line, 0 components, exit 0', () => {
  const done = score(project({ 'src/A.vue': '<template><button>Go</button></template>\n<style>\n.a { color: #123; }\n</style>', 'src/a.css': '.b { margin: 3px; }' }));
  assert.equal(done.code, 0);
  assert.equal(done.err, '');
  assert.match(done.out, /^STACK: unknown · css · .* stack: unknown$/m);
  assert.match(done.out, /^stack: unknown — components not read$/m);
  assert.match(done.out, /^SCORECARD: 0 components — 0 stable, 0 candidate; 5 lines not measured, 0 to judge$/m);
  assert.match(done.out, /^SYSTEM: usage - · conformance 0 · raw values 2 · direction 0 · stable 0 of 0$/m);
});

test('not a git repository: the scorecard is still made', () => {
  const done = score(project({ 'src/a.css': '.b { margin: 3px; }' }, { repo: false }));
  assert.equal(done.code, 0);
  assert.equal(done.card.commit, null);
});

test('the scorecard is in the artifact index, with the commit', () => {
  const dir = fixture('angular');
  commit(dir);
  const { card } = score(dir);
  assert.match(card.commit, /^[0-9a-f]{40}$/);
  assert.equal(readJson(dir, '.delivery-skills/.artifacts.json')['ds-scorecard'].path, 'out/scorecard.json');
});

test('wrong usage', () => assert.equal(run(fixture('angular'), 'scorecard.mjs', []).code, 2));
