import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { byComponent, readDocs, readIndex, requiredFor, Unreadable } from '../scripts/lib/story-index.mjs';
import { project, SKILL } from './helpers.mjs';

const WORKSHOP = join(SKILL, 'tests/fixtures/workshop');
const BUTTON = { name: 'Button', selector: null, file: 'src/ui/Button.tsx', layer: 'base', inputs: [], stories: { file: 'src/ui/Button.stories.tsx', names: [] } };
const BADGE = { name: 'Badge', selector: null, file: 'src/ui/Badge.tsx', layer: 'base', inputs: [], stories: { file: 'src/ui/Badge.stories.tsx', names: [] } };
const layer = (base) => ({ states: { base, patterns: [], components: {} }, variantInputs: ['variant'] });

test('a docs entry gives a Docs page with its story files; one with no id is not read', () => {
  assert.deepEqual(readDocs(WORKSHOP, 'apps/web'), [{ id: 'base-button--docs', files: ['apps/web/src/ui/Button.stories.tsx'] }]);
  const dir = project({ 'index.json': { v: 5, entries: { a: { type: 'docs', id: 'intro--docs', importPath: './docs/Intro.mdx', storiesImports: ['./src/A.stories.ts'] }, b: { type: 'docs' }, c: { type: 'story', id: 'a--b', title: 'A', name: 'B', importPath: './src/A.stories.ts' } } } });
  assert.deepEqual(readDocs(dir), [{ id: 'intro--docs', files: ['docs/Intro.mdx', 'src/A.stories.ts'] }]);
});

test('4 stories of 2 components and 1 docs entry give 4 stories', () => {
  assert.deepEqual(readIndex(WORKSHOP), [
    { id: 'base-badge--default', title: 'Base/Badge', name: 'Default', file: 'src/ui/Badge.stories.tsx' },
    { id: 'base-badge--long-label', title: 'Base/Badge', name: 'Long Label', file: 'src/ui/Badge.stories.tsx' },
    { id: 'base-button--default', title: 'Base/Button', name: 'Default', file: 'src/ui/Button.stories.tsx' },
    { id: 'base-button--disabled', title: 'Base/Button', name: 'Disabled', file: 'src/ui/Button.stories.tsx' },
  ]);
});

test('version 4 has no type on a story; an importPath above the root stays as it is', () => {
  const dir = project({ 'index.json': { v: 4, entries: { 'a--b': { id: 'a--b', title: 'A', name: 'B', importPath: '../lib/a.stories.ts' }, 'a--docs': { id: 'a--docs', type: 'docs', title: 'A', name: 'Docs', importPath: './a.mdx' } } } }, { repo: false });
  assert.deepEqual(readIndex(dir), [{ id: 'a--b', title: 'A', name: 'B', file: '../lib/a.stories.ts' }]);
});

test('a file that is not such an index is unreadable', () => {
  const bad = (files, pattern) => assert.throws(() => readIndex(project(files, { repo: false })), (error) => error instanceof Unreadable && pattern.test(error.message));
  bad({}, /no index\.json/);
  bad({ 'index.json': '{' }, /does not parse/);
  bad({ 'index.json': { v: 3, stories: {} } }, /version 3/);
  bad({ 'index.json': { v: 5, entries: [] } }, /entries/);
  bad({ 'index.json': { v: 5, entries: { 'a--b': { id: '../a', title: 'A', name: 'B', importPath: './a.stories.ts' } } } }, /a--b/);
  bad({ 'index.json': { v: 5, entries: { 'a--b': { id: 'a--b', title: 'A', name: 'B' } } } }, /a--b/);
});

test('a story belongs to the component whose story file is its file; the rest is unowned', () => {
  const stories = readIndex(WORKSHOP);
  const both = byComponent(stories, { components: [BUTTON, BADGE, { ...BADGE, name: 'Table', file: 'src/ui/Table.tsx', stories: null }] });
  assert.deepEqual([...both.components].map(([key, list]) => [key, list.map((story) => story.id)]), [
    ['src/ui/Button.tsx#Button', ['base-button--default', 'base-button--disabled']],
    ['src/ui/Badge.tsx#Badge', ['base-badge--default', 'base-badge--long-label']],
    ['src/ui/Table.tsx#Table', []],
  ]);
  assert.deepEqual(both.unowned, []);
  const one = byComponent(stories, { components: [BUTTON] });
  assert.deepEqual(one.unowned.map((story) => story.id), ['base-badge--default', 'base-badge--long-label']);
});

test('a workshop in a workspace: the story file of the component ends with the file of the index', () => {
  const inner = { ...BUTTON, file: 'apps/web/src/ui/Button.tsx', stories: { file: 'apps/web/src/ui/Button.stories.tsx', names: [] } };
  const found = byComponent(readIndex(WORKSHOP), { components: [inner] });
  assert.equal(found.components.get('apps/web/src/ui/Button.tsx#Button').length, 2);
  assert.equal(found.unowned.length, 2);
});

