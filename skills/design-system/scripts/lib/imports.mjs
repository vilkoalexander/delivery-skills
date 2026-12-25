// The imports of a source file and the file each one names. Text patterns, no compiler.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const IMPORT = /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g;
const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs'];

// A tsconfig permits comments and a comma before a closing bracket.
function looseJson(text) {
  const plain = text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (all, quoted) => quoted ?? '').replace(/,(\s*[}\]])/g, '$1');
  try { return JSON.parse(plain); } catch { return null; }
}

// What one tsconfig gives after the files that it extends: the directory of baseUrl, the paths, and the directory that the paths start from.
function configOf(root, name, seen = new Set()) {
  let found = { baseUrl: null, paths: null, from: null };
  if (seen.has(name) || !existsSync(join(root, name))) return found;
  seen.add(name);
  const body = looseJson(readFileSync(join(root, name), 'utf8')) ?? {};
  const parents = [body.extends ?? []].flat().filter((path) => typeof path === 'string' && path.startsWith('.'));
  for (const path of parents) {
    const parent = configOf(root, normalize(join(dirname(name), path.endsWith('.json') ? path : `${path}.json`)), seen);
    found = { baseUrl: parent.baseUrl ?? found.baseUrl, paths: parent.paths ?? found.paths, from: parent.paths ? parent.from : found.from };
  }
  const own = body.compilerOptions ?? {};
  if (typeof own.baseUrl === 'string') found.baseUrl = normalize(join(dirname(name), own.baseUrl));
  if (own.paths && typeof own.paths === 'object') Object.assign(found, { paths: own.paths, from: dirname(name) });
  return found;
}

const FIRST = ['tsconfig.base.json', 'tsconfig.json'];

// The aliases and the base directories of the tsconfig files of one directory.
function configsIn(root, dir) {
  const names = existsSync(join(root, dir)) && statSync(join(root, dir)).isDirectory() ? readdirSync(join(root, dir)).filter((name) => /^tsconfig(\..+)?\.json$/.test(name)).sort() : [];
  const configs = [...FIRST.filter((name) => names.includes(name)), ...names.filter((name) => !FIRST.includes(name))].map((name) => configOf(root, normalize(join(dir, name))));
  return {
    aliases: configs.flatMap((config) => Object.entries(config.paths ?? {}).map(([key, targets]) => ({ prefix: key.replace(/\*$/, ''), wild: key.endsWith('*'), target: join(config.baseUrl ?? config.from, String(targets[0] ?? '')) }))),
    bases: [...new Set(configs.map((config) => config.baseUrl).filter((base) => base !== null))],
  };
}

const above = (dir) => (dirname(dir) === dir ? [dir] : [dir, ...above(dirname(dir))]);

// resolver(from, specifier): the file, relative to the root, or null for a package. The tsconfig files of the nearest directory above `from` come first.
export function resolverFor(root) {
  const known = new Map();
  const configs = (dir) => known.get(dir) ?? known.set(dir, configsIn(root, dir)).get(dir);
  const isFile = (file) => existsSync(join(root, file)) && statSync(join(root, file)).isFile();
  const file = (base) => [base, ...EXTENSIONS.map((ext) => base + ext), ...EXTENSIONS.map((ext) => join(base, `index${ext}`))].find(isFile) ?? null;
  return (from, specifier) => {
    if (specifier.startsWith('.')) return file(normalize(join(dirname(from), specifier)));
    for (const { aliases, bases } of above(dirname(from)).map(configs)) {
      for (const alias of aliases) {
        if (alias.wild ? specifier.startsWith(alias.prefix) : specifier === alias.prefix) {
          const found = file(normalize(alias.wild ? alias.target.replace(/\*$/, specifier.slice(alias.prefix.length)) : alias.target));
          if (found) return found;
        }
      }
      for (const base of bases) {
        const found = file(normalize(join(base, specifier)));
        if (found) return found;
      }
    }
    return null;
  };
}

export function importsOf(file, body, resolver) {
  return [...body.matchAll(IMPORT)].map((m) => {
    const specifier = m[1] ?? m[2] ?? m[3];
    return { specifier, path: resolver(file, specifier), line: body.slice(0, m.index).split('\n').length };
  });
}

const NAMED = /import\s+(?:type\s+)?([^'"`;]*?)\s+from\s*['"]([^'"]+)['"]/g;

// The local name of each thing that the file imports, with the file that has it.
export function namedImports(file, body, resolver) {
  const found = new Map();
  for (const [, clause, specifier] of body.matchAll(NAMED)) {
    const names = clause.replace(/[{}]/g, ',').split(',').map((part) => part.trim().split(/\s+as\s+/).at(-1).replace(/^type\s+/, '')).filter((name) => /^[\w$]+$/.test(name));
    for (const name of names) found.set(name, resolver(file, specifier));
  }
  return found;
}
