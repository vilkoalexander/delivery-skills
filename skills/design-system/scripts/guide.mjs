#!/usr/bin/env node
// usage: guide.mjs --out <dir>      run in the project, after scorecard.mjs
// Writes <dir>/guide.html: why each step of the skill exists, with pictures made from the
// values and components of this repository. The text is guide/lessons.json. The guide is
// optional: no other script reads it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAYERS } from './layer.mjs';
import { colourPlace, mainRole, px, scale } from './lib/scales.mjs';

const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const colour = (value) => (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value) ? value : 'transparent');
const code = (text) => esc(text).replace(/`([^`]+)`/g, '<code>$1</code>');
const none = (text) => `<p class="none">${esc(text)}</p>`;
const share = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

const CSS = `
:root { color-scheme: light dark; --bg: #ffffff; --fg: #1b1b1f; --muted: #6b6b76; --line: #dcdce2; --card: #f6f6f8; --mark: #2f6fde; }
@media (prefers-color-scheme: dark) { :root { --bg: #17171a; --fg: #ececf1; --muted: #9a9aa6; --line: #34343c; --card: #202026; --mark: #7aa7ff; } }
* { box-sizing: border-box; }
body { margin: 0; padding: 32px 24px 64px; background: var(--bg); color: var(--fg); font: 16px/1.55 system-ui, sans-serif; }
main { max-width: 860px; margin: 0 auto; }
h1 { font-size: 28px; margin: 0 0 4px; text-wrap: balance; }
h2 { font-size: 21px; margin: 0 0 8px; text-wrap: balance; }
section { margin-top: 40px; padding-top: 24px; border-top: 1px solid var(--line); }
p { margin: 0 0 12px; max-width: 68ch; }
.stage { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; }
.picture { background: var(--card); border-radius: 10px; padding: 16px; margin: 16px 0; overflow-x: auto; }
.caption, .none, .muted { color: var(--muted); font-size: 13px; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 0; font-size: 15px; }
dt { color: var(--muted); }
dd { margin: 0; }
code { font-family: ui-monospace, monospace; font-size: 0.88em; }
.pairs { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }
.pair { display: flex; height: 56px; border-radius: 6px; overflow: hidden; border: 1px solid var(--line); }
.pair span { flex: 1; }
.row { display: flex; align-items: flex-end; gap: 6px; flex-wrap: wrap; margin-bottom: 6px; }
.gap { display: inline-block; height: 28px; background: var(--mark); border-radius: 2px; min-width: 1px; }
.type { display: flex; align-items: baseline; gap: 14px; flex-wrap: wrap; }
.type span { white-space: nowrap; }
.layers { display: grid; gap: 6px; margin-bottom: 12px; }
.layer { display: grid; grid-template-columns: 150px 1fr; align-items: center; gap: 12px; }
.layer b { font-weight: 600; }
.fill { display: block; height: 22px; background: var(--mark); border-radius: 3px; min-width: 2px; }
.meter { display: grid; grid-template-columns: minmax(120px, 220px) 1fr 48px; align-items: center; gap: 12px; margin-bottom: 6px; font-size: 14px; }
.track { height: 14px; border: 1px solid var(--line); border-radius: 3px; overflow: hidden; }
.track i { display: block; height: 100%; background: var(--mark); }
table { border-collapse: collapse; font-size: 13px; }
th, td { padding: 4px 10px 4px 0; text-align: left; white-space: nowrap; }
th { color: var(--muted); font-weight: 600; }
.yes { color: var(--mark); font-weight: 700; }
.swatches { display: flex; flex-wrap: wrap; gap: 4px; }
.swatches span { width: 26px; height: 26px; border-radius: 4px; border: 1px solid var(--line); }
`;

function pictures({ values, inventory, scorecard, layer }) {
  const scaleOf = (family) => scale(family, values.families[family] ?? [], values.variables);
  const all = (family) => { const made = scaleOf(family); return [...made.tokens, ...made.single]; };
  const colours = scaleOf('colour');
  const sized = (family) => all(family).filter((t) => px(t.value) !== null && /[a-z]/.test(t.value)).sort((a, b) => px(a.value) - px(b.value));
  const line = (system, id) => system.find((entry) => entry.id === id);

  return {
    layers: () => {
      const counts = LAYERS.map((name) => [name, name === 'tokens' ? values.variables.filter((v) => v.token).length : inventory.components.filter((c) => c.layer === name).length]);
      const most = Math.max(1, ...counts.map(([, n]) => n));
      const unsorted = inventory.components.filter((c) => !LAYERS.includes(c.layer)).length;
      return `<div class="layers">${counts.map(([name, n]) => `<div class="layer"><span><b>${esc(name)}</b> · ${n}</span><span class="fill" style="width:${share(n, most)}%"></span></div>`).join('')}</div>
<p class="caption">Your repository today: tokens, then components in each layer. A layer may import only the layers above it in this list.${unsorted ? ` ${unsorted} components are in no layer yet.` : ''} Imports against the direction: ${esc(line(scorecard.system, 'direction')?.detail || '0')}.</p>`;
    },
    'one-value': () => {
      const pairs = colours.near.slice(0, 9);
      if (!pairs.length) return none('Your code has no two colours that are near each other. This problem is not in your repository.');
      return `<div class="pairs">${pairs.map((group) => `<div><div class="pair">${group.values.map((v) => `<span style="background:${colour(v.value)}"></span>`).join('')}</div><span class="caption">${group.values.map((v) => `<code>${esc(v.value)}</code> ${esc(v.uses)}×`).join(' · ')}</span></div>`).join('')}</div>
<p class="caption">${colours.near.length} groups of near colours in your code. All colours: ${all('colour').length}, of them tokens today: ${values.variables.filter((v) => v.token && v.family === 'colour').length}.</p>`;
    },
    scale: () => {
      const gaps = sized('spacing').filter((t) => px(t.value) > 0 && px(t.value) <= 96);
      if (!gaps.length) return none('No gap with a fixed size was found.');
      const steps = [4, 8, 12, 16, 24, 32, 48, 64];
      const bars = (list) => `<div class="row">${list.map((n) => `<span class="gap" style="width:${n}px" title="${n}px"></span>`).join('')}</div>`;
      return `${bars(gaps.map((t) => px(t.value)))}<p class="caption">Your code: ${gaps.length} different gaps up to 96 px (${esc(gaps.map((t) => px(t.value)).join(', '))}).</p>
${bars(steps)}<p class="caption">An example of a scale: ${steps.length} steps (${steps.join(', ')}). It is an example, not the proposal: the proposal keeps your values.</p>`;
    },
    type: () => {
      const sizes = sized('font-size').filter((t) => px(t.value) <= 72);
      const families = all('font-family');
      const text = sizes.length ? `<div class="type">${sizes.map((t) => `<span style="font-size:${px(t.value)}px;line-height:1.1" title="${esc(t.value)}">Aa</span>`).join('')}</div><p class="caption">Your ${sizes.length} font sizes: ${esc(sizes.map((t) => t.value).join(', '))}.</p>` : none('No font size with a fixed size was found.');
      const stacks = families.length ? `<table><thead><tr><th>Font stack in your code</th><th>Uses</th><th>Sample</th></tr></thead><tbody>${families.map((t) => `<tr><td><code>${esc(t.value)}</code></td><td>${esc(t.uses)}</td><td style="font-family:${esc(t.value)};font-size:18px">Hamburgefonstiv 123</td></tr>`).join('')}</tbody></table>` : '';
      return text + stacks;
    },
    roles: () => {
      const tokens = [...colours.tokens].sort((a, b) => colourPlace(a.value)[0] - colourPlace(b.value)[0] || colourPlace(a.value)[1] - colourPlace(b.value)[1]);
      if (!tokens.length) return none('No colour is used more than one time.');
      const group = (role, label) => { const list = tokens.filter((t) => (mainRole('colour', t) ?? 'none') === role); return list.length ? `<tr><th>${esc(label)} · ${list.length}</th><td><div class="swatches">${list.map((t) => `<span style="background:${colour(t.value)}" title="${esc(t.name)} ${esc(t.value)}"></span>`).join('')}</div></td></tr>` : ''; };
      return `<table><tbody>${group('text', 'text')}${group('surface', 'surface')}${group('border', 'border')}${group('none', 'no clear job')}</tbody></table>
<p class="caption">Your colours, sorted by the job that most of their uses have. A colour in the last row is used for more than one job.</p>`;
    },
    usage: () => {
      const rows = inventory.elements.filter((entry) => entry.use).map((entry) => ({ name: entry.use, uses: entry.uses, raw: entry.raw.length })).filter((row) => row.uses + row.raw > 0);
      if (!rows.length) return none(`The layer file names no component that replaces an element yet, so there is nothing to count. Raw elements found: ${inventory.elements.reduce((n, entry) => n + entry.raw.length, 0)}.`);
      return rows.map((row) => `<div class="meter"><code>${esc(row.name)}</code><span class="track"><i style="width:${share(row.uses, row.uses + row.raw)}%"></i></span><span>${share(row.uses, row.uses + row.raw)}%</span></div>`).join('')
        + `<p class="caption">Filled: places that use the component. Empty: places that write the raw element (${rows.reduce((n, row) => n + row.raw, 0)} in total).</p>`;
    },
    states: () => {
      const scored = inventory.components.filter((c) => ['base', 'patterns'].includes(c.layer));
      if (!scored.length) return none('No component is in the base or the patterns layer yet.');
      const states = [...new Set(scored.flatMap((c) => layer.states.components?.[c.name] ?? layer.states[c.layer] ?? []))];
      const has = (component, state) => (component.stories?.names ?? []).some((name) => name.toLowerCase().includes(state.toLowerCase()));
      const shown = scored.slice(0, 16);
      return `<table><thead><tr><th>Component</th><th>Stories</th>${states.map((s) => `<th>${esc(s)}</th>`).join('')}</tr></thead><tbody>${shown.map((c) => `<tr><td>${esc(c.name)}</td><td>${c.stories?.names.length ?? 0}</td>${states.map((s) => `<td class="${has(c, s) ? 'yes' : 'muted'}">${has(c, s) ? '●' : '○'}</td>`).join('')}</tr>`).join('')}</tbody></table>
<p class="caption">${scored.filter((c) => c.stories).length} of ${scored.length} base components and patterns have a story.${scored.length > shown.length ? ` The first ${shown.length} are shown.` : ''} A filled dot is a state that somebody can look at.</p>`;
    },
    contract: () => {
      const failing = scorecard.components.map((c) => ({ name: c.name, line: c.lines.find((l) => l.id === 'no-passthrough') })).filter((c) => c.line?.status === 'fail');
      const outside = line(scorecard.system, 'conformance');
      return `<dl><dt>Components with an input that reaches the inside</dt><dd>${failing.length ? failing.slice(0, 8).map((c) => `<code>${esc(c.name)}</code> (${esc(c.line.detail)})`).join(', ') : 'none'}</dd>
<dt>Places that change a component from outside</dt><dd>${esc((outside?.detail ?? '').split(':')[0] || '0')}</dd></dl>`;
    },
    'copy-first': () => {
      const near = Object.keys(values.families).reduce((n, family) => n + scaleOf(family).near.length, 0);
      return `<dl><dt>Values the proposal keeps as they are</dt><dd>${Object.keys(values.families).reduce((n, family) => n + scaleOf(family).tokens.length, 0)}</dd><dt>Groups of near values you are asked about</dt><dd>${near}</dd><dt>Pixels that change without your answer</dt><dd>0</dd></dl>`;
    },
  };
}

export function guide(data, lessons) {
  const draw = pictures(data);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Design system guide</title><style>${CSS}</style></head>
<body><main>
<h1>Why a design system, shown on your own code</h1>
<p class="muted">Each part gives one principle, a picture made from this repository, what the skill does about it, and what you decide.</p>
${lessons.map((lesson) => `<section id="${esc(lesson.id)}"><div class="stage">${esc(lesson.stage)}</div><h2>${esc(lesson.title)}</h2><p>${code(lesson.why)}</p><div class="picture">${draw[lesson.id]?.() ?? none('No picture.')}</div><dl><dt>The skill</dt><dd>${code(lesson.how)}</dd><dt>You</dt><dd>${code(lesson.decide)}</dd></dl></section>`).join('\n')}
</main></body></html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--out') { console.error('usage: guide.mjs --out <dir>'); process.exit(2); }
  const read = (name) => {
    const file = join(args[1], name);
    if (!existsSync(file)) { console.error(`COULD NOT RUN: no ${name} — run scorecard.mjs first`); process.exit(1); }
    try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) { console.error(`${name}: does not parse: ${error.message}`); process.exit(2); }
  };
  const { gitRoot, layerOrExit } = await import('./layer.mjs');
  const data = { values: read('values.json'), inventory: read('inventory.json'), scorecard: read('scorecard.json'), layer: layerOrExit(gitRoot()) };
  const lessons = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../guide/lessons.json'), 'utf8'));
  writeFileSync(join(args[1], 'guide.html'), guide(data, lessons));
  console.log(`GUIDE: ${lessons.length} parts — ${join(args[1], 'guide.html')}`);
}
