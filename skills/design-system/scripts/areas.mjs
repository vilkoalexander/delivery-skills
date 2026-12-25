#!/usr/bin/env node
// usage: areas.mjs --out <dir> | areas.mjs rows <chunk id> --out <dir>      run in the project
// The stage `migrate`. Turns the meter rows of the domain and page files into <dir>/areas.json,
// the plan that chunked-delivery runs: one chunk for each area, domain before pages, the
// smallest area first. The area of a file is the area of the screens of the ui-audit map that
// show it. A file that screens of two areas show is in the area `shared`, which is first in
// its layer. A file that no screen shows has the area of its directory. An area with more than
// 25 files is split by sub directory. Each chunk names the screens that show one of its files,
// and the states of those screens that the capture does not take. Stop 2 is after the smallest
// chunk that names a screen, and that chunk is first. Each `does` and `verify` sentence is
// built here.
// `rows` prints the meter rows that the files of one chunk of areas.json still have, and
// exits 1 when there is one. Each command has the path of the plugin on this computer. The
// script edits no file of the project.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { elements, isWholeTemplate, matches, parseMatcher } from '../../delivery-pipeline/scripts/lib/ui/templates.mjs';
import { code, MACHINE, runner, shell, use, writtenIn } from './chunks.mjs';
import { gitRoot, layerMatch, layerOf, layerOrExit } from './layer.mjs';
import { readComponents, Unreadable } from './lib/angular.mjs';
import { importsOf, namedImports, resolverFor } from './lib/imports.mjs';
import { closing } from './lib/markup.mjs';
import { literals, STYLE_FILE, tailwind } from './lib/styles.mjs';
import { rowsOfFile } from './measure.mjs';
import { isGenerated, projectFiles, usesTailwind } from './values.mjs';

