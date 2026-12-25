#!/usr/bin/env node
// UI candidates from source (routes, dialogs, tabs, forms, tables, filters, paginators, menus)
// for building .delivery-skills/ui-map.json. A list, never a proof of completeness.
//
// Usage: node surface.mjs <app-root>
//        node surface.mjs --diff <ui-map.json> <app-root>
//   Needs ast-grep: AST_GREP=<path>, else ast-grep on PATH.
//   SURFACE_LIMIT=<n> caps the rows printed (default 400).
// Limits: JSX <Route> is not joined across files; Angular inline template: strings are not scanned;
// route arrays are found only when typed Routes/Route[]/RouteObject[] or passed straight to the router call.
// .ts is parsed as Tsx, so an angle-bracket cast like <A<B>>x can hide later matches in the same file.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';

const kinds = ['DIALOG', 'TAB', 'FORM', 'TABLE', 'FILTER', 'PAGINATOR', 'MENU'];
const skipped = ['**/*.spec.*', '**/*.test.*', '**/*.stories.*', '**/*.cy.*', '**/*.d.ts', '**/node_modules/**', '**/dist/**', '**/coverage/**', '**/.angular/**', '**/.nx/**'];
const limit = Number(process.env.SURFACE_LIMIT || 400);
const fail = (message, code = 1) => stop(message, code);

const args = process.argv.slice(2);
const mapFile = args[0] === '--diff' ? path.resolve(args[1] ?? '') : null;
const root = mapFile ? args[2] : args[0];
if (!root || !fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) fail('usage: surface.mjs [--diff <ui-map.json>] <app-root>', 2);
if (mapFile && !fs.existsSync(mapFile)) fail(`SURFACE: map not found: ${mapFile}`, 2);
process.chdir(root);

const config = path.join(import.meta.dirname, 'sgconfig.yml');
const run = spawnSync(process.env.AST_GREP || 'ast-grep', ['scan', '--config', config, '--json=stream', '--inspect', 'entity', ...skipped.flatMap((g) => ['--globs', `!${g}`]), '.'], { encoding: 'utf8', maxBuffer: 1 << 30 });
if (run.error?.code === 'ENOENT') fail('SURFACE: ast-grep not found — npm i -g @ast-grep/cli');
const denied = /(?:file\||ERROR: )([^|\n]+?): (?:skipped=permissionDenied|Permission denied)/.exec(run.stderr ?? '');
if (denied) fail(`SURFACE: could not read ${path.resolve(denied[1])}`);
const error = run.error?.message || run.stderr.split('\n').find((l) => l.startsWith('ERROR: ')) || (run.status && `exit ${run.status}`);
if (error) fail(`SURFACE: ast-grep failed: ${error}`);
const matches = run.stdout.split('\n').filter(Boolean).map((l) => {
  const m = JSON.parse(l);
  return { ...m, vars: m.metaVariables.single, lit: m.metaVariables.transformed?.LIT };
}).sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.range.byteOffset.start - b.range.byteOffset.start));
const lineOf = (node) => node.range.start.line + 1;

function readJsonc(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (all, str) => str || '').replace(/,(\s*[}\]])/g, '$1'));
  } catch { return {}; }
}

function aliasTargets(from, spec) {
  let dir = path.resolve(path.dirname(from));
  for (; !fs.existsSync(path.join(dir, 'tsconfig.json')); dir = path.dirname(dir)) if (dir === path.dirname(dir)) return [];
  let file = path.join(dir, 'tsconfig.json'), paths, pathsDir, baseUrl;
  for (let i = 0; file && i < 10; i++) {
    const json = readJsonc(file), options = json.compilerOptions ?? {}, d = path.dirname(file);
    if (!paths && options.paths) [paths, pathsDir] = [options.paths, d];
    if (!baseUrl && options.baseUrl) baseUrl = path.resolve(d, options.baseUrl);
    file = json.extends?.startsWith?.('.') ? path.resolve(d, json.extends.replace(/(\.json)?$/, '.json')) : null;
  }
  return Object.entries(paths ?? {}).flatMap(([key, targets]) => {
    const [pre, post] = key.split('*');
    const hit = post === undefined ? (spec === key ? '' : null)
      : spec.length >= key.length - 1 && spec.startsWith(pre) && spec.endsWith(post) ? spec.slice(pre.length, spec.length - post.length) : null;
    return hit === null ? [] : targets.map((t) => path.resolve(baseUrl ?? pathsDir, t.replace('*', hit)));
  });
}

