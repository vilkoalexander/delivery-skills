import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mainRole, roles, scale } from '../scripts/lib/scales.mjs';

const value = (v, uses, more = {}) => ({ value: v, count: uses, defined: 0, props: {}, where: [`a.css:${uses}`], ...more });
const token = (name, v, uses = 0, family = 'colour') => ({ name, value: v, literal: v, family, token: true, uses });

test('a token and the same literal are one token with the name that exists', () => {
  const { tokens } = scale('colour', [value('#0000ff', 4, { defined: 1, props: { color: 3 } })], [token('--blue', '#0000ff', 2)]);
  assert.deepEqual(tokens, [{ id: 'colour:#0000ff', value: '#0000ff', name: '--blue', aliases: [], source: 'existing', from: ['--blue'], where: ['a.css:4'], uses: 5, props: { color: 3 } }]);
});

test('two tokens with one value are one line', () => {
  const { tokens } = scale('colour', [], [token('--blue', '#0000ff', 1), token('--link', '#0000ff', 2)]);
  assert.deepEqual([tokens.length, tokens[0].name, tokens[0].aliases, tokens[0].uses], [1, '--blue', ['--link'], 3]);
});

test('a variable outside the token files and a variable of another family are not tokens', () => {
  assert.deepEqual(scale('colour', [], [{ ...token('$x', '#111111'), token: false }, token('--gap', '4px', 1, 'spacing')]).tokens, []);
});

test('near colours are one group that keeps the value with the most uses', () => {
  const { near, tokens } = scale('colour', [value('#333333', 5), value('#343434', 2), value('#ff0000', 3)]);
  assert.deepEqual(near.map((g) => [g.id.replace(/:[0-9a-f]{6}$/, ''), g.keep, g.values.map((v) => [v.value, v.uses])]), [['near:colour:#333333', '#333333', [['#333333', 5], ['#343434', 2]]]]);
  const third = scale('colour', [value('#333333', 5), value('#343434', 2), value('#323232', 2)]).near[0];
  assert.notEqual(third.id, near[0].id);
  assert.deepEqual(tokens.map((t) => t.name), ['grey-800', 'grey-800-2', 'red-500']);
});

test('a colour with alpha is not near the same colour without it, and its name says so', () => {
  const { near, tokens } = scale('colour', [value('#000000', 3), value('#00000080', 3)]);
  assert.deepEqual([near, tokens.map((t) => t.name)], [[], ['grey-950', 'grey-950-a50']]);
});

test('13px and 14px are near, 13px and 16px are not; above 16 px under 10 % is near; no chain', () => {
  const groups = (list) => scale('spacing', list.map(([v, n]) => value(v, n))).near.map((g) => g.values.map((v) => v.value));
  assert.deepEqual(groups([['13px', 3], ['14px', 6]]), [['14px', '13px']]);
  assert.deepEqual(groups([['13px', 3], ['16px', 6]]), []);
  assert.deepEqual(groups([['40px', 3], ['42px', 6], ['48px', 2]]), [['42px', '40px']]);
  assert.deepEqual(groups([['12px', 9], ['13px', 2], ['14px', 2], ['15px', 2], ['16px', 8]]), [['12px', '13px'], ['16px', '15px']]);
  assert.deepEqual(groups([['1', 3], ['1px', 3]]), []);
  assert.deepEqual(groups([['-0.5px', 2], ['0.5px', 2]]), []);
  assert.deepEqual(groups([['1em', 2], ['16px', 2], ['1rem', 2]]), [['16px', '1rem']]);
  assert.deepEqual(scale('line-height', [value('1', 2), value('1.2', 2), value('1.5', 3), value('1.55', 2), value('2', 2)]).near.map((g) => g.values.map((v) => v.value)), [['1.5', '1.55']]);
});

test('lengths with no token are named by their place in the scale; a weight by its number', () => {
  assert.deepEqual(scale('spacing', [value('16px', 2), value('4px', 2), value('8px', 5), value('1rem', 2)]).tokens.map((t) => [t.name, t.value]), [['spacing-4', '4px'], ['spacing-8', '8px'], ['spacing-16', '16px'], ['spacing-16-2', '1rem']]);
  assert.deepEqual(scale('font-weight', [value('600', 2)]).tokens.map((t) => t.name), ['font-weight-600']);
  assert.deepEqual(scale('z-index', [value('10', 2), value('5', 2)]).tokens.map((t) => t.name), ['z-index-1', 'z-index-2']);
});

test('a value with no fixed size is last and takes no name of another', () => {
  assert.deepEqual(scale('spacing', [value('100vh', 2), value('8px', 2), value('0.5px', 2), value('4px', 2)]).tokens.map((t) => [t.name, t.value]), [['spacing-0_5', '0.5px'], ['spacing-4', '4px'], ['spacing-8', '8px'], ['spacing-100vh', '100vh']]);
});

