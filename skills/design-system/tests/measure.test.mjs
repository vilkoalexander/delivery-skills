import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { missingStates } from '../scripts/lib/measure.mjs';
import { commit, fixture, git, project, readJson, run, write } from './helpers.mjs';

const STATES = { states: { base: ['default', 'disabled'], patterns: ['default', 'empty', 'loading', 'error'], components: {} }, variantInputs: ['variant', 'size'] };
const button = { name: 'ButtonComponent', selector: 'ui-button', layer: 'base', inputs: [{ name: 'variant', values: ['primary', 'secondary'] }, { name: 'size', values: ['sm', 'md'] }, { name: 'label', values: null }] };
const table = { name: 'TableComponent', selector: 'ui-table', layer: 'base', inputs: [] };
const page = 'apps/web/src/app/people/people.page.html';
const repo = (name = 'angular', extra = {}) => { const dir = fixture(name, extra); commit(dir); return dir; };
const check = (dir, files, base = 'HEAD') => run(dir, 'measure.mjs', ['check', ...files], { DELIVERY_BASE: base });
const edit = (dir, file, change) => write(dir, { [file]: change(readFileSync(join(dir, file), 'utf8')) });

test('the METER line of the fixture, with its areas', () => {
  const { out } = run(repo(), 'measure.mjs');
  // values: 3 in the badge, 3 in the page. elements: the 2 buttons of the page; the input of the table is in base.
  // imports: @app/api in the badge. states: button 3, table 2, badge 2.
  assert.match(out, /^METER: values 6 · elements 2 · imports 1 · states 7 · excepted 0$/m);
  assert.match(out, /^ {2}base\/badge: values 3 · elements 0 · imports 1$/m);
  assert.match(out, /^ {2}pages\/web: values 3 · elements 2 · imports 0$/m);
});

test('the react fixture has the same numbers: the style object of the badge is read', () => {
  assert.match(run(repo('react'), 'measure.mjs').out, /^METER: values 6 · elements 2 · imports 1 · states 7 · excepted 0$/m);
});

test('missingStates: disabled is met by a story name, a variant value by the story text', () => {
  assert.deepEqual(missingStates(STATES, button, { names: ['Default', 'PrimaryDisabled'], text: "variant: 'primary'" }), ['variant=secondary', 'size=sm', 'size=md']);
});

test('missingStates: a component with no story misses each state', () => assert.deepEqual(missingStates(STATES, table, null), ['default', 'disabled']));

test('missingStates: the states of one component come before the states of its layer; a page needs none', () => {
  const layer = { ...STATES, states: { ...STATES.states, components: { 'ui-table': ['default', 'empty'] } } };
  assert.deepEqual(missingStates(layer, table, { names: ['Default'], text: '' }), ['empty']);
  assert.deepEqual(missingStates(STATES, { ...button, layer: 'pages' }, null), []);
});

test('an exception removes its row and is counted', () => {
  const dir = repo();
  const layer = readJson(dir, '.delivery-skills/design-system.json');
  write(dir, { '.delivery-skills/design-system.json': { ...layer, exceptions: [{ match: 'badge.component.ts import @app/api', reason: 'The badge shows a status type that the API owns' }] } });
  assert.match(run(dir, 'measure.mjs').out, /^METER: values 6 · elements 2 · imports 0 · states 7 · excepted 1$/m);
});

test('check: a new raw button in a page is UP, exit 1', () => {
  const dir = repo();
  edit(dir, page, (body) => `${body}<button>More</button>\n`);
  const done = check(dir, [page]);
  assert.equal(done.code, 1);
  assert.equal(done.out, `UP: ${page} element 2 → 3\n`);
});

test('check: a raw button replaced by ui-button is silent, exit 0', () => {
  const dir = repo();
  edit(dir, page, (body) => body.replace('<button>Remove</button>', '<ui-button>Remove</ui-button>'));
  assert.deepEqual([check(dir, [page]).code, check(dir, [page]).all], [0, '']);
});

test('check: one fixed and one added in the same file is not UP', () => {
  const dir = repo();
  edit(dir, page, (body) => body.replace('<button>Remove</button>', '<ui-button>Remove</ui-button><button>More</button>'));
  assert.equal(check(dir, [page]).code, 0);
});

test('check: a new file is compared with zeros, and a file that is gone is zeros', () => {
  const dir = repo();
  write(dir, { 'apps/web/src/app/new/new.page.scss': '.a { color: #123; }' });
  rmSync(join(dir, 'apps/web/src/app/people/people.page.scss'));
  const done = check(dir, ['apps/web/src/app/new/new.page.scss', 'apps/web/src/app/people/people.page.scss']);
  assert.equal(done.out, 'UP: apps/web/src/app/new/new.page.scss value 0 → 1\n');
});

test('check: a file that was moved is not UP', () => {
  const dir = repo();
  git(dir, 'mv', page, 'apps/web/src/app/people/list.page.html');
  const done = check(dir, [page, 'apps/web/src/app/people/list.page.html']);
  assert.deepEqual([done.code, done.all], [0, '']);
});

