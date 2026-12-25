import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { storiesOf } from '../scripts/lib/inventory.mjs';
import { fixture, project, readJson, run, write } from './helpers.mjs';

const inventory = (dir) => {
  const done = run(dir, 'inventory.mjs', ['--out', 'out']);
  assert.equal(done.code, 0, done.err);
  return { ...done, json: readJson(dir, 'out/inventory.json') };
};
const named = (json, name) => json.components.find((c) => c.name === name);
const noLayers = (name) => { const dir = fixture(name); rmSync(join(dir, '.delivery-skills/design-system.json')); write(dir, { '.delivery-skills/design-system.json': { roots: ['apps', 'libs', 'src'], product: ['^@app/'] } }); return dir; };

test('layers by path, and the counts line', () => {
  const { out, json } = inventory(fixture('angular'));
  assert.match(out, /^INVENTORY: 4 components — tokens 0, base 3, patterns 0, domain 0, pages 1, unsorted 0$/m);
  assert.deepEqual(json.components.map((c) => c.layerBy), ['path', 'path', 'path', 'path']);
  assert.equal(json.stack, 'angular');
});

test('what a component uses, and how many files use it', () => {
  const { json } = inventory(fixture('angular'));
  assert.deepEqual(named(json, 'TableComponent').imports.components, ['ButtonComponent']);
  assert.equal(named(json, 'ButtonComponent').usedBy, 2);
  assert.equal(named(json, 'PeoplePage').usedBy, 0);
  assert.equal(named(json, 'PeoplePage').rawElements, 2);
  assert.equal(named(json, 'TableComponent').rawElements, 0);
});

test('a product import in base is listed', () => {
  const { json } = inventory(fixture('angular'));
  assert.deepEqual(json.product, [{ file: 'libs/ui/badge/badge.component.ts', line: 2, layer: 'base', specifier: '@app/api' }]);
  assert.deepEqual(named(json, 'BadgeComponent').imports.product, ['@app/api']);
});

test('raw elements: by matcher, with the layer of the file; the home of the base component is not raw', () => {
  const { json } = inventory(fixture('angular'));
  assert.deepEqual([json.elements[0].use, json.elements[0].uses, json.elements[0].raw.map((r) => [r.file, r.line, r.layer])], ['ui-button', 2, [['apps/web/src/app/people/people.page.html', 5, 'pages'], ['apps/web/src/app/people/people.page.html', 6, 'pages']]]);
  assert.deepEqual(json.elements[1].raw.map((r) => [r.tag, r.layer]), [['input', 'base']]);
});

test('an import from base to pages is against the direction', () => {
  const { json } = inventory(fixture('angular', { 'libs/ui/x.ts': "import { PeoplePage } from '../../apps/web/src/app/people/people.page';\n" }));
  assert.deepEqual(json.against, [{ file: 'libs/ui/x.ts', line: 1, from: 'base', to: 'pages', specifier: '../../apps/web/src/app/people/people.page' }]);
});

test('with no layer patterns the signals decide', () => {
  const { json } = inventory(noLayers('angular'));
  assert.deepEqual(json.components.map((c) => [c.name, c.layer, c.layerBy]).sort(), [
    ['BadgeComponent', 'domain', 'signals'], ['ButtonComponent', 'base', 'signals'], ['PeoplePage', 'pages', 'signals'], ['TableComponent', 'patterns', 'signals'],
  ]);
  // The default matchers: the input and the table.
  assert.equal(named(json, 'TableComponent').rawElements, 2);
});

test('a component that nothing uses is unsorted', () => {
  const dir = noLayers('angular');
  write(dir, { 'libs/ui/old/old.component.ts': "@Component({ selector: 'ui-old', template: `<i></i>` })\nexport class OldComponent {}\n" });
  const { out, json } = inventory(dir);
  assert.deepEqual([named(json, 'OldComponent').layer, named(json, 'OldComponent').layerBy], [null, 'unsorted']);
  assert.match(out, /unsorted 1$/m);
});