function resolve(from, spec) {
  if (!spec) return null;
  const bases = spec.startsWith('.') ? [path.resolve(path.dirname(from), spec)] : aliasTargets(from, spec);
  const ends = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx'];
  const found = bases.flatMap((b) => ends.map((e) => b + e)).find((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile());
  return found ? path.relative('.', found) : null;
}

function routeRows() {
  const routes = matches.filter((m) => m.ruleId === 'route');
  const nodes = new Map(), roots = new Map(), byImports = new Map();
  const id = (file, node) => `${file}@${node.range.byteOffset.start}`;
  for (const m of routes.filter((r) => !r.vars.KEY && !r.vars.STR)) {
    const n = { file: m.file, at: lineOf(m), path: '', kids: [] };
    nodes.set(id(m.file, m), n);
    const up = m.vars.UP && nodes.get(id(m.file, m.vars.UP));
    if (up) up.kids.push(n);
    else roots.set(m.file, [...(roots.get(m.file) || []), n]);
  }
  for (const m of routes.filter((r) => r.vars.KEY)) {
    const n = nodes.get(id(m.file, m.vars.OBJ)), key = m.vars.KEY.text;
    if (key === 'path') Object.assign(n, { path: m.vars.STR ? m.lit : '?', at: lineOf(m) });
    else if (key === 'redirectTo') n.redirect = true;
    else if (key === 'loadChildren') Object.assign(n, { lazy: true, spec: m.vars.STR ? m.lit : null });
    else n.comp = true;
  }
  for (const m of routes.filter((r) => !r.vars.KEY && r.vars.STR && !roots.has(r.file))) {
    const dep = resolve(m.file, m.lit);
    if (roots.has(dep)) byImports.set(m.file, [...(byImports.get(m.file) || []), dep]);
  }
  const reachable = (f) => (roots.has(f) ? [f] : byImports.get(f) || []);
  const lazyTargets = new Set();
  for (const n of nodes.values()) {
    if (n.lazy) n.target = resolve(n.file, n.spec);
    if (n.target) reachable(n.target).forEach((r) => lazyTargets.add(r));
  }
  const join = (prefix, p) => (p.startsWith('/') ? p.replace(/\/+$/, '') || '/' : `/${[prefix, p].join('/').split('/').filter(Boolean).join('/')}`);
  const out = [];
  const emit = (n, full, note = '') => out.push(`ROUTE\t${n.file}:${n.at}\t${full}${note}`);
  const walk = (list, prefix, stack) => {
    for (const n of list) {
      const full = join(prefix, n.path);
      if (!n.lazy) {
        walk(n.kids, full, stack);
        if (n.comp || (!n.kids.length && !n.redirect)) emit(n, full);
      } else if (!n.spec) emit(n, full, ' (lazy target not named)');
      else if (!n.target) emit(n, full, ` (lazy target not found: ${n.spec})`);
      else if (!reachable(n.target).length) emit(n, full, ` (lazy target has no route array: ${n.spec})`);
      else {
        for (const r of reachable(n.target)) if (!stack.includes(r)) walk(roots.get(r), full, [...stack, r]);
        if (n.comp) emit(n, full);
      }
    }
  };
  for (const [file, top] of roots) if (!lazyTargets.has(file)) walk(top, '', [file]);
  return [...new Set(out)];
}

const stacks = matches.filter((m) => m.ruleId === 'stack');
const stack = stacks.some((m) => m.text.includes('@angular/')) ? 'angular' : stacks.length ? 'react-router' : 'unknown';
const rows = stack === 'unknown' ? [] : routeRows().concat(matches
  .map((m) => ({ kind: m.ruleId.split('-')[0].toUpperCase(), m }))
  .filter(({ kind }) => kinds.includes(kind))
  .sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind))
  .map(({ kind, m }) => `${kind}\t${m.file}:${lineOf(m.vars.OPEN ?? m)}\t${m.message || m.vars.D.text}`));

function print(lines) {
  lines.slice(0, limit).forEach((l) => console.log(l));
  if (lines.length > limit) console.log(`  … +${lines.length - limit} more rows (raise SURFACE_LIMIT=${lines.length} to see them)`);
}

function diff() {
  let map;
  try { map = JSON.parse(fs.readFileSync(mapFile, 'utf8')); } catch { fail(`SURFACE: cannot read map ${mapFile}`); }
  const strings = new Set(), components = [], covered = new Map();
  (function walk(v, key) {
    if (typeof v === 'string') { strings.add(v); if (key === 'component') components.push(v); }
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, Array.isArray(v) ? key : k);
  })(map, '');
  const stem = (f) => f.replace(/\.[^./]+$/, '');
  for (const screen of map.screens || []) {
    for (const d of (screen.states || []).flatMap((s) => s.surface || [])) {
      covered.set(d, [...(covered.get(d) || []), screen.component && stem(screen.component)]);
    }
  }
  const out = rows.filter((line) => {
    const [kind, loc, det] = line.split('\t');
    const file = loc.replace(/:\d+$/, '');
    if (kind === 'ROUTE') return !strings.has(det.replace(/ \(lazy target[^)]*\)$/, ''));
    return !(covered.get(det) || []).some((c) => c === stem(file) || c === file);
  }).map((l) => `NEW\t${l}`).concat(components.filter((c) => !fs.existsSync(c)).map((c) => `GONE\t${c}`));
  print(out);
  console.log(`SURFACE DIFF: ${out.filter((l) => l.startsWith('NEW')).length} new, ${out.filter((l) => l.startsWith('GONE')).length} gone`);
}

console.log('mode: ast-grep');
console.log(`stack: ${stack}`);
if (stack === 'unknown') console.log('SURFACE: no extractor for this stack — build the map from code');
if (mapFile) diff();
else if (stack !== 'unknown') {
  print(rows);
  console.log(`SURFACE: ${rows.length} candidates — a list, not a proof of completeness`);
}