test('check: a story file and a test file with a raw button are not counted, as in the meter', () => {
  const dir = repo();
  write(dir, { 'apps/web/src/app/people/people.stories.ts': 'export default { template: `<button style="margin: 3px">x</button>` };', 'apps/web/src/app/people/people.spec.ts': 'const t = { template: `<button>x</button>` };', 'tools/x.html': '<button>x</button>' });
  const done = check(dir, ['apps/web/src/app/people/people.stories.ts', 'apps/web/src/app/people/people.spec.ts', 'tools/x.html']);
  assert.deepEqual([done.code, done.all], [0, '']);
});

test('check: a raw element with a style object and a handler in a React page is UP', () => {
  const dir = repo('react');
  edit(dir, 'src/pages/People.tsx', (body) => body.replace('<h1>', "<div style={{ margin: 17, background: '#abcdef' }}><button onClick={() => { a(); }}>x</button></div><h1>"));
  assert.equal(check(dir, ['src/pages/People.tsx']).out, 'UP: src/pages/People.tsx value 0 → 2\nUP: src/pages/People.tsx element 2 → 3\n');
});

test('with a tailwind.config at the root, the meter and the values count the same', () => {
  const dir = repo('react', { 'tailwind.config.js': '' });
  edit(dir, 'src/pages/People.tsx', (body) => body.replace('<main>', '<main className="bg-white">'));
  const raw = Number(run(dir, 'values.mjs').out.match(/^RAW: (\d+)/m)[1]);
  assert.match(run(dir, 'measure.mjs').out, new RegExp(`^METER: values ${raw} `, 'm'));
});

test('the meter outside a git repository', () => {
  const done = run(project({ 'src/a.css': '.a { color: #123; }' }, { repo: false }), 'measure.mjs');
  assert.deepEqual([done.code, done.err], [0, '']);
  assert.match(done.out, /^METER: values 1 /m);
});

test('check: a new import of a page in base is UP import', () => {
  const dir = repo();
  write(dir, { 'libs/ui/x.ts': "import { PeoplePage } from '../../apps/web/src/app/people/people.page';\n" });
  assert.equal(check(dir, ['libs/ui/x.ts']).out, 'UP: libs/ui/x.ts import 0 → 1\n');
});

test('check: a story removed from a component is UP state', () => {
  const dir = repo();
  rmSync(join(dir, 'libs/ui/button/button.stories.ts'));
  const done = check(dir, ['libs/ui/button/button.stories.ts']);
  assert.equal(done.code, 1);
  assert.equal(done.out, 'UP: libs/ui/button/button.component.ts state 3 → 6\n');
});

test('check: a new variant value with no story is UP state; a new story for it is silent', () => {
  const dir = repo();
  edit(dir, 'libs/ui/button/button.component.ts', (body) => body.replace("'primary' | 'secondary'", "'primary' | 'secondary' | 'danger'"));
  assert.equal(check(dir, ['libs/ui/button/button.component.ts']).out, 'UP: libs/ui/button/button.component.ts state 3 → 4\n');
  edit(dir, 'libs/ui/button/button.stories.ts', (body) => `${body}export const Danger = { args: { variant: 'danger' } };\n`);
  assert.equal(check(dir, ['libs/ui/button/button.component.ts', 'libs/ui/button/button.stories.ts']).code, 0);
});

test('check: a path relative to a directory below the root', () => {
  const dir = repo();
  edit(dir, page, (body) => `${body}<button>More</button>\n`);
  const done = run(join(dir, 'apps/web'), 'measure.mjs', ['check', 'src/app/people/people.page.html'], { DELIVERY_BASE: 'HEAD' });
  assert.match(done.out, /^UP: apps\/web\/src\/app\/people\/people\.page\.html element 2 → 3$/m);
});

test('check: with DELIVERY_BASE not set the base is HEAD, as in the static gate', () => {
  const dir = repo();
  edit(dir, page, (body) => `${body}<button>More</button>\n`);
  assert.equal(run(dir, 'measure.mjs', ['check', page], { DELIVERY_BASE: '' }).out, `UP: ${page} element 2 → 3\n`);
});

test('check: the base is a tree, as the snapshot of a run gives it', () => {
  const dir = repo();
  const tree = git(dir, 'rev-parse', 'HEAD^{tree}').stdout.trim();
  edit(dir, page, (body) => `${body}<button>More</button>\n`);
  assert.equal(check(dir, [page], tree).out, `UP: ${page} element 2 → 3\n`);
});

test('check: a repository with no commit', () => {
  const done = run(fixture('angular'), 'measure.mjs', ['check', page], { DELIVERY_BASE: '' });
  assert.equal(done.code, 1);
  assert.match(done.err, /^COULD NOT RUN: the base names no tree: HEAD$/m);
});

test('check: DELIVERY_BASE names no tree', () => {
  const done = check(repo(), [page], 'nope');
  assert.equal(done.code, 1);
  assert.match(done.err, /^COULD NOT RUN: the base names no tree: nope$/m);
});

test('check: not a git repository', () => {
  const done = check(project({ 'a.css': '' }, { repo: false }), ['a.css']);
  assert.equal(done.code, 1);
  assert.match(done.err, /^COULD NOT RUN: not a git repository$/m);
});

test('wrong usage', () => {
  assert.equal(run(repo(), 'measure.mjs', ['check']).code, 2);
  assert.equal(run(repo(), 'measure.mjs', ['nope']).code, 2);
});