const MOVED = ['domain', 'pages'];
const LIMIT = 25;
const SHARED = 'shared';
const SCRIPT_FILE = /\.(ts|tsx|js|jsx|mjs)$/;
// A template or a stylesheet that a component names as text, not as an import.
const ASSET = /['"`]([^'"`\n:]+\.(?:html|css|scss|less))['"`]/g;
const KINDS = ['element', 'value', 'import'];

const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const unique = (list) => [...new Set(list)];
const runs = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

// The matcher of each raw element of the file, in the order of the element rows of the meter. A matcher with an attribute wins over a bare tag.
function rawOf(layer, file, body) {
  if (STYLE_FILE.test(file)) return [];
  const uses = layer.components.map((entry) => entry.use).filter(Boolean);
  const matchers = layer.components.flatMap((entry) => entry.replaces.map((raw) => ({ use: entry.use, ...parseMatcher(raw) }))).sort((a, b) => Number(Boolean(b.attr)) - Number(Boolean(a.attr)));
  return elements(file, body).filter((element) => !uses.some((use) => element.tag === use || element.attrs.has(use))).map((element) => matchers.find((matcher) => matches(matcher, element))).filter(Boolean);
}

// The meter rows of the domain and page files, or of `only`: {file, kind, detail}, an element with `matcher` and `use`, an import with `to`.
export function meterRows(root, layer, only = null) {
  const read = (file) => { try { return readFileSync(join(root, file), 'utf8'); } catch { return null; } };
  const texts = new Map(projectFiles(root, layer).map((file) => [file, read(file)]).filter(([, body]) => body !== null && !isGenerated(body)));
  const options = { tailwindProject: usesTailwind(root, texts) };
  const resolver = resolverFor(root);
  const wanted = only && new Set(only);
  return [...texts].filter(([file]) => (wanted ? wanted.has(file) : MOVED.includes(layerOf(layer, file).layer))).flatMap(([file, body]) => {
    const raw = rawOf(layer, file, body);
    return rowsOfFile(layer, file, body, resolver, options).map((row) => {
      const rest = row.slice(file.length + 1);
      const [kind, detail] = [rest.slice(0, rest.indexOf(' ')), rest.slice(rest.indexOf(' ') + 1)];
      const hit = kind === 'element' ? raw.shift() : null;
      if (kind === 'element') return { row, file, kind, detail, matcher: hit?.raw ?? detail, use: hit?.use ?? null };
      if (kind === 'import') return { row, file, kind, detail, to: layerOf(layer, resolver(file, detail) ?? '').layer };
      return { row, file, kind, detail };
    }).filter(({ row }) => !layer.exceptions.some((exception) => row.includes(exception.match))).map(({ row, ...rest }) => rest);
  });
}

const isWalk = (state) => Boolean(state.write) || (state.reach ?? []).some((step) => !step.click);

// How a template names each Angular component: the matchers of its selector, and its files.
function selectorsOf(root, layer) {
  const read = (file) => { try { return readFileSync(join(root, file), 'utf8'); } catch { return null; } };
  return projectFiles(root, layer).filter((file) => SCRIPT_FILE.test(file) && read(file)?.includes('@Component')).flatMap((file) => {
    try { return readComponents(file, read(file), read); } catch (error) { if (error instanceof Unreadable) return []; throw error; }
  }).filter((component) => component.selector).map((component) => ({ keys: component.selector.split(',').map((part) => parseMatcher(part.trim())).filter(Boolean), file: component.file, files: component.files }));
}

const WORD = /[A-Za-z_$][\w$]*/g;
// A route table names other screens.
const ROUTES = /\b(?:RouterModule\s*\.\s*for(?:Root|Child)|provideRouter)\s*\(/;
const bracket = (text, open) => { const end = closing(text, open); return end === -1 ? '' : text.slice(open, end + 1); };

function withoutRoutes(text) {
  const found = ROUTES.exec(text);
  if (!found) return text;
  const call = bracket(text, found.index + found[0].length - 1);
  return text.slice(0, found.index) + withoutRoutes(text.slice(found.index + (call.length ? found[0].length - 1 + call.length : found[0].length)));
}

// The names in a piece of code. A name of a constant list of the file gives the names of that list also.
function namesIn(body, text, seen = new Set()) {
  return (text.match(WORD) ?? []).filter((name) => !seen.has(name) && seen.add(name)).flatMap((name) => {
    const list = new RegExp(`\\bconst\\s+${name.replaceAll('$', '\\$')}\\b[^=;]*=\\s*\\[`).exec(body);
    return list ? [name, ...namesIn(body, withoutRoutes(bracket(body, list.index + list[0].length - 1)), seen)] : [name];
  });
}

// What an Angular module declares, and what it brings in with `imports` and `providers`. null for a file with no module.
function moduleOf(body) {
  const found = /@NgModule\s*\(\s*\{/.exec(body);
  if (!found) return null;
  const object = bracket(body, found.index + found[0].length - 1);
  const list = (key) => {
    const at = new RegExp(`\\b${key}\\s*:\\s*(\\[|[\\w$]+)`).exec(object);
    return !at ? '' : at[1] === '[' ? bracket(object, at.index + at[0].length - 1) : at[1];
  };
  return { declares: namesIn(body, list('declarations')), brings: namesIn(body, withoutRoutes(`${list('imports')} ${list('providers')}`)) };
}

// The Angular modules of the project: the files that each one brings in, and the modules that declare each file.
function modulesOf(root, layer, resolver) {
  const [brings, declaring] = [new Map(), new Map()];
  for (const file of projectFiles(root, layer).filter((name) => SCRIPT_FILE.test(name))) {
    const body = readFileSync(join(root, file), 'utf8');
    const found = body.includes('@NgModule') ? moduleOf(body) : null;
    if (!found) continue;
    const named = namedImports(file, body, resolver);
    const paths = (names) => unique(names.map((name) => named.get(name)).filter(Boolean));
    brings.set(file, paths(found.brings));
    for (const path of paths(found.declares)) declaring.set(path, [...(declaring.get(path) ?? []), file]);
  }
  return { brings, declaring };
}

// The routes of one list of a route table: the component, the file that the route loads later, and the routes below.
function routesIn(list) {
  const routes = [];
  for (let at = list.indexOf('{', 1); at !== -1; at = list.indexOf('{', at)) {
    const object = bracket(list, at);
    if (!object) break;
    at += object.length;
    const below = /\bchildren\s*:\s*\[/.exec(object);
    const inner = below ? bracket(object, below.index + below[0].length - 1) : '';
    const own = inner ? object.replace(inner, '') : object;
    routes.push({ component: /\bcomponent\s*:\s*([\w$]+)/.exec(own)?.[1] ?? null, later: /\bload(?:Children|Component)\s*:[\s\S]*?\bimport\(\s*['"]([^'"]+)['"]/.exec(own)?.[1] ?? null, below: inner ? routesIn(inner) : [] });
  }
  return routes;
}

// frames(file): the components that a route table puts around a component, or around the module or the route table that a route loads later.
function framesOf(root, layer, resolver) {
  const [around, tables] = [new Map(), new Map()];
  const add = (map, key, value) => map.set(key, [...(map.get(key) ?? []), value]);
  for (const file of projectFiles(root, layer).filter((name) => SCRIPT_FILE.test(name))) {
    const body = readFileSync(join(root, file), 'utf8');
    if (!/\bpath\s*:/.test(body) || !/\b(?:component|loadChildren|loadComponent)\s*:/.test(body)) continue;
    const named = namedImports(file, body, resolver);
    const walk = (routes, frame) => {
      for (const route of routes) {
        const shown = route.component ? named.get(route.component) : route.later ? resolver(file, route.later) : null;
        if (shown) add(frame ? around : tables, shown, frame ?? file);
        walk(route.below, (route.component && named.get(route.component)) || frame);
      }
    };
    for (let found = /[=(]\s*\[/g, hit = found.exec(body); hit; hit = found.exec(body)) {
      const list = bracket(body, hit.index + hit[0].length - 1);
      if (!/\bpath\s*:/.test(list)) continue;
      walk(routesIn(list), null);
      found.lastIndex = hit.index + hit[0].length - 1 + list.length;
    }
  }
  const frames = (file, seen = new Set()) => (seen.has(file) ? [] : [seen.add(file), ...(around.get(file) ?? []), ...(tables.get(file) ?? []).flatMap((table) => frames(table, seen))].slice(1));
  return frames;
}

const above = (dir) => (dirname(dir) === dir ? [dir] : [dir, ...above(dirname(dir))]);
const BUILD_FILES = ['project.json', 'angular.json'];
const isFile = (path) => existsSync(path) && statSync(path).isFile();

// The page and the style files of the app that a build file names: each screen has them.
function globalsOf(root, app) {
  return unique(above(normalize(app)).flatMap((dir) => BUILD_FILES.map((name) => join(dir, name)).filter((path) => isFile(join(root, path))).flatMap((path) => {
    const named = [...readFileSync(join(root, path), 'utf8').matchAll(/"([^"\n]+\.(?:html|css|scss|less))"/g)].map((found) => found[1]);
    return named.map((name) => above(dirname(path)).map((from) => normalize(join(from, name))).find((file) => isFile(join(root, file)))).filter((file) => file?.startsWith(`${normalize(app)}/`));
  })));
}

const LOADS = /@(?:use|forward|import)\s+([^;{]+);/g;

// The style files that a style file loads. Sass looks for a partial with `_` and for an index file also.
function loadedBy(root, file, body) {
  const names = [...body.matchAll(LOADS)].flatMap((found) => [...found[1].matchAll(/['"]([^'"]+)['"]/g)].map((quoted) => quoted[1])).filter((name) => !/^[a-z]+:/.test(name));
  return names.map((name) => {
    const path = normalize(join(dirname(file), name));
    const tries = STYLE_FILE.test(path) ? [path] : ['.scss', '.css', '.less'].flatMap((ending) => [path + ending, join(dirname(path), `_${basename(path)}${ending}`), join(path, `index${ending}`), join(path, `_index${ending}`)]);
    return tries.find((one) => isFile(join(root, one)));
  }).filter(Boolean);
}

const sameStart = (a, b) => { const [left, right] = [a.split('/'), b.split('/')]; const differs = left.findIndex((part, i) => part !== right[i]); return differs === -1 ? left.length : differs; };

// Angular reads a selector in the module of the template. From the components that have one selector: those of the module of `host`, or of a module that it brings in, or that the script of `host` imports, or the nearest.
function inScope(found, host, modules, imported) {
  if (found.length < 2) return found;
  const own = modules.declaring.get(host) ?? [];
  const brought = new Set();
  for (const todo = [...own]; todo.length;) for (const path of modules.brings.get(todo.pop()) ?? []) if (modules.brings.has(path) && !brought.has(path)) todo.push(brought.add(path) && path);
  const declaredIn = (list) => found.filter((one) => (modules.declaring.get(one.file) ?? []).some((module) => list.includes(module)));
  const nearest = Math.max(...found.map((one) => sameStart(dirname(one.file), dirname(host))));
  return [declaredIn(own), declaredIn([...brought]), found.filter((one) => imported(host).includes(one.file))].find((list) => list.length) ?? found.filter((one) => sameStart(dirname(one.file), dirname(host)) === nearest);
}

// The files that each screen of the map shows: its component, what that imports or names in its template, and so on.
// A module that declares a shown component is shown, and so is each thing that a shown module brings in: a dialog that a service or an effect opens has no other path.
// The frame of a route and the global files of the app are on the screen also.
export function screensOf(root, map, layer) {
  const resolver = resolverFor(root);
  const selectors = selectorsOf(root, layer);
  const modules = modulesOf(root, layer, resolver);
  const frames = framesOf(root, layer, resolver);
  const globals = globalsOf(root, map.app);
  const hosts = new Map(selectors.flatMap((one) => one.files.map((file) => [file, one.file])));
  const imported = (file) => importsOf(file, readFileSync(join(root, file), 'utf8'), resolver).map((one) => one.path);
  const namedBy = (file, element) => [...Map.groupBy(selectors.flatMap((one) => one.keys.filter((key) => matches(key, element)).map((key) => ({ key: key.raw, one }))), (hit) => hit.key).values()]
    .flatMap((hits) => inScope(hits.map((hit) => hit.one), hosts.get(file) ?? file, modules, imported)).flatMap((one) => one.files);
  return map.screens.map((screen) => {
    const seen = new Set();
    const todo = [...globals, normalize(join(map.app, screen.component))];
    while (todo.length) {
      const file = todo.pop();
      if (seen.has(file) || !existsSync(join(root, file))) continue;
      seen.add(file);
      const isScript = SCRIPT_FILE.test(file);
      if (STYLE_FILE.test(file)) todo.push(...loadedBy(root, file, readFileSync(join(root, file), 'utf8')));
      if (!isScript && !(selectors.length && isWholeTemplate(file))) continue;
      const body = readFileSync(join(root, file), 'utf8');
      // An Angular module declares a child component: the template names it and the script has no import.
      if (selectors.length) for (const element of elements(file, body)) todo.push(...namedBy(file, element));
      if (!isScript) continue;
      todo.push(...(modules.declaring.get(file) ?? []), ...frames(file));
      if (modules.brings.has(file)) { todo.push(...modules.brings.get(file)); continue; }
      todo.push(...importsOf(file, body, resolver).map((imported) => imported.path).filter(Boolean));
      todo.push(...[...body.matchAll(ASSET)].map((found) => normalize(join(dirname(file), found[1]))));
    }
    return { id: screen.id, area: screen.area ?? screen.id, files: [...seen].sort(), walks: screen.states.filter(isWalk).map((state) => state.id) };
  });
}

// The area of a file as the meter names it, and the directory of that area.
function placeOf(layer, file) {
  const found = layerMatch(layer, file);
  if (!found || !MOVED.includes(found.layer)) return null;
  const rest = file.slice(found.end).replace(/^\//, '');
  const first = rest.includes('/') ? rest.split('/')[0] : '.';
  const top = file.slice(0, file.length - rest.length);
  return { layer: found.layer, first, dir: first === '.' ? top : `${top}${first}/` };
}

function tokensOf(proposal) {
  const scales = new Map((proposal.scales ?? []).map((one) => [one.family, one]));
  const found = new Map();
  for (const one of scales.values()) for (const token of one.tokens) found.set(`${one.family}:${token.value}`, writtenIn(one)(token.name));
  for (const merge of proposal.merges ?? []) {
    const name = writtenIn(scales.get(merge.family) ?? { tokens: [] })(merge.intoName);
    for (const line of merge.values) found.set(`${merge.family}:${line.value}`, name);
  }
  return found;
}

// A value and its token in the form of the file kind: a variable as it is, a theme key as a function in a style file and as a class in a template.
function replaced(value, name, file) {
  if (/^(--|[$@])/.test(name)) return `Replace ${code(value)} with ${use(name)} in ${file}.`;
  return STYLE_FILE.test(file) ? `Replace ${code(value)} with ${code(`theme('${name}')`)} in ${file}.` : `Replace ${code(value)} in ${file} with a class of the theme key ${code(name)}.`;
}

const LOOK = 'A base component or a pattern gives the look.';
const ASK = 'stop and tell the owner.';

function valueLines(row, tokens) {
  const at = row.detail.indexOf(': ');
  const [prop, value] = [row.detail.slice(0, at), row.detail.slice(at + 2)];
  if (prop === 'class') return [tailwind(value).some((set) => set.raw) ? `Replace the class ${code(value)} with a class of the theme in ${row.file}.` : `Remove the class ${code(value)} from ${row.file}. ${LOOK}`];
  // The meter does not count a border of 1px.
  const found = literals(prop, value).filter((literal) => !(literal.family === 'border-width' && literal.value === '1px'));
  if (!found.length) return [`Remove ${code(row.detail)} from ${row.file}. ${LOOK}`];
  return found.map((literal) => (tokens.has(`${literal.family}:${literal.value}`)
    ? replaced(literal.value, tokens.get(`${literal.family}:${literal.value}`), row.file)
    : `Replace ${code(literal.value)} in ${row.file} with a token of the family ${literal.family}. The proposal has no token for this value: ${ASK}`));
}

function doesOf(file, rows, layer, tokens) {
  const of = (kind) => rows.filter((row) => row.kind === kind);
  const matcherOf = (row) => row.matcher ?? row.detail;
  const raw = [...Map.groupBy(of('element'), (row) => row.use ?? ` ${matcherOf(row)}`).values()].map((list) => ({ use: list[0].use, count: list.length, names: unique(list.map((row) => code(matcherOf(row)))).join(', ') }));
  return unique([
    ...raw.map((one) => (one.use
      ? `Replace ${one.count} raw ${one.names} with ${code(one.use)} in ${file}.`
      : `Replace ${one.count} raw ${one.names} in ${file} with the base component for it. The layer file names none: ${ASK}`)),
    ...of('value').flatMap((row) => valueLines(row, tokens)),
    ...of('import').map((row) => `Move the import of ${code(row.detail)} in ${file} to ${placeOf(layer, file).dir}. A ${placeOf(layer, file).layer} file must not import from ${row.to ?? 'a higher layer'}.`),
  ]);
}

// The files of one area in groups of 25 at most. A sub directory of the directory that has them all stays in one group when it can.
function split(files) {
  if (files.length <= LIMIT) return [files];
  const dirs = files.map((file) => file.split('/').slice(0, -1));
  const differs = dirs[0].findIndex((part, i) => dirs.some((other) => other[i] !== part));
  const depth = differs === -1 ? dirs[0].length : differs;
  const packed = [];
  for (const list of [...Map.groupBy(files, (file, i) => dirs[i][depth] ?? '.').values()].flatMap((group) => runs(group, LIMIT))) {
    if (packed.length && packed.at(-1).length + list.length <= LIMIT) packed.at(-1).push(...list);
    else packed.push([...list]);
  }
  return packed;
}

// sources: {rows, layer, screens, proposal, out}; rows of meterRows, screens of screensOf.
export function areaList({ rows, layer, screens, proposal, out, scripts }) {
  const run = runner(out, scripts);
  const tokens = tokensOf(proposal);
  const moved = rows.filter((row) => KINDS.includes(row.kind) && placeOf(layer, row.file));
  const shows = Map.groupBy(screens.flatMap((screen) => screen.files.map((file) => ({ file, area: screen.area ?? screen.id }))), (one) => one.file);
  const areaOf = (file) => {
    const names = unique((shows.get(file) ?? []).map((one) => one.area));
    return `${placeOf(layer, file).layer}/${names.length > 1 ? SHARED : names[0] ?? placeOf(layer, file).first}`;
  };
  const [layerOfArea, isShared] = [(area) => MOVED.indexOf(area.split('/')[0]), (area) => area.endsWith(`/${SHARED}`)];
  const areas = [...Map.groupBy(moved, (row) => areaOf(row.file))]
    .sort((a, b) => layerOfArea(a[0]) - layerOfArea(b[0]) || Number(isShared(b[0])) - Number(isShared(a[0])) || a[1].length - b[1].length || (a[0] < b[0] ? -1 : 1));

  const made = areas.flatMap(([area, list]) => {
    const sorted = unique(list.map((row) => row.file)).sort();
    // A part of shared with the files of few screens has a short comparison.
    const parts = isShared(area) ? runs(sorted.toSorted((a, b) => shows.get(a).length - shows.get(b).length), LIMIT).map((part) => part.sort()) : split(sorted);
    return parts.map((files, i) => {
      const id = parts.length > 1 ? `${area}-${i + 1}` : area;
      const shown = screens.filter((screen) => screen.files.some((file) => files.includes(file)));
      const named = `--named ${shell(shown.map((screen) => screen.id).join(','))}`;
      return {
        id, title: `Migrate ${area}${parts.length > 1 ? `, part ${i + 1} of ${parts.length}` : ''}${isShared(area) ? `: the files change ${shown.length} screens` : ''}`, layer: area.split('/')[0], area, files,
        screens: shown.map((screen) => screen.id),
        walks: shown.flatMap((screen) => screen.walks.map((state) => ({ screen: screen.id, state }))),
        does: files.flatMap((file) => doesOf(file, list.filter((row) => row.file === file), layer, tokens)),
        verify: [
          `${code(`${run('measure.mjs', 'check', false)} ${files.map(shell).join(' ')}`)} exits 0, and ${code(run('areas.mjs', `rows ${shell(id)}`))} prints ${code('ROWS: 0')}.`,
          `${code(run('screens.mjs', `compare ${named}`))} exits 0.`,
          ...shown.flatMap((screen) => screen.walks.map((state) => `Walk the state ${code(state)} of ${code(screen.id)} and compare it with the screenshot of the audit.`)),
          ...(shown.length ? [`${code(run('screens.mjs', `accept ${named}`))} exits 0.`] : []),
        ],
      };
    });
  });
  // Stop 2 shows the owner a changed screen, so its chunk must name one.
  const first = made.filter((chunk) => chunk.screens.length).sort((a, b) => a.files.length - b.files.length || a.screens.length - b.screens.length)[0];
  const chunks = first ? [first, ...made.filter((chunk) => chunk !== first)] : made;
  chunks.forEach((chunk, i) => {
    // Two chunks that change one screen must not run at the same time: the comparison of one sees the change of the other.
    const before = chunks.slice(0, i).filter((other) => other.screens.some((screen) => chunk.screens.includes(screen))).map((other) => other.id);
    if (before.length) chunk.after = before;
  });
  if (chunks.length) Object.assign(chunks[0], { title: `${chunks[0].title} — Stop 2 after this chunk`, stop: true });

  const count = (name) => chunks.filter((chunk) => chunk.layer === name).length;
  const files = unique(moved.map((row) => row.file)).sort();
  const noToken = moved.filter((row) => row.kind === 'value').flatMap((row) => valueLines(row, tokens).map((line) => /^Replace `(.+)` in .+ with a token of the family (\S+)\./.exec(line)).filter(Boolean).map((found) => `NO TOKEN: ${found[1]} (${found[2]}) in ${row.file}`));
  return {
    chunks,
    lines: [
      `AREAS: ${chunks.length} chunks — ${MOVED.map((name) => `${name} ${count(name)}`).join(', ')}`,
      `MACHINE: areas.json ${MACHINE} — make it again on a different computer`,
      ...files.filter((file) => !screens.some((screen) => screen.files.includes(file))).map((file) => `NO SCREEN: ${file}`),
      ...unique(noToken),
      ...unique(moved.filter((row) => row.kind === 'element' && !row.use).map((row) => `NO COMPONENT: ${row.detail} in ${row.file}`)),
    ],
  };
}

function mapFile(root) {
  const got = spawnSync(process.execPath, [join(import.meta.dirname, '../../delivery-pipeline/scripts/artifacts.mjs'), 'get', 'ui-map'], { cwd: root, encoding: 'utf8' });
  const path = got.status === 0 ? /^ARTIFACT: ui-map (.+) at \S+ behind /.exec(got.stdout)?.[1] : null;
  return path ? join(root, path) : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const stop = (message, exit) => { console.error(message); process.exit(exit); };
  const isRows = args[0] === 'rows';
  const rest = isRows ? args.slice(2) : args;
  if (rest.length !== 2 || rest[0] !== '--out' || !rest[1] || (isRows && (!args[1] || args[1] === '--out'))) stop('usage: areas.mjs --out <dir> | areas.mjs rows <chunk id> --out <dir>', 2);
  const out = rest[1];
  const root = gitRoot();
  const read = (path, name = path) => { try { return json(path); } catch (error) { return stop(`${name}: does not parse: ${error.message}`, 2); } };

  if (isRows) {
    if (!existsSync(join(out, 'areas.json'))) stop(`COULD NOT RUN: no areas.json in ${out} — run areas.mjs first`, 1);
    const chunk = (read(join(out, 'areas.json')).chunks ?? []).find((one) => one.id === args[1]);
    if (!chunk) stop(`AREAS: no chunk ${args[1]} in areas.json`, 2);
    const left = meterRows(root, layerOrExit(root), chunk.files);
    for (const row of left) console.log(`ROW: ${row.file} ${row.kind} ${row.detail}`);
    console.log(`ROWS: ${left.length}`);
    process.exit(left.length ? 1 : 0);
  }

  const built = spawnSync(process.execPath, [join(import.meta.dirname, 'state.mjs'), 'require', 'build', '--out', out], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (built.status !== 0) process.exit(built.status ?? 1);
  const layer = layerOrExit(root);
  const map = mapFile(root);
  if (!map) stop('COULD NOT RUN: no map of ui-audit — run the UI audit to step 4 first', 1);
  const screens = read(map);
  if (typeof screens?.app !== 'string' || !Array.isArray(screens.screens)) stop(`${map}: needs "app" and a "screens" array`, 2);

  const made = areaList({ rows: meterRows(root, layer), layer, screens: screensOf(root, screens, layer), proposal: read(join(out, 'proposal.json')), out });
  // No date in the file: the same code and the same proposal must give the same bytes.
  const hash = createHash('sha256').update(readFileSync(join(out, 'proposal.json'))).digest('hex');
  writeFileSync(join(out, 'areas.json'), `${JSON.stringify({ proposal: hash, chunks: made.chunks }, null, 2)}\n`);
  record('ds-areas', join(out, 'areas.json'));
  for (const line of made.lines) console.log(line);
}
