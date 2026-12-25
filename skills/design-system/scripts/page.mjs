#!/usr/bin/env node
// usage: page.mjs --out <dir>      run in the project
// Writes <dir>/proposal.html from <dir>/proposal.json: one file with no script and no
// request to another host, so the owner can open it from the disk or as an artifact.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAYERS } from './layer.mjs';
import { colourPlace, px } from './lib/scales.mjs';

const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// A value goes into a style only when it is a colour or a length that the script made.
const colour = (value) => (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value) ? value : 'transparent');
const from = (list) => `<span class="from">${esc([].concat(list ?? []).slice(0, 3).join(', '))}</span>`;
const table = (head, rows) => (rows.length ? `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="none">None.</p>');
const swatch = (value) => `<span class="swatch" style="background:${colour(value)}"></span>`;

const CSS = `
:root { color-scheme: light dark; --bg: #ffffff; --fg: #1b1b1f; --muted: #6b6b76; --line: #dcdce2; --card: #f6f6f8; }
@media (prefers-color-scheme: dark) { :root { --bg: #17171a; --fg: #ececf1; --muted: #9a9aa6; --line: #34343c; --card: #202026; } }
* { box-sizing: border-box; }
body { margin: 0; padding: 32px 24px 64px; background: var(--bg); color: var(--fg); font: 15px/1.5 system-ui, sans-serif; }
main { max-width: 1040px; margin: 0 auto; }
h1 { font-size: 26px; margin: 0 0 4px; text-wrap: balance; }
h2 { font-size: 19px; margin: 40px 0 12px; padding-top: 16px; border-top: 1px solid var(--line); }
h3 { font-size: 15px; margin: 24px 0 8px; }
p { margin: 0 0 12px; max-width: 70ch; }
.muted, .from, .none { color: var(--muted); }
.from { font-size: 12px; font-family: ui-monospace, monospace; overflow-wrap: anywhere; }
.counts { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-top: 20px; }
.count { background: var(--card); border-radius: 8px; padding: 12px 14px; }
.count b { display: block; font-size: 24px; font-variant-numeric: tabular-nums; }
.tokens { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
.token { border: 1px solid var(--line); border-radius: 8px; padding: 10px; min-width: 0; }
.token .swatch { display: block; width: 100%; height: 44px; margin-bottom: 8px; }
.swatch { display: inline-block; width: 28px; height: 18px; border-radius: 4px; border: 1px solid var(--line); vertical-align: middle; }
.bar { display: block; height: 10px; max-width: 100%; background: var(--fg); border-radius: 2px; margin-bottom: 8px; }
.name { font-weight: 600; overflow-wrap: anywhere; }
.new { font-size: 11px; border: 1px solid var(--line); border-radius: 99px; padding: 0 6px; margin-left: 4px; color: var(--muted); }
code { font-family: ui-monospace, monospace; font-size: 13px; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; vertical-align: top; padding: 6px 12px 6px 0; border-bottom: 1px solid var(--line); }
th { font-size: 12px; color: var(--muted); font-weight: 600; }
td { font-variant-numeric: tabular-nums; }
`;

export function page(proposal) {
  const c = proposal.counts;
  const counts = [['tokens', c.tokens], ['new tokens', c.newTokens], ['merges', c.merges], ['uses a merge moves', c.usesMoved], ['components', c.components], ['to create', c.created], ['to merge', c.merged], ['to split', c.split]];
  const LENGTH = new Set(['spacing', 'radius', 'font-size', 'line-height', 'breakpoint', 'border-width']);
  const sample = (family, t) => (family === 'font-family' ? `<div style="font-family:${esc(t.value)};font-size:22px">Aa Bb 123</div>` : family === 'font-size' && px(t.value) !== null ? `<div style="font-size:${Math.min(48, px(t.value))}px;line-height:1.1">Aa</div>` : family === 'font-weight' ? `<div style="font-weight:${esc(t.value)};font-size:18px">Aa Bb</div>` : family === 'opacity' ? `<span class="bar" style="width:60px;opacity:${esc(t.value)}"></span>` : '');
  const token = (family, t) => `<div class="token">${family === 'colour' ? swatch(t.value) : LENGTH.has(family) && /[a-z]/.test(t.value) && px(t.value) !== null ? `<span class="bar" style="width:${Math.min(160, Math.max(2, px(t.value)))}px"></span>` : ''}${sample(family, t)}<div class="name">${esc(t.name)}${t.source === 'new' ? '<span class="new">new</span>' : ''}</div><div><code>${esc(t.value)}</code> · ${esc(t.uses)} uses</div>${from(t.from)}</div>`;
  const byPlace = (a, b) => colourPlace(a.value)[0] - colourPlace(b.value)[0] || colourPlace(a.value)[1] - colourPlace(b.value)[1];
  const scales = proposal.scales.filter((one) => one.tokens.length || one.single.length).map((one) => `<h3>${esc(one.family)} · ${one.tokens.length} tokens</h3><div class="tokens">${(one.family === 'colour' ? [...one.tokens].sort(byPlace) : one.tokens).map((t) => token(one.family, t)).join('')}</div>`
    + (one.meaning.length ? `<p class="muted">Roles: ${one.meaning.map((m) => `<code>${esc(m.name)}</code> = ${esc(m.token)}`).join(', ')}</p>` : '')
    + (one.single.length ? `<p class="muted">Used one time, no token: ${one.single.map((s) => `<code>${esc(s.value)}</code>`).join(', ')}</p>` : '')
    + (one.rolesNotAsked ? `<p class="muted">${esc(one.rolesNotAsked)} more tokens have no clear role and got none.</p>` : '')
    + (one.nearNotShown ? `<p class="muted">${esc(one.nearNotShown)} more groups of near values were not asked about.</p>` : '')).join('');
  const show = (family, value) => `${family === 'colour' ? `${swatch(value)} ` : ''}<code>${esc(value)}</code>`;
  const sized = (value) => (px(value) !== null && /[a-z]/.test(value) ? `${px(value)}px` : null);
  const textStyles = table(['Sample', 'Name', 'Size / line height / weight', 'Uses', 'From'], (proposal.textStyles ?? []).map((t) => [`<span style="${sized(t.size) ? `font-size:${Math.min(40, px(t.size))}px;` : ''}${t.lineHeight && sized(t.lineHeight) ? `line-height:${sized(t.lineHeight)};` : ''}${/^\d{3}$/.test(t.weight ?? '') ? `font-weight:${t.weight};` : ''}">The quick brown fox</span>`, `${esc(t.name)}${t.source === 'new' ? '<span class="new">new</span>' : ''}`, `<code>${esc(t.size)} / ${esc(t.lineHeight ?? '–')} / ${esc(t.weight ?? '–')}</code>`, esc(t.uses), from(t.from)]));
  const merges = table(['Family', 'These values', 'Become', 'Uses moved', 'From'], proposal.merges.map((m) => [esc(m.family), m.values.map((v) => `${show(m.family, v.value)} (${esc(v.uses)})${v.source === 'existing' ? ` — the token <code>${esc(v.name)}</code> goes` : ''}`).join('<br>'), `${show(m.family, m.into)} (${esc(m.intoUses)}) <code>${esc(m.intoName)}</code>`, esc(m.uses), from(m.values.flatMap((v) => v.from))]));
  const components = LAYERS.map((layer) => {
    const list = proposal.components.filter((component) => component.layer === layer);
    return `<h3>${esc(layer)} · ${list.length}</h3><div class="scroll">${table(['Component', 'How it was sorted', 'From'], list.map((component) => [esc(component.name), esc(component.layerBy), from(component.from)]))}</div>`;
  }).join('');
  const created = table(['Element with no component', 'Raw uses', 'From'], proposal.created.map((entry) => [`<code>${esc(entry.matcher)}</code>`, esc(entry.uses), from(entry.files)]));
  const merged = table(['Stays', 'Moves to it'], proposal.merged.map((entry) => [`${esc(entry.keep.name)} ${from(entry.keep.file)}`, entry.others.map((other) => `${esc(other.name)} ${from(other.file)}`).join('<br>')]));
  const split = table(['Component', 'Product code it imports', 'From'], proposal.split.map((entry) => [esc(entry.component), entry.imports.map((name) => `<code>${esc(name)}</code>`).join(', '), from(entry.file)]));
  const contracts = table(['Component', 'Variants', 'Required states', 'Inputs to remove', 'From'], proposal.contracts.map((entry) => [esc(entry.component), Object.entries(entry.variants).map(([input, list]) => `<code>${esc(input)}</code>: ${esc(list.join(', '))}${entry.renamed?.[input] ? ` <span class="from">was ${esc(Object.keys(entry.renamed[input]).join(', '))}</span>` : ''}`).join('<br>') || '<span class="none">none</span>', esc(entry.states.join(', ')), esc([...entry.drop, ...entry.untyped].join(', ')) || '<span class="none">none</span>', from(entry.from)]));
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Design system proposal</title><style>${CSS}</style></head>
<body><main>
<h1>Design system proposal</h1>
<p class="muted">${esc(proposal.stack)}${proposal.library ? ` · ${esc(proposal.library)}` : ''}. The values are a copy of the app of today. Only a merge changes a pixel.</p>
<div class="counts">${counts.map(([label, n]) => `<div class="count"><b>${esc(n)}</b>${esc(label)}</div>`).join('')}</div>
<h2>Scales</h2>${scales || '<p class="none">None.</p>'}
<h2>Text styles</h2><div class="scroll">${textStyles}</div>
<h2>Merges</h2><div class="scroll">${merges}</div>
<h2>Components by layer</h2>${components}
<h2>Created, merged and split</h2><h3>Created</h3><div class="scroll">${created}</div><h3>Merged</h3><div class="scroll">${merged}</div><h3>Split</h3><div class="scroll">${split}</div>
<h2>Contracts</h2><div class="scroll">${contracts}</div>
</main></body></html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--out') { console.error('usage: page.mjs --out <dir>'); process.exit(2); }
  const source = join(args[1], 'proposal.json');
  if (!existsSync(source)) { console.error('COULD NOT RUN: no proposal.json — run proposal.mjs build first'); process.exit(1); }
  let proposal;
  try { proposal = JSON.parse(readFileSync(source, 'utf8')); } catch (error) { console.error(`proposal.json: does not parse: ${error.message}`); process.exit(2); }
  writeFileSync(join(args[1], 'proposal.html'), page(proposal));
  console.log(`PAGE: ${join(args[1], 'proposal.html')}`);
}
