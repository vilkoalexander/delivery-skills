#!/usr/bin/env node
// usage: values.mjs [--out <dir>]      run in the project
// Lists the style values of the project: each literal value by family, each variable with
// its uses, and each raw value. A value is raw when its file is not in the tokens layer and
// (a) it is a literal, or (b) the file is in domain, pages or no layer and it sets the look
// of an element, even with a token: a page holds no look.
// Reads .css .scss .less, <style> blocks, Angular `styles`, style attributes and classes.
// With --out it writes <dir>/values.json. No browser.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { elements, isSourceName, SKIP_DIR, sourceFiles, walkFiles } from '../../delivery-pipeline/scripts/lib/ui/templates.mjs';
import { gitRoot, layerOf, layerOrExit } from './layer.mjs';
import { classParts, CONFIG_FILE, readTheme } from './lib/tailwind-theme.mjs';
import { breakpoints, declarations, FAMILIES, familyOf, familyOfVariable, hasToken, inlineDeclarations, literals, objectDeclarations, LOOK_PROPS, STYLE_FILE, tailwind, variables } from './lib/styles.mjs';

const LONGEST_LINE = 100000;
const LOOK_ZONE = [null, 'domain', 'pages'];
// A property that makes `literals` read a variable's value as its family.
const PROP_OF = { colour: 'color', spacing: 'margin', radius: 'border-radius', shadow: 'box-shadow', duration: 'transition', easing: 'transition-timing-function' };
// The declarations of a font file are the font, not a use of it.
const isUse = (row) => !/^@font-face\b/.test(row.head ?? '');
// A border of 1 px is a hairline in each system: it is counted, and it is not a raw value.
const hairline = (literal) => literal.family === 'border-width' && literal.value === '1px';

// The parts of a text style, in the order of its key.
const TEXT_PARTS = ['font-size', 'line-height', 'font-weight'];

// The text styles of one file: a font size that a rule, a mixin or a class list sets together with a line height or a weight.
export function textStylesOf(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.prop === 'class' ? `class:${row.line}` : row.block;
    if (key === undefined) continue;
    const found = row.prop === 'class' ? tailwind(row.value).filter((set) => TEXT_PARTS.includes(set.family)) : TEXT_PARTS.includes(row.prop) ? [{ family: row.prop, value: literals(row.prop, row.value).find((literal) => literal.family === row.prop)?.value ?? row.value.replace(/\s*!important\s*$/, '') }] : [];
    for (const part of found) {
      const group = groups.get(key) ?? { line: row.line, head: row.head ?? '', parts: {} };
      group.parts[part.family] ??= part.value;
      groups.set(key, group);
    }
  }
  return [...groups.values()].filter((group) => group.parts['font-size'] && (group.parts['line-height'] || group.parts['font-weight']))
    .map((group) => ({ size: group.parts['font-size'], lineHeight: group.parts['line-height'] ?? null, weight: group.parts['font-weight'] ?? null, line: group.line, name: group.head.match(/^@mixin\s+([\w-]+)|^%([\w-]+)/)?.slice(1).find(Boolean) ?? null }));
}

// Each file the skill reads, relative to the root: stylesheets and templates below the roots of the layer.
export function projectFiles(root, layer) {
  const dirs = layer.roots.map((dir) => join(root, dir)).filter(existsSync);
  const wanted = (file) => (STYLE_FILE.test(file) || isSourceName(basename(file))) && !file.split('/').some((part) => SKIP_DIR.has(part));
  // In a repository git lists the files, so what .gitignore names is not read.
  let listed = null;
  try {
    listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...(dirs.length ? dirs : ['.'])], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });
  } catch { /* not a repository: walk the directories */ }
  if (listed !== null) {
    // A token file is often generated and in .gitignore. The layer names it, so it is read.
    const tokens = !layer.layers.tokens.length ? [] : (dirs.length ? dirs : [root])
      .flatMap((dir) => walkFiles(dir, (name) => STYLE_FILE.test(name))).map((file) => relative(root, file)).filter((file) => layerOf(layer, file).layer === 'tokens');
    return [...new Set([...listed.split('\0').filter((file) => file && wanted(file) && existsSync(join(root, file))), ...tokens])].sort();
  }
  const found = new Set();
  for (const dir of dirs.length ? dirs : [root]) {
    for (const file of [...walkFiles(dir, (name) => STYLE_FILE.test(name)), ...sourceFiles(dir)]) found.add(relative(root, file));
  }
  return [...found].sort();
}

