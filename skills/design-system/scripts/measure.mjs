#!/usr/bin/env node
// The meter of the design system: four numbers that a delivery must not raise.
//
//   node measure.mjs                    METER: values <n> · elements <n> · imports <n> · states <n> · excepted <n>
//   node measure.mjs check <file>...    compares each file with the base commit; UP: <file> <kind> <before> → <after>, exit 1
//
//   DELIVERY_BASE   the commit that the change starts from (default HEAD), as the static gate has it
//
//   values     raw style values outside the tokens layer (the rule of values.mjs)
//   elements   raw elements that a base component replaces, in a file outside base and tokens
//   imports    imports against the direction of the layers, and product imports in the lower three
//   states     required states and variant values of a base or pattern component with no story
//
// The layer of a file is the one its path matches in the layer file. No number is stored:
// check reads the file at the base commit and on disk, so a number can go down and never up.
// An exception of the layer hides a row whose text "<file> <kind> <detail>" holds its match.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { elements, matches, parseMatcher } from '../../delivery-pipeline/scripts/lib/ui/templates.mjs';
import { detect } from './detect.mjs';
import { READERS, STORY_FILE, storyFiles, storyFor, storyIndex } from './inventory.mjs';
import { gitRoot, isProduct, layerMatch, layerOf, layerOrExit, LAYERS } from './layer.mjs';
import { Unreadable } from './lib/angular.mjs';
import { importsOf, resolverFor } from './lib/imports.mjs';
import { STYLE_FILE } from './lib/styles.mjs';
import { isGenerated, isProjectFile, projectFiles, rawRows, usesTailwind } from './values.mjs';

const SCRIPT_FILE = /\.(ts|tsx|js|jsx|mjs)$/;
const kept = (layer, rows) => rows.filter((row) => !layer.exceptions.some((exception) => row.includes(exception.match)));

// The rows of one file, each as the text that an exception can match.
export function rowsOfFile(layer, file, body, resolver, { tailwindProject = false } = {}) {
  const name = layerOf(layer, file).layer;
  const rows = rawRows(layer, file, body, { tailwindProject }).map((row) => `${file} value ${row.prop}: ${row.value}`);
  if (!STYLE_FILE.test(file) && name !== 'base' && name !== 'tokens') {
    const uses = layer.components.map((entry) => entry.use).filter(Boolean);
    const matchers = layer.components.flatMap((entry) => entry.replaces.map(parseMatcher));
    for (const element of elements(file, body)) {
      if (uses.some((use) => element.tag === use || element.attrs.has(use))) continue;
      if (matchers.some((matcher) => matches(matcher, element))) rows.push(`${file} element ${element.tag}`);
    }
  }
  if (SCRIPT_FILE.test(file)) {
    for (const imported of importsOf(file, body, resolver)) {
      const to = imported.path && layerOf(layer, imported.path).layer;
      const against = name && to && LAYERS.indexOf(to) > LAYERS.indexOf(name);
      const product = ['tokens', 'base', 'patterns'].includes(name) && (isProduct(layer, imported.specifier) || isProduct(layer, imported.path));
      if (against || product) rows.push(`${file} import ${imported.specifier}`);
    }
  }
  return rows;
}

export function measureFile(layer, file, body, resolver, options) {
  const all = rowsOfFile(layer, file, body, resolver, options);
  const rows = kept(layer, all);
  const count = (kind) => rows.filter((row) => row.startsWith(`${file} ${kind} `)).length;
  return { values: count('value'), elements: count('element'), imports: count('import'), excepted: all.length - rows.length };
}

// stories: {names, text} of the story file, or null. The layer of the component decides what it must show.
export function missingStates(layer, component, stories) {
  const required = layer.states.components[component.selector] ?? layer.states.components[component.name] ?? layer.states[component.layer] ?? [];
  const names = (stories?.names ?? []).map((name) => name.toLowerCase());
  const missing = required.filter((state) => (state === 'default' ? !names.length : !names.some((name) => name.includes(state.toLowerCase()))));
  if (!required.length) return missing;
  for (const input of component.inputs) {
    if (!layer.variantInputs.includes(input.name)) continue;
    for (const value of input.values ?? []) if (!['\'', '"', '`'].some((quote) => (stories?.text ?? '').includes(`${quote}${value}${quote}`))) missing.push(`${input.name}=${value}`);
  }
  return missing;
}

// The missing states of the base and pattern components of one file, with the stories that `read` gives.
function statesOfFile(layer, reader, file, read, index) {
  const name = layerOf(layer, file).layer;
  if (!reader || !['base', 'patterns'].includes(name) || !SCRIPT_FILE.test(file) || read(file) === null) return [];
  let components;
  try { components = reader.readComponents(file, read(file), read); } catch (error) { if (error instanceof Unreadable) return []; throw error; }
  return components.flatMap((component) => missingStates(layer, { ...component, layer: name }, storyFor(component, index)).map((state) => `${file} state ${state}`));
}

