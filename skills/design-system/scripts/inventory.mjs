#!/usr/bin/env node
// usage: inventory.mjs [--out <dir>]      run in the project
// Lists the components of the project with their layer, what each one imports and uses,
// its stories, the raw elements that a base component replaces, and each import that goes
// against the direction of the layers. With --out it writes <dir>/inventory.json.
// The layer of a component is the one its path matches in the layer file. With no match
// the signals decide: a product import is domain, a route is a page, a component that uses
// another one is a pattern, the rest is base. A component that nothing uses stays unsorted.
// Reads Angular and React. Another framework: no components, the elements are still counted.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { elements, matches, parseMatcher, walkFiles } from '../../delivery-pipeline/scripts/lib/ui/templates.mjs';
import { detect } from './detect.mjs';
import { gitRoot, isProduct, layerOf, layerOrExit, LAYERS } from './layer.mjs';
import * as angular from './lib/angular.mjs';
import { importsOf, resolverFor } from './lib/imports.mjs';
import * as react from './lib/react.mjs';
import { STYLE_FILE } from './lib/styles.mjs';
import { isGenerated, projectFiles } from './values.mjs';

export const READERS = { angular, react };
export const STORY_FILE = /\.stories\.(ts|tsx|js|jsx|mjs)$/;
const SCRIPT_FILE = /\.(ts|tsx|js|jsx|mjs)$/;
const stem = (file) => basename(file).split('.')[0].toLowerCase();

export function storiesOf(file, body) {
  return { component: body.match(/\bcomponent\s*:\s*(\w+)/)?.[1] ?? null, names: [...body.matchAll(/export\s+const\s+([A-Z]\w*)/g)].map((m) => m[1]) };
}

// The story files below the roots of the layer, relative to the root.
export function storyFiles(root, layer) {
  const dirs = layer.roots.map((dir) => join(root, dir)).filter(existsSync);
  return (dirs.length ? dirs : [root]).flatMap((dir) => walkFiles(dir, (name) => STORY_FILE.test(name))).map((full) => full.slice(root.length + 1));
}

// Each story file with the component it names, its story names and its text.
export const storyIndex = (files, read) => files.filter((file) => STORY_FILE.test(file)).sort().map((file) => ({ file, text: read(file) ?? '' })).map((story) => ({ ...story, ...storiesOf(story.file, story.text) }));

// The stories of a component: the file that names it, else the story file beside it with the same first name.
export const storyFor = (component, index) => index.find((story) => story.component === component.name)
  ?? index.find((story) => story.component === null && dirname(story.file) === dirname(component.file) && stem(story.file) === stem(component.file)) ?? null;

// How an element names a component: by tag or by attribute.
function keysOf(component) {
  if (component.selector === null) return [{ tag: component.name }];
  return component.selector.split(',').map((part) => parseMatcher(part.trim())).filter(Boolean);
}

