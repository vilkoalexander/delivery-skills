// Reads the templates of a project for the skills that count elements: which files are
// source, which elements a template holds, and whether an element fits a matcher of a layer
// (tag, [attribute] or tag[attribute=value]). Text patterns, no parser, no browser.
import { readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

export const MATCHER = /^([A-Za-z][\w-]*)?(\[([\w.:-]+)(=([^\]]*))?\])?$/;
export const SKIP_DIR = new Set(['node_modules', 'dist', 'build', 'coverage', 'out', '.git', '.angular', '.next', '.nx', '.cache', '.turbo', '.svelte-kit', '.output', 'storybook-static', 'vendor', 'target']);
const WHOLE = /\.(html|vue|svelte|tsx|jsx)$/;
const SCRIPT = /\.(ts|js|mjs)$/;
const NOT_SOURCE = /\.(spec|test|stories|d)\.[a-z]+$/;
// A JSX value in braces can hold braces: a style object, a handler with a body.
const BRACES = String.raw`\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}`;
const TAG = new RegExp(String.raw`<([A-Za-z][\w.-]*)((?:\s+(?:[^<>"'{}]|"[^"]*"|'[^']*'|${BRACES})*)?)\/?>`, 'g');
const ATTR = new RegExp(String.raw`[@:#[(*]*([\w.:-]+)[\])]*(?:\s*=\s*("[^"]*"|'[^']*'|${BRACES}|[^\s>]+))?`, 'g');

export function parseMatcher(raw) {
  const found = raw.match(MATCHER);
  if (!found || (!found[1] && !found[3])) return null;
  return { raw, tag: found[1], attr: found[3], value: found[5] };
}

export function walkFiles(root, wanted) {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) { if (!SKIP_DIR.has(entry.name)) walk(join(dir, entry.name)); } else if (wanted(entry.name)) files.push(join(dir, entry.name));
    }
  };
  // A root of a layer can be one file.
  if (statSync(root).isFile()) return wanted(basename(root)) ? [root] : [];
  walk(root);
  return files;
}

export const isSourceName = (name) => (WHOLE.test(name) || SCRIPT.test(name)) && !NOT_SOURCE.test(name);

export const sourceFiles = (root) => walkFiles(root, isSourceName);

export const isWholeTemplate = (file) => WHOLE.test(file);

const segments = (file, body) => (WHOLE.test(file) ? [[0, body]] : [...body.matchAll(/template\s*:\s*`([\s\S]*?)`/g)].map((m) => [m.index + m[0].indexOf('`') + 1, m[1]]));

export function elements(file, body) {
  const found = [];
  for (const [offset, part] of segments(file, body)) {
    for (const m of part.matchAll(TAG)) {
      const attrs = new Map([...m[2].matchAll(ATTR)].map((a) => [a[1], (a[2] ?? '').replace(/^["'{]|["'}]$/g, '')]));
      found.push({ tag: m[1], attrs, line: body.slice(0, offset + m.index).split('\n').length });
    }
  }
  return found;
}

export const matches = (matcher, element) => (!matcher.tag || matcher.tag === element.tag)
  && (!matcher.attr || (element.attrs.has(matcher.attr) && (matcher.value === undefined || element.attrs.get(matcher.attr) === matcher.value)));
