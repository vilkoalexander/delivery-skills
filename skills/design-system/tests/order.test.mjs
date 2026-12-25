import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyOf, order } from '../scripts/lib/order.mjs';

const list = (...names) => names.map((name) => ({ name, file: `src/${name}.tsx` }));
const key = (name) => `src/${name}.tsx#${name}`;
const uses = (map) => new Map(Object.entries(map).map(([name, used]) => [key(name), used.map(key)]));
const names = (groups) => groups.map((group) => group.map((component) => component.name));

test('a chain is built from the component that uses nothing', () => {
  const groups = order(list('Page', 'Card', 'Button'), uses({ Page: ['Card'], Card: ['Button'] }));
  assert.deepEqual(names(groups), [['Button'], ['Card'], ['Page']]);
  assert.deepEqual(groups.map((group) => group[0].after), [[], [key('Button')], [key('Card')]]);
  assert.equal(keyOf(groups[0][0]), key('Button'));
});

test('a diamond: the top comes after both sides, and the given order decides between two that are ready', () => {
  const groups = order(list('Top', 'Right', 'Left', 'Bottom'), uses({ Top: ['Left', 'Right'], Left: ['Bottom'], Right: ['Bottom'] }));
  assert.deepEqual(names(groups), [['Bottom'], ['Right'], ['Left'], ['Top']]);
  assert.deepEqual(groups[3][0].after, [key('Right'), key('Left')]);
});

test('a cycle is one group, and a component that uses a member comes after the group', () => {
  const groups = order(list('User', 'A', 'B', 'C', 'Free'), uses({ User: ['A'], A: ['B'], B: ['C'], C: ['A', 'Free'] }));
  assert.deepEqual(names(groups), [['Free'], ['A', 'B', 'C'], ['User']]);
  assert.deepEqual(groups[1].map((component) => component.after), [[], [], [key('Free')]]);
});

test('a use of itself or of an unknown component is ignored; no use keeps the given order', () => {
  assert.deepEqual(names(order(list('B', 'A'), uses({ B: ['B', 'Nope'] }))), [['B'], ['A']]);
  assert.deepEqual(order([], new Map()), []);
});

test('150 components in a chain take under a second', () => {
  const all = list(...Array.from({ length: 150 }, (_, i) => `C${i}`));
  const started = Date.now();
  const groups = order(all, uses(Object.fromEntries(all.slice(0, -1).map((component, i) => [component.name, [all[i + 1].name]]))));
  assert.equal(groups.length, 150);
  assert.equal(groups[0][0].name, 'C149');
  assert.ok(Date.now() - started < 1000);
});
