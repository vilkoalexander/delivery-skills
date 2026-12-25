import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { page } from '../scripts/page.mjs';
import { project, run, write } from './helpers.mjs';

const PROPOSAL = {
  at: '2026-01-01T00:00:00.000Z', stack: 'react', library: null,
  counts: { tokens: 2, newTokens: 1, meaning: 1, merges: 1, usesMoved: 2, components: 1, created: 1, merged: 0, split: 1, contracts: 1 },
  scales: [
    { family: 'colour', tokens: [{ name: '--ink', value: '#333333', source: 'existing', uses: 4, from: ['--ink'] }, { name: 'x" onload="y', value: 'red;background:url(//evil)', source: 'new', uses: 2, from: ['a.css:1'] }], meaning: [{ name: 'text-1', token: '--ink' }], single: [{ value: '#abcdef' }], nearNotShown: 3 },
    { family: 'spacing', tokens: [{ name: 'spacing-1', value: '8px', source: 'new', uses: 2, from: ['a.css:2'] }], meaning: [], single: [], nearNotShown: 0 },
  ],
  merges: [{ id: 'near:colour:#333333', family: 'colour', into: '#333333', values: [{ value: '#343434', uses: 2, from: ['a.css:3'] }], uses: 2 }],
  components: [{ name: '<script>x', file: 'src/a.tsx', layer: 'base', layerBy: 'path', from: 'src/a.tsx' }],
  created: [{ matcher: 'select', uses: 6, files: ['a.html'] }],
  merged: [],
  split: [{ component: 'Picker', file: 'src/p.tsx', imports: ['@app/api'] }],
  contracts: [{ component: 'Card', variants: { tone: ['a', 'b'] }, states: ['default'], drop: ['className'], untyped: [], from: 'src/c.tsx' }],
};

test('a text from the project cannot add an element, an attribute or a style', () => {
  const html = page(PROPOSAL);
  assert.equal(html.includes('<script'), false);
  assert.ok(html.includes('&lt;script&gt;x'));
  assert.equal(html.includes('onload="y'), false);
  assert.equal(/style="[^"]*url\(/.test(html), false);
  assert.ok(html.includes('style="background:transparent"'));
});

test('each section is there, a colour is a swatch, a length is a bar, and no request leaves the file', () => {
  const html = page(PROPOSAL);
  for (const heading of ['Scales', 'Merges', 'Components by layer', 'Created, merged and split', 'Contracts']) assert.ok(html.includes(`<h2>${heading}</h2>`), heading);
  assert.ok(html.includes('style="background:#333333"'));
  assert.ok(html.includes('class="bar" style="width:8px"'));
  assert.ok(html.includes('3 more groups of near values'));
  assert.equal(/https?:\/\//.test(html), false);
  assert.equal(/<script|<link|<img|@import/.test(html), false);
});

test('colours are shown greys first, then by hue, light to dark', () => {
  const colours = ['#0000ff', '#333333', '#ff0000', '#eeeeee', '#000080'].map((value) => ({ name: `n${value}`, value, source: 'new', uses: 2, from: [] }));
  const html = page({ ...PROPOSAL, scales: [{ family: 'colour', tokens: colours, meaning: [], single: [], nearNotShown: 0 }] });
  assert.deepEqual([...html.matchAll(/class="name">n(#\w+)/g)].map((m) => m[1]), ['#eeeeee', '#333333', '#ff0000', '#0000ff', '#000080']);
});

test('the script writes proposal.html, and could not run with no proposal', () => {
  const dir = project({ 'out/proposal.json': PROPOSAL });
  const done = run(dir, 'page.mjs', ['--out', 'out']);
  assert.deepEqual([done.code, done.out], [0, 'PAGE: out/proposal.html\n']);
  assert.ok(readFileSync(join(dir, 'out/proposal.html'), 'utf8').startsWith('<!DOCTYPE html>'));
  write(dir, { 'none/x': '' });
  assert.deepEqual([run(dir, 'page.mjs', ['--out', 'none']).code, run(dir, 'page.mjs', []).code], [1, 2]);
});
