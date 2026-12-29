import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { layerOf } from '../scripts/lib/layer.mjs';
import { project, run, SKILL } from './helpers.mjs';

const withLayer = (layer) => project({ '.delivery-skills/design-system.json': layer });
const reason = 'The chart library takes literal colours in its config';

test('no file: the defaults, and check is silent', () => {
  const dir = project();
  assert.deepEqual([run(dir, 'layer.mjs', ['check']).code, run(dir, 'layer.mjs', ['check']).all], [0, '']);
  const layer = JSON.parse(run(dir, 'layer.mjs', ['json']).out);
  assert.deepEqual(layer.roots, ['src']);
  assert.deepEqual(layer.layers, { tokens: [], base: [], patterns: [], domain: [], pages: [] });
  assert.deepEqual(layer.states.base, ['default', 'disabled']);
  assert.equal(layer.components.length, 5);
});

test('an unknown key names the known keys', () => {
  const done = run(withLayer({ layer: {} }), 'layer.mjs', ['check']);
  assert.equal(done.code, 2);
  assert.match(done.err, /unknown key "layer" \(known: roots, layers/);
});

test('a layer pattern that is not a valid pattern', () => {
  const done = run(withLayer({ layers: { base: ['('] } }), 'layer.mjs', ['check']);
  assert.equal(done.code, 2);
  assert.match(done.err, /layers\.base\[0\]: not a valid JavaScript pattern/);
});

test('an unknown layer name', () => {
  const done = run(withLayer({ layers: { atoms: [] } }), 'layer.mjs', ['check']);
  assert.equal(done.code, 2);
  assert.match(done.err, /unknown layer "atoms"/);
});

test('a layer that the file leaves out keeps its default', () => {
  const layer = JSON.parse(run(withLayer({ layers: { base: ['^ui/'] } }), 'layer.mjs', ['json']).out);
  assert.deepEqual(layer.layers.pages, []);
  assert.deepEqual(layer.layers.base, ['^ui/']);
});

test('layerOf: the first layer in the order wins and the other is in also', () => {
  const layer = { layers: { tokens: [], base: ['^libs/ui/'], patterns: ['^libs/ui/table/'], domain: [], pages: [] } };
  assert.deepEqual(layerOf(layer, 'libs/ui/table/table.ts'), { layer: 'base', also: ['patterns'] });
  assert.deepEqual(layerOf(layer, 'apps/web/x.ts'), { layer: null, also: [] });
});

test('an exception with a short reason is refused, and plain text is refused', () => {
  const short = run(withLayer({ exceptions: [{ match: 'x', reason: 'short' }] }), 'layer.mjs', ['check']);
  assert.equal(short.code, 2);
  assert.match(short.err, /24 characters/);
  assert.equal(run(withLayer({ exceptions: ['x'] }), 'layer.mjs', ['check']).code, 2);
  assert.equal(run(withLayer({ exceptions: [{ match: 'x', reason }] }), 'layer.mjs', ['check']).code, 0);
});

test('a bad matcher, a bad workshop and broken JSON are refused', () => {
  assert.match(run(withLayer({ components: [{ use: 'ui-x', replaces: ['a b'] }] }), 'layer.mjs', ['check']).err, /"a b" is not tag/);
  assert.match(run(withLayer({ workshop: { run: 'x' } }), 'layer.mjs', ['check']).err, /workshop must be null or/);
  for (const workshop of [{}, { url: 'localhost:6006' }, { build: 'x', url: 6006 }]) assert.match(run(withLayer({ workshop }), 'layer.mjs', ['check']).err, /workshop must be null or/);
  for (const workshop of [{ build: 'x' }, { url: 'http://localhost:6006' }, { build: 'x', url: 'https://ui.example/' }]) assert.equal(run(withLayer({ workshop }), 'layer.mjs', ['check']).code, 0);
  const broken = run(project({ '.delivery-skills/design-system.json': '{ nope' }), 'layer.mjs', ['check']);
  assert.equal(broken.code, 2);
  assert.match(broken.err, /does not parse/);
});

test('the example file passes check; the template is refused until each placeholder is filled', () => {
  const example = join(SKILL, 'examples/layer.json');
  assert.equal(run(project(), 'layer.mjs', ['check'], { DESIGN_SYSTEM_LAYER: example }).all, '');
  const template = readFileSync(join(SKILL, '../../templates/design-system.json'), 'utf8');
  const raw = run(project({ '.delivery-skills/design-system.json': template }), 'layer.mjs', ['check']);
  assert.equal(raw.code, 2);
  assert.match(raw.err, /layers\.tokens\[0\]: placeholder not filled in/);
  const filled = template.replace(/<[^>"]*>/g, 'filled');
  assert.equal(run(project({ '.delivery-skills/design-system.json': filled }), 'layer.mjs', ['check']).all, '');
});

test('a pattern with a named group or a lookbehind is not a placeholder', () => {
  const dir = project({ '.delivery-skills/design-system.json': { layers: { base: ['(?<n>src/ui)/', '(?<=libs/)ui/'] } } });
  assert.deepEqual([run(dir, 'layer.mjs', ['check']).code, run(dir, 'layer.mjs', ['check']).err], [0, '']);
});

test('a product pattern that matches a library is refused', () => {
  const dir = project({ '.delivery-skills/design-system.json': { product: ['^@app/', 'core'] } });
  const done = run(dir, 'layer.mjs', ['check']);
  assert.equal(done.code, 2, done.all);
  assert.match(done.err, /product\[1\]: core matches @angular\/core, which is a library and not product code/);
});