// Whether the skill counts this file: a stylesheet or a template, below a root of the layer, not a test, a story or build output.
export function isProjectFile(root, layer, file) {
  const dirs = layer.roots.filter((dir) => existsSync(join(root, dir)));
  return (STYLE_FILE.test(file) || isSourceName(basename(file))) && !file.split('/').some((part) => SKIP_DIR.has(part))
    && (!dirs.length || dirs.some((dir) => dir === '.' || file.startsWith(`${dir.replace(/\/$/, '')}/`)));
}

// The Tailwind configs of the repository. They sit outside the roots as often as below them.
export function tailwindConfigs(root) {
  let listed = null;
  try {
    listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 }).split('\0');
  } catch {
    listed = walkFiles(root, (name) => CONFIG_FILE.test(name)).map((file) => relative(root, file));
  }
  return listed.filter((file) => CONFIG_FILE.test(file) && !file.split('/').some((part) => SKIP_DIR.has(part)) && existsSync(join(root, file))).sort();
}

export const isGenerated = (body) => body.split('\n').some((line) => line.length > LONGEST_LINE);

// The declarations of one file: of its style text, of each style attribute, and each class as a row with the property "class".
export function readRows(file, body) {
  const { rows, notRead } = declarations(file, body);
  if (!STYLE_FILE.test(file)) {
    for (const element of elements(file, body)) {
      const style = element.attrs.get('style') ?? '';
      for (const row of style.trim().startsWith('{') ? objectDeclarations(style) : inlineDeclarations(style)) rows.push({ ...row, line: element.line });
      for (const name of ['class', 'className']) {
        for (const value of (element.attrs.get(name) ?? '').split(/[\s"'`,{}]+/).filter(Boolean)) rows.push({ prop: 'class', value, line: element.line });
      }
    }
  }
  return { rows, notRead };
}

export function rawRows(layer, file, body, { tailwindProject = false } = {}) {
  const { layer: name } = layerOf(layer, file);
  if (name === 'tokens') return [];
  const lookZone = LOOK_ZONE.includes(name);
  const raw = [];
  const add = (row, family, why) => raw.push({ file, line: row.line, prop: row.prop, value: row.value, family, layer: name, why });
  const read = readRows(file, body);
  if (read.notRead) return raw;
  for (const row of read.rows.filter(isUse)) {
    if (row.prop === 'class') {
      for (const set of tailwind(row.value)) {
        if (set.raw) add(row, set.family, 'literal');
        else if (lookZone && set.look && tailwindProject) add(row, set.family, 'look');
      }
      continue;
    }
    const found = literals(row.prop, row.value).filter((literal) => !hairline(literal));
    for (const literal of found) add(row, literal.family, 'literal');
    if (!found.length && lookZone && LOOK_PROPS.test(row.prop) && hasToken(row.value)) add(row, familyOf(row.prop), 'look');
  }
  return raw;
}

// texts: the files of the project that were read, by path.
export const usesTailwind = (root, texts) => ['js', 'ts', 'mjs', 'cjs'].some((ending) => existsSync(join(root, `tailwind.config.${ending}`)))
  || [...texts].some(([file, body]) => /(^|\/)tailwind\.config\.[a-z]+$/.test(file) || (STYLE_FILE.test(file) && /@tailwind\b|@import\s+["']tailwindcss|@apply\b/.test(body)));

export function scan(root, layer) {
  const texts = new Map();
  const notRead = [];
  for (const file of projectFiles(root, layer)) {
    const body = readFileSync(join(root, file), 'utf8');
    if (isGenerated(body)) notRead.push(file);
    else texts.set(file, body);
  }
  const tailwindProject = usesTailwind(root, texts);

  const families = Object.fromEntries(FAMILIES.map((family) => [family, new Map()]));
  // prop: the property that holds the value. A definition of a variable has none and is counted in `defined`.
  const seen = (family, value, file, line, prop) => {
    const entry = families[family].get(value) ?? { value, count: 0, defined: 0, props: {}, files: new Set(), where: [] };
    entry.count++;
    if (prop) entry.props[prop] = (entry.props[prop] ?? 0) + 1; else entry.defined++;
    entry.files.add(file);
    if (entry.where.length < 5) entry.where.push(`${file}:${line}`);
    families[family].set(value, entry);
  };

  const textStyles = new Map();
  const defined = [];
  const raw = [];
  const uses = new Map();
  const classUses = new Map();
  const use = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
  const USE = /var\(\s*(--[\w-]+)|(?<![\w-])([$@][a-zA-Z_][\w-]*)(?![\w-])(?!\s*:)/g;
  for (const file of tailwindConfigs(root)) {
    const body = readFileSync(join(root, file), 'utf8');
    const theme = readTheme(root, file, body);
    for (const token of theme.tokens) defined.push({ ...token, file });
    if (theme.notRead) notRead.push(theme.notRead);
    if (!texts.has(file)) for (const m of body.matchAll(USE)) use(uses, m[1] ?? m[2]);
  }
  // The property or the class prefix that holds each use of a variable: it says what the token is for.
  const props = new Map();
  const hold = (name, prop) => { const own = props.get(name) ?? {}; own[prop] = (own[prop] ?? 0) + 1; props.set(name, own); };
  const themeKeys = new Set(defined.map((token) => token.key));
  const useClass = (name) => {
    const parts = classParts(name);
    // text-base is the font size `base` when the theme has one, not a colour.
    const sized = new Set(parts.filter((part) => part.key.startsWith('font-size|') && themeKeys.has(part.key)).map((part) => part.key.split('|')[1]));
    for (const part of parts.filter((one) => !(one.key.startsWith('colour|') && sized.has(one.key.split('|')[1])))) { use(classUses, part.key); hold(part.key, `class:${part.prefix}`); }
  };
  for (const [file, body] of texts) {
    const { rows, notRead: broken } = readRows(file, body);
    // A file with a broken rule is not counted: half a file gives a number that nobody can check.
    if (broken) { notRead.push(file); continue; }
    for (const row of rows.filter(isUse)) {
      // The value of an arbitrary class is written as the literals of a style are, so bg-[#FAFAFA] and #fafafa are one value.
      const found = row.prop === 'class'
        ? tailwind(row.value).filter((set) => set.raw).map((set) => ({ family: set.family, value: literals(PROP_OF[set.family] ?? set.family, set.value).find((literal) => literal.family === set.family)?.value ?? set.value }))
        : literals(row.prop, row.value);
      for (const literal of found) seen(literal.family, literal.value, file, row.line, row.prop === 'class' ? `class:${row.value.split(':').pop().split('-[')[0]}` : row.prop);
    }
    for (const style of textStylesOf(rows)) {
      const key = `${style.size} / ${style.lineHeight ?? '-'} / ${style.weight ?? '-'}`;
      const entry = textStyles.get(key) ?? { size: style.size, lineHeight: style.lineHeight, weight: style.weight, count: 0, names: [], where: [] };
      // A mixin is a definition: its uses are the places that include it.
      if (style.name) entry.names.push(style.name); else entry.count++;
      if (entry.where.length < 5) entry.where.push(`${file}:${style.line}`);
      textStyles.set(key, entry);
    }
    // A class is also in a binding or in a text of the script, so each word of the file that can be a class is a use.
    if (!STYLE_FILE.test(file)) for (const m of body.matchAll(/(?<![\w<\/-])(?:(?:[\w-]+:)+!?-?[a-z][a-z0-9]*(?![\w-])|(?:[\w-]+:)*!?-?[a-z][a-z0-9]*(?:-[\w.]+)+(?:\/\d+)?|\b(?:rounded|shadow)\b(?!-))/g)) useClass(m[0]);
    for (const row of rows) if (row.prop !== 'class') for (const m of row.value.matchAll(USE)) hold(m[1] ?? m[2], row.prop);
    if (STYLE_FILE.test(file)) for (const m of body.matchAll(/@apply\s+([^;}]+)/g)) for (const name of m[1].split(/\s+/)) useClass(name);
    for (const m of body.matchAll(/\btheme\(\s*['"]([\w]+)\.([\w.-]+)['"]/g)) use(classUses, `theme|${m[1]}.${m[2].replace(/\./g, '-')}`);
    for (const point of breakpoints(file, body)) seen('breakpoint', point.value, file, point.line, '@media');
    for (const variable of variables(file, body)) defined.push({ ...variable, file });
    raw.push(...rawRows(layer, file, body, { tailwindProject }));
    for (const m of body.matchAll(USE)) use(uses, m[1] ?? m[2]);
  }

  const byName = new Map(defined.map((variable) => [variable.name, variable]));
  const familyOfDefined = (variable, depth = 0) => {
    const alias = variable.value.match(/^var\(\s*(--[\w-]+)\s*\)$|^([$@][\w-]+)$/);
    const target = alias && byName.get(alias[1] ?? alias[2]);
    return variable.family ?? (target && depth < 5 ? familyOfDefined(target, depth + 1) : familyOfVariable(variable.name, variable.value));
  };
  // A theme entry that only names a variable is that variable under a second name: its classes are uses of the variable.
  const aliasOf = (variable) => (variable.kind === 'tailwind' ? byName.get(variable.value.match(/^var\(\s*(--[\w-]+)\s*\)$/)?.[1]) : undefined);
  const usesOfTheme = (variable) => (classUses.get(variable.key) ?? 0) + (classUses.get(`theme|${variable.name}`) ?? 0);
  for (const variable of defined) {
    if (!aliasOf(variable)) continue;
    uses.set(aliasOf(variable).name, (uses.get(aliasOf(variable).name) ?? 0) + usesOfTheme(variable));
    for (const [prop, n] of Object.entries(props.get(variable.key) ?? {})) for (let i = 0; i < n; i++) hold(aliasOf(variable).name, prop);
  }
  const list = defined.map((variable) => {
    const family = familyOfDefined(variable);
    if (variable.kind === 'tailwind') {
      const own = aliasOf(variable) ? [] : literals(PROP_OF[family] ?? family, variable.value).filter((literal) => literal.family === family);
      for (const literal of own) seen(family, literal.value, variable.file, variable.line);
      return { name: variable.name, kind: variable.kind, value: variable.value, literal: own.length === 1 ? own[0].value : null, family, token: !aliasOf(variable), file: variable.file, line: variable.line, uses: usesOfTheme(variable), props: props.get(variable.key) ?? {} };
    }
    const own = literals(PROP_OF[family] ?? family ?? '', variable.value).filter((literal) => literal.family === family);
    for (const literal of own) seen(family, literal.value, variable.file, variable.line);
    return { name: variable.name, kind: variable.kind, value: variable.value, literal: own.length === 1 ? own[0].value : null, family, token: !layer.layers.tokens.length || layerOf(layer, variable.file).layer === 'tokens', file: variable.file, line: variable.line, uses: uses.get(variable.name) ?? 0, props: props.get(variable.name) ?? {} };
  });

  for (const entry of textStyles.values()) {
    entry.names = [...new Set(entry.names)].sort();
    // `@include type.body`: a module name can stand before the name of the mixin.
    for (const name of entry.names) for (const body of texts.values()) entry.count += [...body.matchAll(new RegExp(`@(?:include|extend)\\s+(?:[\\w-]+\\.)?%?${name}(?![\\w-])`, 'g'))].length;
  }
  return {
    tailwind: tailwindProject,
    textStyles: [...textStyles.values()].sort((a, b) => b.count - a.count || (a.size < b.size ? -1 : 1)),
    families: Object.fromEntries(FAMILIES.map((family) => [family, [...families[family].values()].map((e) => ({ ...e, files: e.files.size })).sort((a, b) => b.count - a.count)])),
    variables: list,
    raw,
    notRead: [...new Set(notRead)].sort(),
  };
}

// A token is a name: a theme that sets it again is not a second token. When the layer names token files, a variable outside them is not a token.
export const tokenCount = (values, family) => new Set(values.variables.filter((variable) => variable.token && variable.family === family).map((variable) => variable.name)).size;

export function valuesLines(values) {
  const counted = FAMILIES.filter((family) => values.families[family].length)
    .map((family) => `${family} ${values.families[family].length} values, ${tokenCount(values, family)} tokens`);
  return [
    `VALUES: ${counted.join('; ') || 'none'}`,
    ...values.notRead.map((file) => `NOT READ: ${file}`),
    `RAW: ${values.raw.length} in ${new Set(values.raw.map((row) => row.file)).size} files`,
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const out = args[0] === '--out' ? args[1] : undefined;
  if (args.length && (!out || args.length !== 2)) {
    console.error('usage: values.mjs [--out <dir>]');
    process.exit(2);
  }
  const root = gitRoot();
  const values = scan(root, layerOrExit(root));
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'values.json'), `${JSON.stringify(values, null, 2)}\n`);
  }
  for (const line of valuesLines(values)) console.log(line);
}
