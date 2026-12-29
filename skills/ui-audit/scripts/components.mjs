// usage: components.mjs <app-root> [--out <dir>] [--app <name>]
// Lists each raw element in the templates that a base component of the layer replaces.
// The layer names them: "components": [{"use": "ui-button", "replaces": ["button", "[mat-button]"]}].
// Reads .html .vue .svelte .tsx .jsx and inline `template:` strings in .ts and .js. No browser.
// A layer with no "components" takes them from the artifact ds-inventory, when it is fresh:
// no commit and no change since its record in the paths that the inventory says it was made from.
// The file that defines a base component, and the template beside it, are not scanned.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { find } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { flagOf, gitTop, stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';
import { appOf } from './lib/app.mjs';
import { elements, matches, parseMatcher, sourceFiles } from '../../delivery-pipeline/scripts/lib/ui/templates.mjs';

const { rest: args } = appOf(process.argv.slice(2));
const flag = flagOf(args);
const out = flag('--out');
const root = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
const fail = stop;
if (!root || !existsSync(root)) fail('usage: components.mjs <app-root> [--out <dir>] [--app <name>]');

const layerRun = spawnSync(process.execPath, [join(import.meta.dirname, 'layer.mjs'), 'json'], { encoding: 'utf8' });
if (layerRun.status !== 0) fail(layerRun.stderr.trim(), layerRun.status ?? 2);
const STALE = 'COMPONENTS: the inventory of the design system is stale — run its scorecard';
// The record of the inventory with its age for these paths of the repository; null with no record.
const recordFor = (top, paths) => find('ds-inventory', { cwd: top, pathspec: paths });

function fromDesignSystem() {
  const top = gitTop();
  const made = top && find('ds-inventory', { cwd: top });
  if (!made) return [];
  let inventory;
  try { inventory = JSON.parse(readFileSync(made.file, 'utf8')); } catch { console.log(STALE); return []; }
  // The inventory says what it was made from: its age is asked for those paths, not for the whole repository.
  const from = Array.isArray(inventory.madeFrom?.roots) ? inventory.madeFrom : null;
  // The skills write below .delivery-skills at each run: with it in the question the inventory is stale at once.
  const asked = from ? [[...from.roots, ':(exclude).delivery-skills'], ...(from.layer ? [[from.layer]] : [])] : [];
  const records = asked.map((paths) => recordFor(top, paths));
  if (!from || records.some((record) => !record || record.behind !== 0 || record.dirty)) { console.log(STALE); return []; }
  const named = inventory.elements.filter((element) => element.use).map((element) => ({ use: element.use, replaces: element.matcher.split(', ') }));
  const count = (layer) => inventory.components.filter((component) => component.layer === layer).length;
  if (named.length) console.log(`COMPONENTS: from the design system — ${count('base')} base, ${count('patterns')} patterns`);
  return named;
}

const inLayer = JSON.parse(layerRun.stdout).components;
const entries = inLayer.length ? inLayer : fromDesignSystem();
if (!entries.length) fail('COMPONENTS: the layer names no components — add "components" to its settings', 1);

const files = sourceFiles(root);

const text = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stem = (f) => f.replace(/\.[a-z]+$/, '');
const home = new Set();
for (const { use } of entries) {
  const defines = new RegExp(`selector\\s*:\\s*['"\`][^'"\`]*(^|[\\s,\\[])${escape(use)}([\\s,\\]]|$)[^'"\`]*['"\`]|export\\s+(default\\s+)?(function|const|class)\\s+${escape(use)}\\b|customElements\\.define\\(\\s*['"]${escape(use)}['"]`, 'm');
  for (const [file, body] of text) if (!file.endsWith('.html') && defines.test(body)) home.add(stem(file));
}

const matchers = entries.flatMap((entry) => entry.replaces.map((raw) => ({ use: entry.use, ...parseMatcher(raw) })))
  .sort((a, b) => Number(Boolean(b.attr)) - Number(Boolean(a.attr)));

const found = new Map(entries.map((e) => [e.use, { use: e.use, uses: 0, raw: [] }]));
for (const [file, body] of text) {
  const isHome = home.has(stem(file));
  for (const element of elements(file, body)) {
    const used = entries.find((e) => element.tag === e.use || element.attrs.has(e.use));
    if (used) { found.get(used.use).uses++; continue; }
    if (isHome) continue;
    const hit = matchers.find((matcher) => matches(matcher, element));
    if (hit) found.get(hit.use).raw.push({ file: relative(root, file), line: element.line, tag: element.tag, matcher: hit.raw });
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
