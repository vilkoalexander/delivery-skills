import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { gitRoot } from '../../../delivery-pipeline/scripts/lib/cli.mjs';
import { checkExceptions } from '../../../delivery-pipeline/scripts/lib/ui/exceptions.mjs';
import { isObject, isText, isTextList, placeholders } from '../../../delivery-pipeline/scripts/lib/ui/shape.mjs';
import { parseMatcher } from '../../../delivery-pipeline/scripts/lib/ui/templates.mjs';

// A layer imports only from the layers before it.
export const LAYERS = ['tokens', 'base', 'patterns', 'domain', 'pages'];
const KEYS = ['roots', 'layers', 'product', 'components', 'states', 'variantInputs', 'workshop', 'exceptions'];
const DEFAULT_COMPONENTS = [['button'], ['input', 'textarea'], ['select'], ['table'], ['dialog']].map((replaces) => ({ use: null, replaces }));
// React Native has no HTML elements: its raw elements are the core components.
const NATIVE_COMPONENTS = [['Pressable', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback'], ['TextInput'], ['Switch'], ['Modal'], ['FlatList', 'SectionList']].map((replaces) => ({ use: null, replaces }));

export function usesReactNative(root) {
  const dirs = [root, ...['apps', 'packages'].flatMap((name) => { try { return readdirSync(join(root, name)).map((entry) => join(root, name, entry)); } catch { return []; } })];
  return dirs.some((dir) => {
    try {
      const body = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      return ['dependencies', 'devDependencies', 'peerDependencies'].some((key) => body[key]?.['react-native']);
    } catch { return false; }
  });
}
// An import that no product pattern may match: a pattern that does is too wide, and each component would be product code.
const NOT_PRODUCT = ['@angular/core', '@angular/common', 'react', 'react-dom', 'react-native', 'vue', 'svelte', 'rxjs', 'lodash'];
const DEFAULT_STATES = { base: ['default', 'disabled'], patterns: ['default', 'empty', 'loading', 'error'], components: {} };

export class Invalid extends Error {}
export { gitRoot };

function resolve(raw, path) {
  const problems = [];
  const bad = (reason) => problems.push(`${path}: ${reason}`);
  const patterns = (given, where) => {
    if (!isTextList(given)) { bad(`${where} must be a list of patterns`); return []; }
    given.forEach((pattern, i) => { try { new RegExp(pattern); } catch { bad(`${where}[${i}]: not a valid JavaScript pattern: ${pattern}`); } });
    return given;
  };

  for (const where of placeholders(raw)) bad(`${where}: placeholder not filled in`);
  for (const key of Object.keys(raw)) if (!KEYS.includes(key)) bad(`unknown key "${key}" (known: ${KEYS.join(', ')})`);

  const roots = raw.roots ?? ['src'];
  if (!isTextList(roots) || !roots.length) bad('roots must be a list of directories');

  const layers = Object.fromEntries(LAYERS.map((name) => [name, []]));
  if (raw.layers !== undefined && !isObject(raw.layers)) bad('layers must be an object');
  else {
    for (const [name, given] of Object.entries(raw.layers ?? {})) {
      if (!LAYERS.includes(name)) bad(`unknown layer "${name}" (known: ${LAYERS.join(', ')})`);
      else layers[name] = patterns(given, `layers.${name}`);
    }
  }

  const product = patterns(raw.product ?? [], 'product');
  product.forEach((pattern, i) => {
    let hit;
    try { hit = NOT_PRODUCT.find((name) => new RegExp(pattern).test(name)); } catch { return; }
    if (hit) bad(`product[${i}]: ${pattern} matches ${hit}, which is a library and not product code`);
  });

  const components = raw.components ?? DEFAULT_COMPONENTS;
  if (!Array.isArray(components)) bad('components must be a list');
  else {
    components.forEach((entry, i) => {
      if (!isObject(entry) || !(entry.use === null || isText(entry.use))) return bad(`components[${i}].use must be text or null`);
      if (!isTextList(entry.replaces) || !entry.replaces.length) return bad(`components[${i}].replaces must be a list of tag, [attribute] or tag[attribute=value]`);
      for (const matcher of entry.replaces) if (!parseMatcher(matcher)) bad(`components[${i}].replaces: "${matcher}" is not tag, [attribute] or tag[attribute=value]`);
    });
  }

  const states = { ...DEFAULT_STATES };
  if (raw.states !== undefined && !isObject(raw.states)) bad('states must be an object');
  else {
    for (const [key, given] of Object.entries(raw.states ?? {})) {
      if (!['base', 'patterns', 'components'].includes(key)) bad(`states: unknown key "${key}" (known: base, patterns, components)`);
      else if (key === 'components') {
        if (!isObject(given) || !Object.values(given).every(isTextList)) bad('states.components must be an object of lists of state names');
        else states.components = given;
      } else if (!isTextList(given)) bad(`states.${key} must be a list of state names`);
      else states[key] = given;
    }
  }

  const variantInputs = raw.variantInputs ?? ['variant', 'size', 'appearance', 'kind', 'tone', 'color'];
  if (!isTextList(variantInputs)) bad('variantInputs must be a list of input names');

  const workshop = raw.workshop ?? null;
  const isAddress = (text) => { try { return ['http:', 'https:'].includes(new URL(text).protocol); } catch { return false; } };
  const parts = { build: isText, url: (value) => isText(value) && isAddress(value) };
  if (workshop !== null && !(isObject(workshop) && Object.keys(workshop).length && Object.entries(workshop).every(([key, value]) => parts[key]?.(value)))) bad('workshop must be null or {"build": "<command>", "url": "<http address of the running workshop>"}, with one key or the two');

  const exceptions = checkExceptions(raw.exceptions ?? [], bad);

  return { problems, layer: { roots, layers, product, components, states, variantInputs, workshop, exceptions } };
}

export const layerPath = (root) => process.env.DESIGN_SYSTEM_LAYER || join(root, '.delivery-skills/design-system.json');

// What the reader of a result needs to know its age: the directories that were read (the whole
// repository when the layer names none) and the layer file, null when it is outside the repository.
export function madeFrom(root) {
  const file = relative(root, layerPath(root));
  let roots = null;
  try { roots = JSON.parse(readFileSync(layerPath(root), 'utf8')).roots; } catch { /* no layer file */ }
  return { roots: isTextList(roots) && roots.length ? roots : ['.'], layer: file.startsWith('..') || isAbsolute(file) ? null : file };
}

export function loadLayer(root) {
  const path = layerPath(root);
  if (process.env.DESIGN_SYSTEM_LAYER && !existsSync(path)) throw new Invalid(`DESIGN_SYSTEM_LAYER: no layer file at ${path}`);
  let raw = {};
  if (existsSync(path)) {
    try {
      raw = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      throw new Invalid(`${path}: file does not parse: ${error.message}`);
    }
    if (!isObject(raw)) throw new Invalid(`${path}: file must be an object`);
  }
  const { problems, layer } = resolve(raw.components === undefined && usesReactNative(root) ? { ...raw, components: NATIVE_COMPONENTS } : raw, path);
  if (problems.length) throw new Invalid(problems.join('\n'));
  return layer;
}

const compiled = new WeakMap();
const compile = (layer, key, list) => {
  if (!compiled.has(layer)) compiled.set(layer, new Map());
  const cache = compiled.get(layer);
  if (!cache.has(key)) cache.set(key, (list ?? []).map((pattern) => new RegExp(pattern)));
  return cache.get(key);
};

// file: relative to the git root. also: each later layer that matches too.
export function layerOf(layer, file) {
  const hits = LAYERS.filter((name) => compile(layer, name, layer.layers[name]).some((pattern) => pattern.test(file)));
  return { layer: hits[0] ?? null, also: hits.slice(1) };
}

// The text of the file that the pattern of its layer matched, to find the area below it.
export function layerMatch(layer, file) {
  const { layer: name } = layerOf(layer, file);
  if (!name) return null;
  for (const pattern of compile(layer, name, layer.layers[name])) {
    const found = pattern.exec(file);
    if (found) return { layer: name, end: found.index + found[0].length };
  }
  return null;
}

export const isProduct = (layer, text) => text !== null && compile(layer, 'product', layer.product).some((pattern) => pattern.test(text));

// For a script: the layer, or one line for each problem and exit 2.
export function layerOrExit(root) {
  try {
    return loadLayer(root);
  } catch (error) {
    if (!(error instanceof Invalid)) throw error;
    console.error(error.message);
    process.exit(2);
  }
}
