import assert from 'node:assert/strict';
import { test } from 'node:test';
import { candidates } from '../scripts/lib/candidates.mjs';

const LAYER = { states: { base: ['default', 'disabled'], patterns: ['default', 'empty'], components: { Card: ['default'] } } };
const component = (name, more = {}) => ({ name, selector: null, file: `ui/${name}.tsx`, files: [`ui/${name}.tsx`], layer: 'base', inputs: [], passthrough: [], imports: { components: [], product: [], against: [] }, usedBy: 0, ...more });
const element = (matcher, files, use = null) => ({ matcher, use, raw: files.map((file) => ({ file, line: 1, tag: matcher })) });
const run = (components, elements = []) => candidates({ components, elements }, LAYER);

test('an element with no component is missing from 5 raw uses', () => {
  assert.deepEqual(run([], [element('select', ['a', 'b', 'c', 'd'])]).missing, []);
  assert.deepEqual(run([], [element('select', ['b', 'a', 'a', 'c', 'd']), element('button', ['a', 'a', 'a', 'a', 'a'], 'ui-button')]).missing, [{ id: 'missing:select', matcher: 'select', uses: 5, files: ['a', 'b', 'c', 'd'] }]);
});

test('a base component with a product import is a split; a page is not', () => {
  const { splits } = run([component('Picker', { imports: { components: [], product: ['@app/api'], against: [] } }), component('Home', { layer: 'pages', imports: { components: [], product: ['@app/api'], against: [] } })]);
  assert.deepEqual(splits, [{ id: 'split:ui/Picker.tsx#Picker', component: 'Picker', file: 'ui/Picker.tsx', layer: 'base', imports: ['@app/api'] }]);
});

test('components with the same last word, or that wrap the same raw element, are one duplicate group', () => {
  const { duplicates } = run([component('IconButton', { usedBy: 2 }), component('PrimaryButtonComponent', { usedBy: 9 }), component('Card'), component('Chip'), component('Tag')], [element('span', ['ui/Chip.tsx', 'ui/Tag.tsx'])]);
  assert.deepEqual(duplicates.map((d) => [d.id.replace(/:[0-9a-f]{6}$/, ''), d.keep.name, d.components.map((c) => c.name)]), [['dup:word:Button', 'PrimaryButtonComponent', ['PrimaryButtonComponent', 'IconButton']], ['dup:wraps:span', 'Chip', ['Chip', 'Tag']]]);
});

test('the same members under two keys are one group', () => {
  const { duplicates } = run([component('IconButton'), component('TextButton')], [element('button', ['ui/IconButton.tsx', 'ui/TextButton.tsx'])]);
  assert.deepEqual(duplicates.map((d) => d.id.replace(/:[0-9a-f]{6}$/, '')), ['dup:word:Button']);
});

test('groups that share a component are one group; two components with one name are told apart by file', () => {
  const shared = run([component('IconButton', { usedBy: 2 }), component('ToggleButton', { usedBy: 1 }), component('TextField')], [element('input', ['ui/ToggleButton.tsx', 'ui/TextField.tsx'])]).duplicates;
  assert.deepEqual(shared.map((d) => [d.keep.name, d.components.map((c) => c.name)]), [['IconButton', ['IconButton', 'ToggleButton', 'TextField']]]);
  const twins = run([component('Button', { file: 'a/Button.tsx', files: ['a/Button.tsx'], usedBy: 3 }), component('Button', { file: 'b/Button.tsx', files: ['b/Button.tsx'] })]).duplicates;
  assert.deepEqual([twins[0].keep, twins[0].components.length], [{ name: 'Button', file: 'a/Button.tsx' }, 2]);
});

test('the id of a group changes when its members change', () => {
  const two = run([component('IconButton'), component('TextButton')]).duplicates[0].id;
  const three = run([component('IconButton'), component('TextButton'), component('SubmitButton')]).duplicates[0].id;
  assert.notEqual(two, three);
});

test('the contract of a component: named values, required states, what to drop', () => {
  const { contracts } = run([component('Card', { inputs: [{ name: 'tone', type: "'a' | 'b'", values: ['a', 'b'] }, { name: 'label', type: 'string', values: null }, { name: 'x', type: null, values: null }], passthrough: ['className'] }), component('List', { layer: 'patterns' }), component('Home', { layer: 'pages' })]);
  assert.deepEqual(contracts, [
    { id: 'contract:ui/Card.tsx#Card', component: 'Card', file: 'ui/Card.tsx', layer: 'base', variants: { tone: ['a', 'b'] }, states: ['default'], drop: ['className'], untyped: ['x'] },
    { id: 'contract:ui/List.tsx#List', component: 'List', file: 'ui/List.tsx', layer: 'patterns', variants: {}, states: ['default', 'empty'], drop: [], untyped: [] },
  ]);
});