test('a name that a theme sets again is one token with its uses counted one time', () => {
  const { tokens } = scale('colour', [], [{ ...token('--bg', '#ffffff', 3), props: { background: 3 } }, { ...token('--bg', '#000000', 3), props: { background: 3 } }]);
  assert.deepEqual(tokens.map((t) => [t.name, t.value, t.themes, t.uses, t.props]), [['--bg', '#ffffff', ['#000000'], 3, { background: 3 }]]);
});

test('a value used through a variable that is not a token is a value with those uses', () => {
  const { tokens } = scale('colour', [value('#abcdef', 1, { defined: 1 })], [{ ...token('$local', '#abcdef', 3), token: false, props: { color: 3 } }]);
  assert.deepEqual(tokens.map((t) => [t.value, t.source, t.uses, t.props]), [['#abcdef', 'new', 3, { color: 3 }]]);
});

test('a single value has a name, after the names of the tokens', () => {
  const { tokens, single } = scale('colour', [value('#333333', 1), value('#343434', 2)]);
  assert.deepEqual([tokens.map((t) => t.name), single.map((t) => t.name)], [['grey-800'], ['grey-800-2']]);
});

test('a group keeps the token that exists, and never holds two of them', () => {
  const literal = scale('font-size', [value('3rem', 9), value('48px', 0, { defined: 1 })], [token('--font-size-48', '48px', 1, 'font-size')]).near;
  assert.deepEqual(literal.map((g) => [g.keep, g.values.map((v) => v.value)]), [['48px', ['48px', '3rem']]]);
  const steps = scale('line-height', [value('13px', 2)], [token('lh.xs', '12px', 4, 'line-height'), token('lh.s', '14px', 5, 'line-height')]).near;
  assert.deepEqual(steps.map((g) => [g.keep, g.values.map((v) => v.value)]), [['14px', ['14px', '13px']]]);
  assert.deepEqual(scale('line-height', [], [token('lh.xs', '12px', 4, 'line-height'), token('lh.s', '13px', 5, 'line-height')]).near, []);
});

test('a typeface and an opacity have a name that says what they are', () => {
  assert.deepEqual(scale('font-family', [value('inter, sans-serif', 3)]).tokens.map((t) => t.name), ['font-inter']);
  assert.deepEqual(scale('opacity', [value('0.4', 3)]).tokens.map((t) => t.name), ['opacity-40']);
  assert.deepEqual(scale('border-width', [value('1px', 9)]).tokens.map((t) => t.name), ['border-width-1']);
});

test('a negative length and a ratio have a name', () => {
  assert.deepEqual(scale('spacing', [value('-10px', 2)]).tokens.map((t) => t.name), ['spacing-n10']);
  assert.deepEqual(scale('line-height', [value('1.5', 2)]).tokens.map((t) => t.name), ['line-height-1_5']);
});

test('a value with one use is single, not a token; a value that is only defined is neither', () => {
  const { tokens, single } = scale('spacing', [value('7px', 1), value('8px', 2), value('9px', 1, { defined: 1 })]);
  assert.deepEqual([tokens.map((t) => t.value), single.map((t) => t.value)], [['8px'], ['7px']]);
});

test('40 near pairs give 12 groups and the count of the rest', () => {
  const list = Array.from({ length: 40 }, (_, i) => [value(`${Math.round(20 * 1.3 ** i)}px`, 3), value(`${Math.round(20 * 1.3 ** i) + 1}px`, 2)]).flat();
  const { near, nearNotShown } = scale('spacing', list);
  assert.deepEqual([near.length, nearNotShown], [12, 28]);
});

test('a family with no value', () => {
  assert.deepEqual(scale('shadow'), { family: 'shadow', tokens: [], single: [], near: [], nearNotShown: 0 });
});

test('the roles of a colour come from its properties', () => {
  assert.deepEqual(roles('colour', { props: { color: 2, 'class:bg': 1, 'border-color': 1 } }), ['text', 'surface', 'border']);
  assert.deepEqual(roles('colour', { props: { 'box-shadow': 1 } }), []);
  assert.deepEqual(roles('spacing', { props: { color: 1 } }), []);
  assert.equal(mainRole('colour', { props: { color: 7, background: 3 } }), 'text');
  assert.equal(mainRole('colour', { props: { color: 1, background: 1 } }), null);
  assert.equal(mainRole('colour', { props: {} }), null);
});

test('two widths of a border 1 px apart are not near', () => {
  assert.deepEqual(scale('border-width', [value('1px', 9), value('2px', 4)]).near, []);
});

test('transparent and the other keywords get no role and no role question', () => {
  const token = { value: 'transparent', props: { background: 9, color: 1 } };
  assert.deepEqual([mainRole('colour', token), roles('colour', token)], [null, []]);
  assert.equal(mainRole('colour', { value: '#ffffff', props: { background: 9, color: 1 } }), 'surface');
});