test('an importPath is relative to the directory of the workshop', () => {
  const entries = { 'a--b': { id: 'a--b', title: 'A', name: 'B', importPath: '../../libs/ui/src/a.stories.ts' }, 'c--d': { id: 'c--d', title: 'C', name: 'D', importPath: './src/c.stories.ts' } };
  const dir = project({ 'index.json': { v: 5, entries } }, { repo: false });
  assert.deepEqual(readIndex(dir, 'apps/web').map((story) => story.file), ['libs/ui/src/a.stories.ts', 'apps/web/src/c.stories.ts']);
});

test('an id with a letter of another script is read; an id with a "/" is not', () => {
  const entry = (id) => ({ v: 5, entries: { one: { id, title: 'A', name: 'B', importPath: './a.stories.ts' } } });
  assert.equal(readIndex(project({ 'index.json': entry('проверка--кнопка') }, { repo: false }))[0].id, 'проверка--кнопка');
  assert.throws(() => readIndex(project({ 'index.json': entry('a/b') }, { repo: false })), Unreadable);
});

test('two components with one name: each has the stories of the story file beside it', () => {
  const at = (dir, file = `src/${dir}/Button.stories.tsx`) => ({ ...BUTTON, file: `src/${dir}/Button.tsx`, stories: { file, names: [] } });
  const story = (id, file) => ({ id, title: id, name: 'Default', file });
  const stories = [story('a-button--default', 'src/a/Button.stories.tsx'), story('b-button--default', 'src/b/Button.stories.tsx')];
  // The inventory finds the story file by the name of the component, so the two have the file of the first.
  const found = byComponent(stories, { components: [at('a'), at('b', 'src/a/Button.stories.tsx')] });
  assert.deepEqual([...found.components].map(([key, list]) => [key, list.map((one) => one.id)]), [['src/a/Button.tsx#Button', ['a-button--default']], ['src/b/Button.tsx#Button', ['b-button--default']]]);
  assert.deepEqual([...found.files], [['src/a/Button.tsx#Button', 'src/a/Button.stories.tsx'], ['src/b/Button.tsx#Button', 'src/b/Button.stories.tsx']]);
  assert.deepEqual(found.unowned, []);
  const alone = byComponent(stories.slice(0, 1), { components: [at('a'), at('b', 'src/a/Button.stories.tsx')] });
  assert.deepEqual([alone.components.get('src/b/Button.tsx#Button'), alone.files.has('src/b/Button.tsx#Button')], [[], false]);
});

test('the end of a path that two workspaces have gives the story to no component', () => {
  const inner = (app) => ({ ...BUTTON, file: `apps/${app}/src/ui/Button.tsx`, stories: { file: `apps/${app}/src/ui/Button.stories.tsx`, names: [] } });
  const found = byComponent(readIndex(WORKSHOP), { components: [inner('web'), inner('admin')] });
  assert.deepEqual([...found.components.values()].map((list) => list.length), [0, 0]);
  assert.equal(found.unowned.length, 4);
  const exact = byComponent(readIndex(WORKSHOP, 'apps/admin'), { components: [inner('web'), inner('admin')] });
  assert.deepEqual([...exact.components.values()].map((list) => list.length), [0, 2]);
});

test('the required states with no story', () => {
  const stories = readIndex(WORKSHOP).filter((story) => story.title === 'Base/Button');
  assert.deepEqual(requiredFor(layer(['default', 'disabled', 'error']), BUTTON, stories), ['error']);
  assert.deepEqual(requiredFor(layer(['default', 'disabled']), BUTTON, stories), []);
  assert.deepEqual(requiredFor(layer(['default', 'disabled']), BUTTON, []), ['default', 'disabled']);
  const typed = { ...BUTTON, inputs: [{ name: 'variant', values: ['primary', 'secondary'] }] };
  assert.deepEqual(requiredFor(layer(['default']), typed, stories, "args: { variant: 'primary' }"), ['variant=secondary']);
});

test('a story path is from the workspace where the build ran, above the workshop', () => {
  const index = { v: 5, entries: { 'a--b': { id: 'a--b', title: 'A', name: 'B', importPath: './libs/ui/a.stories.ts', type: 'story' } } };
  const dir = project({ 'out/index.json': index, 'web/libs/ui/a.stories.ts': '', 'web/libs/host/.storybook/main.js': '' });
  assert.deepEqual(readIndex(join(dir, 'out'), 'web/libs/host', dir).map((story) => story.file), ['web/libs/ui/a.stories.ts']);
  assert.deepEqual(readIndex(join(dir, 'out'), 'web/libs/host').map((story) => story.file), ['web/libs/host/libs/ui/a.stories.ts']);
});
