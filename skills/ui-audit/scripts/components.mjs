// usage: components.mjs <app-root> [--out <dir>]
// Lists each raw element in the templates that a base component of the layer replaces.
// The layer names them: "components": [{"use": "ui-button", "replaces": ["button", "[mat-button]"]}].
// Reads .html .vue .svelte .tsx .jsx and inline `template:` strings in .ts and .js. No browser.
// The file that defines a base component, and the template beside it, are not scanned.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MATCHER } from './layer.mjs';

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const out = flag('--out');
const root = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
const fail = (message, code = 2) => { console.error(message); process.exit(code); };
if (!root || !existsSync(root)) fail('usage: components.mjs <app-root> [--out <dir>]');

const layerRun = spawnSync(process.execPath, [join(import.meta.dirname, 'layer.mjs'), 'json'], { encoding: 'utf8' });
if (layerRun.status !== 0) fail(layerRun.stderr.trim(), layerRun.status ?? 2);
const entries = JSON.parse(layerRun.stdout).components;
if (!entries.length) fail('COMPONENTS: the layer names no components — add "components" to its settings', 1);

const SKIP_DIR = new Set(['node_modules', 'dist', 'build', 'coverage', 'out', '.git', '.angular', '.next', '.nx', '.cache']);
const WHOLE = /\.(html|vue|svelte|tsx|jsx)$/;
const SCRIPT = /\.(ts|js|mjs)$/;
const NOT_SOURCE = /\.(spec|test|stories|d)\.[a-z]+$/;
const files = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) { if (!SKIP_DIR.has(entry.name)) walk(join(dir, entry.name)); } else if ((WHOLE.test(entry.name) || SCRIPT.test(entry.name)) && !NOT_SOURCE.test(entry.name)) files.push(join(dir, entry.name));
  }
};
walk(root);

const text = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stem = (f) => f.replace(/\.[a-z]+$/, '');
const home = new Set();
for (const { use } of entries) {
  const defines = new RegExp(`selector\\s*:\\s*['"\`][^'"\`]*(^|[\\s,\\[])${escape(use)}([\\s,\\]]|$)[^'"\`]*['"\`]|export\\s+(default\\s+)?(function|const|class)\\s+${escape(use)}\\b|customElements\\.define\\(\\s*['"]${escape(use)}['"]`, 'm');
  for (const [file, body] of text) if (!file.endsWith('.html') && defines.test(body)) home.add(stem(file));
}

const matchers = entries.flatMap((entry) => entry.replaces.map((raw) => {
  const [, tag, , attr, , value] = raw.match(MATCHER);
  return { use: entry.use, raw, tag, attr, value };
})).sort((a, b) => Number(Boolean(b.attr)) - Number(Boolean(a.attr)));

const TAG = /<([A-Za-z][\w.-]*)((?:\s+(?:[^<>"'{}]|"[^"]*"|'[^']*'|\{[^{}]*\})*)?)\/?>/g;
const ATTR = /[@:#[(*]*([\w.:-]+)[\])]*(?:\s*=\s*("[^"]*"|'[^']*'|\{[^{}]*\}|[^\s>]+))?/g;
const segments = (file, body) => (WHOLE.test(file) ? [[0, body]] : [...body.matchAll(/template\s*:\s*`([\s\S]*?)`/g)].map((m) => [m.index + m[0].indexOf('`') + 1, m[1]]));

const found = new Map(entries.map((e) => [e.use, { use: e.use, uses: 0, raw: [] }]));
for (const [file, body] of text) {
  const isHome = home.has(stem(file));
  for (const [offset, part] of segments(file, body)) {
    for (const m of part.matchAll(TAG)) {
      const tag = m[1];
      const attrs = new Map([...m[2].matchAll(ATTR)].map((a) => [a[1], (a[2] ?? '').replace(/^["'{]|["'}]$/g, '')]));
      const used = entries.find((e) => tag === e.use || attrs.has(e.use));
      if (used) { found.get(used.use).uses++; continue; }
      if (isHome) continue;
      const hit = matchers.find((x) => (!x.tag || x.tag === tag) && (!x.attr || (attrs.has(x.attr) && (x.value === undefined || attrs.get(x.attr) === x.value))));
      if (hit) found.get(hit.use).raw.push({ file: relative(root, file), line: body.slice(0, offset + m.index).split('\n').length, tag, matcher: hit.raw });
    }
  }
}

const components = [...found.values()];
if (out) writeFileSync(join(out, 'components.json'), `${JSON.stringify({ root, components }, null, 2)}\n`);
console.log(`COMPONENTS: ${components.map((c) => `${c.use} ${c.uses} uses, ${c.raw.length} raw`).join('; ')}`);
const limit = out ? 10 : Infinity;
for (const c of components) {
  for (const r of c.raw.slice(0, limit)) console.log(`RAW ${c.use}: ${r.file}:${r.line} <${r.tag}> (${r.matcher})`);
  if (c.raw.length > limit) console.log(`RAW ${c.use}: ${c.raw.length - limit} more in components.json`);
}
