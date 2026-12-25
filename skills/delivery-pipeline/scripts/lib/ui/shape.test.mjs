import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isObject, isText, isTextList, placeholders } from './shape.mjs';

test('a placeholder is found in a text, in a list and in a key', () => {
  assert.deepEqual(placeholders({ a: '<path>', b: ['x', 'src/<app>/ui'], '<name>': 1, c: { d: 'fine' } }), ['a', 'b[1]', '<name>']);
});

test('a named group, a lookbehind and a negative lookbehind of a pattern are not placeholders', () => {
  assert.deepEqual(placeholders({ layers: { base: ['(?<n>src/ui)/', '(?<=libs/)ui', '(?<!old-)ui/'] } }), []);
  assert.deepEqual(placeholders({ layers: { base: ['(?<n>src/ui)/<dir>'] } }), ['layers.base[0]']);
});

test('a key that is skipped is not read, and its own name still is', () => {
  assert.deepEqual(placeholders({ patterns: ['<b>'], other: '<c>' }, { skip: (path) => path === 'patterns' }), ['other']);
});

test('text is not empty, a list holds only text, an object is not a list or null', () => {
  assert.deepEqual([isText(' '), isText('a'), isTextList(['a', '']), isTextList([]), isObject([]), isObject(null), isObject({})], [false, true, false, true, false, false, true]);
});

test('a placeholder after a question mark that opens no group is still a placeholder', () => {
  assert.deepEqual(placeholders({ url: 'http://h/p?<query>' }), ['url']);
});
