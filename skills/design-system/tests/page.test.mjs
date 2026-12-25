import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { page } from '../scripts/lib/page.mjs';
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

test('the page says first that it is a proposal and what to decide, and the full list comes last', () => {
  const html = page(PROPOSAL);
  const at = (text) => { const i = html.indexOf(text); assert.notEqual(i, -1, text); return i; };
  const order = ['This is a proposal, not a report', 'What you decide', '1. Changes you will see on screen', '2. Changes to components', '3. The system after approval', '4. Full list', 'class="tokens"'].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(html.includes('<b>1 value merge</b>') && html.includes('<b>1 component to split</b>') && html.includes('<b>0 components to merge</b>'));
  assert.equal(/text-1|surface-1/.test(html), false);
});

test('a merge shows today and after with the reason of its decision, and a kept-apart group is listed', () => {
  const html = page(PROPOSAL, [{ id: 'near:colour:#333333', choice: 'merge', reason: 'same <ink>' }, { id: 'near:spacing:8px:ab', choice: 'keep-both', reason: 'grid step' }]);
  assert.ok(/Today<\/span>.*#343434.*2 places.*becomes.*After<\/span>.*#333333/s.test(html));
  assert.ok(html.includes('<b>Why:</b> same &lt;ink&gt;'));
  assert.ok(html.includes('Near values kept apart: 1') && html.includes('grid step'));
  assert.ok(page({ ...PROPOSAL, merges: [] }).includes('None. No pixel changes.'));
  const unit = page({ ...PROPOSAL, merges: [{ id: 'm', family: 'spacing', into: '16px', values: [{ value: '1rem', uses: 1, from: [] }], uses: 1 }] });
  assert.ok(unit.includes('Nothing changes on screen; 1 place gets the name.'));
});

test('a colour is a swatch, a length is a bar, and no request leaves the file', () => {
  const html = page(PROPOSAL);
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

test('an offered scale is in what you decide, with the places and what was chosen', () => {
  const offer = { id: 'scale:spacing:a', family: 'spacing', rule: 'a 4 px grid', values: 3, places: 41 };
  const base = { stack: 'react', library: null, counts: {}, scales: [], textStyles: [], merges: [], components: [], created: [], merged: [], split: [], contracts: [] };
  assert.match(page({ ...base, offers: [{ ...offer, chosen: 'copy' }] }), /3 values in 41 places are off a 4 px grid\. This proposal keeps them as they are today\. Say "designed"/);
  assert.match(page({ ...base, offers: [{ ...offer, chosen: 'designed' }] }), /This proposal moves them to the nearest step/);
});