export function buildInventory(root, layer, stack = detect(root)) {
  const texts = new Map();
  const notRead = [];
  for (const file of projectFiles(root, layer)) {
    if (STYLE_FILE.test(file)) continue;
    const body = readFileSync(join(root, file), 'utf8');
    if (isGenerated(body)) notRead.push(file);
    else texts.set(file, body);
  }
  const read = (file) => texts.get(file) ?? (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null);
  const reader = READERS[stack.framework];
  const resolver = resolverFor(root);

  const components = [];
  if (reader) {
    for (const [file, body] of texts) {
      try {
        components.push(...reader.readComponents(file, body, read));
      } catch (error) {
        if (!(error instanceof angular.Unreadable)) throw error;
        notRead.push(file);
      }
    }
  }

  const found = new Map([...texts].map(([file, body]) => [file, elements(file, body)]));
  const imports = new Map([...texts].filter(([file]) => SCRIPT_FILE.test(file)).map(([file, body]) => [file, importsOf(file, body, resolver)]));
  const product = (imported) => isProduct(layer, imported.specifier) || isProduct(layer, imported.path);

  const routed = new Set();
  for (const [file, body] of texts) {
    if (!/\bpath\s*:/.test(body)) continue;
    for (const m of body.matchAll(/\b(?:component|element)\s*:\s*<?\s*(\w+)/g)) routed.add(m[1]);
    for (const m of body.matchAll(/loadComponent\s*:\s*\(\s*\)\s*=>\s*import\(\s*['"]([^'"]+)['"]/g)) routed.add(resolver(file, m[1]));
  }

  const twoLayers = [];
  for (const component of components) {
    const keys = keysOf(component);
    const names = (element) => keys.some((key) => matches(key, element));
    component.usedBy = [...found].filter(([file, list]) => !component.files.includes(file) && list.some(names)).length;
    component.uses = components.filter((other) => other !== component && (found.get(component.templateFile) ?? []).some((element) => keysOf(other).some((key) => matches(key, element)))).map((other) => other.name);
    component.productImports = (imports.get(component.file) ?? []).filter(product).map((imported) => imported.specifier);
    const byPath = layerOf(layer, component.file);
    if (byPath.also.length) twoLayers.push(component.file);
    const isRoute = routed.has(component.name) || routed.has(component.file);
    if (byPath.layer) Object.assign(component, { layer: byPath.layer, layerBy: 'path' });
    else if (!component.usedBy && !isRoute) Object.assign(component, { layer: null, layerBy: 'unsorted' });
    else Object.assign(component, { layer: component.productImports.length ? 'domain' : isRoute ? 'pages' : component.uses.length ? 'patterns' : 'base', layerBy: 'signals' });
  }

  const sorted = new Map(components.filter((component) => component.layer).map((component) => [component.file, component.layer]));
  const layerOfFile = (file) => layerOf(layer, file).layer ?? sorted.get(file) ?? null;
  const against = [];
  const productRows = [];
  for (const [file, list] of imports) {
    const from = layerOfFile(file);
    for (const imported of list) {
      const to = imported.path && layerOfFile(imported.path);
      if (from && to && LAYERS.indexOf(to) > LAYERS.indexOf(from)) against.push({ file, line: imported.line, from, to, specifier: imported.specifier });
      if (['tokens', 'base', 'patterns'].includes(from) && product(imported)) productRows.push({ file, line: imported.line, layer: from, specifier: imported.specifier });
    }
  }

  const entries = layer.components.map((entry) => ({ matcher: entry.replaces.join(', '), use: entry.use, uses: 0, raw: [] }));
  const matchers = layer.components.flatMap((entry, i) => entry.replaces.map((raw) => ({ entry: entries[i], ...parseMatcher(raw) }))).sort((a, b) => Number(Boolean(b.attr)) - Number(Boolean(a.attr)));
  const uses = entries.filter((entry) => entry.use);
  const home = new Set(components.filter((component) => uses.some((entry) => [component.selector, component.name].includes(entry.use))).flatMap((component) => component.files));
  const rawIn = new Map();
  for (const [file, list] of found) {
    for (const element of list) {
      const used = uses.find((entry) => element.tag === entry.use || element.attrs.has(entry.use));
      if (used) { used.uses++; continue; }
      if (home.has(file)) continue;
      const hit = matchers.find((matcher) => matches(matcher, element));
      if (!hit) continue;
      hit.entry.raw.push({ file, line: element.line, tag: element.tag, layer: layerOfFile(file) });
      rawIn.set(file, (rawIn.get(file) ?? 0) + 1);
    }
  }

  const index = storyIndex(storyFiles(root, layer), read);
  const stories = new Map(components.map((component) => [component, storyFor(component, index)]));

  return {
    stack: stack.framework,
    readable: Boolean(reader),
    components: components.map((component) => ({
      name: component.name,
      selector: component.selector,
      file: component.file,
      files: component.files,
      inputs: component.inputs,
      passthrough: component.passthrough,
      literalText: component.literalText,
      layer: component.layer,
      layerBy: component.layerBy,
      imports: { components: component.uses, product: component.productImports, against: against.filter((row) => row.file === component.file).map((row) => row.specifier) },
      usedBy: component.usedBy,
      stories: stories.get(component) ? { file: stories.get(component).file, names: stories.get(component).names } : null,
      rawElements: ['patterns', 'domain', 'pages'].includes(component.layer) ? rawIn.get(component.templateFile) ?? 0 : 0,
      rawInTemplate: rawIn.get(component.templateFile) ?? 0,
    })),
    elements: entries,
    against,
    product: productRows,
    twoLayers,
    notRead: [...new Set(notRead)].sort(),
  };
}

export function inventoryLines(inventory) {
  const count = (layer) => inventory.components.filter((component) => component.layer === layer).length;
  const shown = inventory.components.filter((component) => ['base', 'patterns'].includes(component.layer));
  return [
    ...(inventory.readable ? [] : ['stack: unknown — components not read']),
    `INVENTORY: ${inventory.components.length} components — ${LAYERS.map((layer) => `${layer} ${count(layer)}`).join(', ')}, unsorted ${count(null)}`,
    `STORIES: ${shown.filter((component) => component.stories).length} of ${shown.length} base and pattern components`,
    ...inventory.twoLayers.map((file) => `LAYER: two layers ${file}`),
    ...inventory.notRead.map((file) => `NOT READ: ${file}`),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const out = args[0] === '--out' ? args[1] : undefined;
  if (args.length && (!out || args.length !== 2)) {
    console.error('usage: inventory.mjs [--out <dir>]');
    process.exit(2);
  }
  const root = gitRoot();
  const inventory = buildInventory(root, layerOrExit(root));
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'inventory.json'), `${JSON.stringify(inventory, null, 2)}\n`);
    record('ds-inventory', join(out, 'inventory.json'));
  }
  for (const line of inventoryLines(inventory)) console.log(line);
}