const areaOf = (layer, file) => {
  const found = layerMatch(layer, file);
  if (!found) return '-';
  const rest = file.slice(found.end).replace(/^\//, '');
  return `${found.layer}/${rest.includes('/') ? rest.split('/')[0] : '.'}`;
};

function meter(root, layer) {
  const reader = READERS[detect(root).framework];
  const resolver = resolverFor(root);
  const files = projectFiles(root, layer);
  const texts = new Map(files.map((file) => [file, readFileSync(join(root, file), 'utf8')]).filter(([, body]) => !isGenerated(body)));
  const read = (file) => texts.get(file) ?? (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null);
  const index = storyIndex(storyFiles(root, layer), read);
  const options = { tailwindProject: usesTailwind(root, texts) };
  const total = { values: 0, elements: 0, imports: 0, states: 0, excepted: 0 };
  const areas = new Map();
  for (const [file, body] of texts) {
    const one = measureFile(layer, file, body, resolver, options);
    const states = statesOfFile(layer, reader, file, read, index);
    one.states = kept(layer, states).length;
    one.excepted += states.length - one.states;
    const area = areas.get(areaOf(layer, file)) ?? { values: 0, elements: 0, imports: 0 };
    for (const key of Object.keys(total)) total[key] += one[key];
    for (const key of Object.keys(area)) area[key] += one[key];
    areas.set(areaOf(layer, file), area);
  }
  console.log(`METER: values ${total.values} · elements ${total.elements} · imports ${total.imports} · states ${total.states} · excepted ${total.excepted}`);
  for (const [area, n] of [...areas].sort()) if (n.values + n.elements + n.imports) console.log(`  ${area}: values ${n.values} · elements ${n.elements} · imports ${n.imports}`);
}

function check(root, layer, given) {
  const stop = (reason) => { console.error(`COULD NOT RUN: ${reason}`); process.exit(1); };
  const git = (...args) => { try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }); } catch { return null; } };
  const base = process.env.DELIVERY_BASE || 'HEAD';
  if (git('rev-parse', '--show-toplevel') === null) stop('not a git repository');
  if (git('rev-parse', '--verify', '--quiet', `${base}^{commit}`) === null) stop(`the base names no commit: ${base}`);

  const reader = READERS[detect(root).framework];
  const resolver = resolverFor(root);
  const onDisk = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null);
  // A file that was moved is compared with itself under its old name.
  const moved = new Map((git('diff', '-M', '--name-status', '--diff-filter=R', base) ?? '').split('\n').filter(Boolean).map((row) => row.split('\t')).map(([, from, to]) => [to, from]));
  const atBase = (file) => git('show', `${base}:${file}`) ?? (moved.has(file) ? git('show', `${base}:${moved.get(file)}`) : null);
  const diskFiles = projectFiles(root, layer);
  const options = { tailwindProject: usesTailwind(root, new Map(diskFiles.filter((file) => STYLE_FILE.test(file) || /tailwind\.config/.test(file)).map((file) => [file, onDisk(file) ?? '']))) };
  const sides = [
    { read: atBase, index: storyIndex((git('ls-tree', '-r', '--name-only', base) ?? '').split('\n'), atBase) },
    { read: onDisk, index: storyIndex(storyFiles(root, layer), onDisk) },
  ];

  const files = [...new Set(given.map((file) => relative(root, resolve(file))))];
  const up = [];
  // The meter counts no test, no story and nothing outside the roots, so check does not.
  for (const file of files.filter((name) => isProjectFile(root, layer, name))) {
    const [before, after] = sides.map(({ read }) => { const body = read(file); return body === null || isGenerated(body) ? { values: 0, elements: 0, imports: 0 } : measureFile(layer, file, body, resolver, options); });
    for (const [key, kind] of [['values', 'value'], ['elements', 'element'], ['imports', 'import']]) if (after[key] > before[key]) up.push(`UP: ${file} ${kind} ${before[key]} → ${after[key]}`);
  }
  // A story file changes the states of the component that it shows, on each side.
  const owners = new Set(files.filter((file) => SCRIPT_FILE.test(file) && isProjectFile(root, layer, file)));
  for (const file of files.filter((name) => STORY_FILE.test(name))) {
    for (const { read, index } of sides) {
      const story = index.find((entry) => entry.file === file);
      if (!story) continue;
      const beside = (git('ls-tree', '--name-only', base, `${dirname(file)}/`) ?? '').split('\n').concat(diskFiles).filter((name) => dirname(name) === dirname(file) && SCRIPT_FILE.test(name) && !STORY_FILE.test(name));
      for (const candidate of new Set(beside)) {
        const body = read(candidate);
        if (body === null || !reader) continue;
        let components = [];
        try { components = reader.readComponents(candidate, body, read); } catch (error) { if (!(error instanceof Unreadable)) throw error; }
        if (components.some((component) => storyFor(component, index) === story)) owners.add(candidate);
      }
    }
  }
  for (const file of owners) {
    const [before, after] = sides.map(({ read, index }) => kept(layer, statesOfFile(layer, reader, file, read, index)).length);
    if (after > before) up.push(`UP: ${file} state ${before} → ${after}`);
  }
  for (const line of up) console.log(line);
  process.exit(up.length ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  if ((command !== undefined && command !== 'check') || (command === 'check' && !rest.length)) {
    console.error('usage: measure.mjs | measure.mjs check <file>...');
    process.exit(2);
  }
  const root = gitRoot();
  const layer = layerOrExit(root);
  if (command === 'check') check(root, layer, rest);
  else meter(root, layer);
}