test('a file in two layers gives one LAYER line', () => {
  const dir = fixture('angular');
  const layer = readJson(dir, '.delivery-skills/design-system.json');
  write(dir, { '.delivery-skills/design-system.json': { ...layer, layers: { ...layer.layers, patterns: ['^libs/ui/table/'] } } });
  const { out, json } = inventory(dir);
  assert.deepEqual(out.match(/^LAYER: .*$/gm), ['LAYER: two layers libs/ui/table/table.component.ts']);
  assert.equal(named(json, 'TableComponent').layer, 'base');
});

test('stories are joined to their component', () => {
  const { out, json } = inventory(fixture('angular'));
  assert.deepEqual(named(json, 'ButtonComponent').stories, { file: 'libs/ui/button/button.stories.ts', names: ['Default', 'Disabled'] });
  assert.equal(named(json, 'TableComponent').stories, null);
  assert.match(out, /^STORIES: 1 of 3 base and pattern components$/m);
  assert.deepEqual(storiesOf('a.stories.ts', 'export default { title: "x" };\nexport const One = {};'), { component: null, names: ['One'] });
});

test('a story with no component key is joined by its file name', () => {
  const { json } = inventory(fixture('angular', { 'libs/ui/table/table.stories.ts': 'export default { title: "T" };\nexport const Default = {};' }));
  assert.deepEqual(named(json, 'TableComponent').stories.names, ['Default']);
});

test('the react fixture gives the same counts line and the same raw elements', () => {
  const { out, json } = inventory(fixture('react'));
  assert.match(out, /^INVENTORY: 4 components — tokens 0, base 3, patterns 0, domain 0, pages 1, unsorted 0$/m);
  assert.match(out, /^STORIES: 1 of 3 base and pattern components$/m);
  assert.deepEqual([json.elements[0].uses, json.elements[0].raw.length, json.elements[1].raw.length], [2, 2, 1]);
  assert.deepEqual(json.product.map((p) => p.file), ['src/ui/Badge.tsx']);
  assert.deepEqual(json.components.map((c) => [c.name, c.layer]).sort(), [['Badge', 'base'], ['Button', 'base'], ['People', 'pages'], ['Table', 'base']]);
});

test('react with no layer patterns: the signals decide', () => {
  const { json } = inventory(noLayers('react'));
  assert.deepEqual(json.components.map((c) => [c.name, c.layer]).sort(), [['Badge', 'domain'], ['Button', 'base'], ['People', 'pages'], ['Table', 'patterns']]);
});

test('a Vue project: stack unknown line, components [], elements filled, exit 0', () => {
  const { out, json } = inventory(project({ 'package.json': { dependencies: { vue: '3' } }, 'src/A.vue': '<template><button>Go</button></template>' }));
  assert.match(out, /^stack: unknown — components not read$/m);
  assert.deepEqual(json.components, []);
  assert.equal(json.elements[0].raw.length, 1);
});

test('a component file that the reader cannot follow is NOT READ', () => {
  const { out } = inventory(fixture('angular', { 'libs/ui/bad/bad.component.ts': '@Component({ selector: "x" ' }));
  assert.match(out, /^NOT READ: libs\/ui\/bad\/bad\.component\.ts$/m);
});

test('the inventory is in the artifact index', () => {
  const dir = fixture('angular');
  inventory(dir);
  assert.equal(readJson(dir, '.delivery-skills/.artifacts.json')['ds-inventory'].path, 'out/inventory.json');
});

test('a React Native project: the raw elements are the core components', () => {
  const dir = project({ 'package.json': { dependencies: { react: '19', 'react-native': '0.81' } }, 'src/Screen.tsx': 'export function Screen() { return <View><Pressable><Text>Go</Text></Pressable><TextInput /><button /></View>; }' });
  const { json } = inventory(dir);
  assert.deepEqual(json.elements.map((e) => [e.matcher, e.raw.length]), [['Pressable, TouchableOpacity, TouchableHighlight, TouchableWithoutFeedback', 1], ['TextInput', 1], ['Switch', 0], ['Modal', 0], ['FlatList, SectionList', 0]]);
});
