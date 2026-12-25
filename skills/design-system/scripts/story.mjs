#!/usr/bin/env node
// usage: story.mjs --out <dir> [--capture <dir>] [--screens <n>]      run in the project, after proposal.mjs draft
// Writes <dir>/story.html: real screens of the app, from the capture of ui-audit, with a
// marker on each element that shows a principle of the guide. The markers come from the
// near values of the draft and from the elements of the inventory; the answers in
// decisions.json give the "after" of a merge. The page needs no host and no running app.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitRoot } from './layer.mjs';
import { px } from './lib/scales.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// The parts of the guide that a screen can show, in the order of the story.
const STEPS = [
  { id: 'scale', family: 'spacing', label: 'Gaps' },
  { id: 'one-value', family: 'colour', label: 'Colours' },
  { id: 'type', family: 'font-size', label: 'Type' },
  { id: 'usage', family: null, label: 'Components' },
];
const MAX_MARKS = 6;

// Each value of a near group, as the browser reports it, with the value that the group keeps.
export function nearBy(draft, decisions = []) {
  const choice = new Map(decisions.map((row) => [row.id, row]));
  const out = {};
  for (const one of draft.scales) {
    const form = (value) => (one.family === 'colour' ? value : px(value) === null ? null : `${px(value)}px`);
    const map = {};
    for (const group of one.near) {
      const keep = form(group.keep);
      if (!keep) continue;
      for (const entry of group.values) {
        const value = form(entry.value);
        if (value && value !== keep) map[value] = { keep, uses: entry.uses, keepUses: group.values.find((v) => v.value === group.keep)?.uses ?? 0, choice: choice.get(group.id)?.choice ?? null, reason: choice.get(group.id)?.reason ?? '' };
      }
    }
    out[one.family] = map;
  }
  return out;
}

// Runs in the page. It reads only computed styles, so it works on a copy of any screen.
const CLIENT = String.raw`
const data = JSON.parse(document.getElementById('data').textContent);
const frame = document.getElementById('screen');
let screen = 0, step = 0, after = false;
const hex = (text) => {
  const m = text.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(/[\s,\/]+/).map(Number);
  if (p[3] === 0) return null;
  const two = (n) => Math.round(n).toString(16).padStart(2, '0');
  return '#' + two(p[0]) + two(p[1]) + two(p[2]) + (p[3] !== undefined && p[3] < 1 ? two(p[3] * 255) : '');
};
const seen = (el, win) => { const r = el.getBoundingClientRect(); return r.width > 3 && r.height > 3 && win.getComputedStyle(el).visibility !== 'hidden'; };
// No side margin: the browser reports an auto margin as a number of px that nobody wrote.
const SPACE = ['row-gap', 'column-gap', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-bottom'];
const COLOUR = [['color', 'text'], ['background-color', 'surface'], ['border-top-color', 'border']];

function find(doc, win, id) {
  const all = [...doc.body.querySelectorAll('*')].filter((el) => !el.closest('[data-ds-layer]') && seen(el, win));
  const near = data.near;
  const hits = [];
  const facts = [];
  if (id === 'scale') {
    const values = new Set();
    for (const el of all) {
      const cs = win.getComputedStyle(el);
      for (const prop of SPACE) {
        const value = cs.getPropertyValue(prop);
        if (!/^\d/.test(value) || parseFloat(value) === 0) continue;
        values.add(parseFloat(value));
        const hit = near.spacing?.[parseFloat(value) + 'px'];
        if (hit && !hits.some((h) => h.el === el)) hits.push({ el, prop, label: parseFloat(value) + ' px', hit });
      }
    }
    const list = [...values].sort((a, b) => a - b);
    facts.push(list.length + ' different gaps on this screen: ' + list.join(', ') + ' px');
    facts.push(hits.length + ' elements use a gap that is 1 px or a few percent from a more used one');
  }
  if (id === 'one-value') {
    const values = new Set();
    for (const el of all) {
      const cs = win.getComputedStyle(el);
      for (const [prop, job] of COLOUR) {
        if (prop === 'border-top-color' && parseFloat(cs.borderTopWidth) === 0) continue;
        const value = hex(cs.getPropertyValue(prop));
        if (!value) continue;
        values.add(value);
        const hit = near.colour?.[value];
        if (hit && !hits.some((h) => h.el === el)) hits.push({ el, prop, label: value + ' ' + job, hit, swatch: [value, hit.keep] });
      }
    }
    facts.push(values.size + ' different colours on this screen');
    facts.push(hits.length + ' elements use a colour that the eye reads as another, more used one');
  }
  if (id === 'type') {
    const sizes = new Map();
    for (const el of all) {
      if (![...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())) continue;
      const cs = win.getComputedStyle(el);
      const key = parseFloat(cs.fontSize) + 'px';
      const area = el.getBoundingClientRect().width * el.getBoundingClientRect().height;
      if (!sizes.has(key) || sizes.get(key).area < area) sizes.set(key, { el, area, label: parseFloat(cs.fontSize) + ' / ' + (parseFloat(cs.lineHeight) || 'normal') + ' · ' + cs.fontWeight, hit: near['font-size']?.[key] ?? null, plain: !near['font-size']?.[key], prop: 'font-size' });
    }
    const list = [...sizes.keys()].sort((a, b) => parseFloat(a) - parseFloat(b));
    hits.push(...[...sizes.values()].sort((a, b) => Number(a.plain) - Number(b.plain)));
    facts.push(list.length + ' font sizes on this screen: ' + list.join(', '));
    facts.push('Label: size / line height · weight. Pink: a size that is near another one.');
    const fonts = new Set(all.map((el) => win.getComputedStyle(el).fontFamily.split(',')[0].trim().replace(/["']/g, '').toLowerCase()));
    facts.push(fonts.size + ' typefaces: ' + [...fonts].join(', '));
  }
  if (id === 'usage') {
    let raw = 0, used = 0, hidden = 0;
    for (const entry of data.elements) {
      let found = [];
      try { found = [...doc.querySelectorAll(entry.matcher)].filter((el) => seen(el, win)); } catch { continue; }
      // Only a custom element is in the page under its own name. A React component leaves no trace of its name.
      const host = entry.use && /-|^\[|^\./.test(entry.use) ? entry.use : null;
      if (entry.use && !host) { hidden++; continue; }
      const hosts = host ? [...doc.querySelectorAll(host)].filter((el) => seen(el, win)) : [];
      const bare = found.filter((el) => !host || !el.closest(host));
      raw += bare.length; used += hosts.length;
      for (const el of bare) hits.push({ el, label: 'raw <' + el.tagName.toLowerCase() + '>', hit: {} });
      for (const el of hosts) hits.push({ el, label: entry.use, plain: true });
    }
    hits.sort((a, b) => Number(Boolean(a.plain)) - Number(Boolean(b.plain)));
    facts.push(used + ' uses of a system component on this screen, ' + raw + ' raw elements');
    if (hidden) facts.push(hidden + ' components of this project are not custom elements, so the page does not show which element came from one. They are not marked.');
    if (!data.elements.some((entry) => entry.use)) facts.push('The layer file names no component that replaces an element yet, so each element counts as raw.');
  }
  return { hits, facts };
}

function draw() {
  const doc = frame.contentDocument, win = frame.contentWindow;
  if (!doc?.body) return;
  doc.querySelectorAll('[data-ds-layer]').forEach((el) => el.remove());
  doc.querySelectorAll('[data-ds-was]').forEach((el) => { el.setAttribute('style', el.getAttribute('data-ds-was')); el.removeAttribute('data-ds-was'); });
  const id = data.steps[step].id;
  const { hits, facts } = find(doc, win, id);
  // Marks that sit on each other are not readable: one for each place.
  const picked = [];
  for (const hit of hits) {
    const r = hit.el.getBoundingClientRect();
    if (picked.length >= data.max) break;
    if (picked.some((p) => Math.abs(p.r.top - r.top) < 26 && Math.abs(p.r.left - r.left) < 120)) continue;
    picked.push({ ...hit, r });
  }
  let moved = 0;
  if (after) for (const hit of hits) {
    if (hit.hit?.choice !== 'merge' || !hit.prop) continue;
    hit.el.setAttribute('data-ds-was', hit.el.getAttribute('style') ?? '');
    hit.el.style.setProperty(hit.prop, hit.hit.keep, 'important');
    moved++;
  }
  const layer = doc.createElement('div');
  layer.setAttribute('data-ds-layer', '');
  layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;font:12px/1.3 system-ui,sans-serif';
  for (const mark of picked) {
    const r = mark.el.getBoundingClientRect();
    const tone = mark.plain ? '#2f6fde' : '#e0218a';
    const box = doc.createElement('div');
    box.style.cssText = 'position:absolute;box-sizing:border-box;border:2px solid ' + tone + ';border-radius:3px;pointer-events:none;left:' + (r.left + win.scrollX) + 'px;top:' + (r.top + win.scrollY) + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
    const tag = doc.createElement('div');
    const verdict = !mark.hit?.keep ? '' : mark.hit.choice === 'merge' ? (after ? ' → now ' : ' → becomes ') + mark.hit.keep : mark.hit.choice === 'keep-both' ? ' · kept apart from ' + mark.hit.keep : ' · near ' + mark.hit.keep;
    tag.textContent = mark.label + verdict;
    tag.style.cssText = 'position:absolute;left:-2px;bottom:100%;white-space:nowrap;background:' + tone + ';color:#fff;padding:1px 6px;border-radius:3px 3px 0 0';
    box.append(tag);
    layer.append(box);
  }
  doc.body.append(layer);
  if (picked[0] && (picked[0].r.top < 0 || picked[0].r.top > win.innerHeight)) win.scrollTo(0, picked[0].r.top + win.scrollY - 120);
  const lesson = data.lessons.find((entry) => entry.id === id);
  const reasons = [...new Set(hits.filter((h) => h.hit?.reason).map((h) => h.label + ': ' + h.hit.choice + ' — ' + h.hit.reason))].slice(0, 4);
  document.getElementById('text').innerHTML = '';
  const add = (tagName, text, cls) => { const el = document.createElement(tagName); el.textContent = text; if (cls) el.className = cls; document.getElementById('text').append(el); };
  add('h2', lesson.title);
  add('p', lesson.screen);
  for (const fact of facts) add('p', fact, 'fact');
  if (hits.length > picked.length) add('p', picked.length + ' of ' + hits.length + ' places are marked.', 'muted');
  for (const reason of reasons) add('p', reason, 'reason');
  add('p', 'You: ' + lesson.decide.replace(/` + '`' + String.raw`/g, ''), 'muted');
  const can = hits.some((h) => h.hit?.choice === 'merge');
  const toggle = document.getElementById('after');
  toggle.disabled = !can;
  toggle.textContent = !can ? 'No merge was decided here' : after ? 'After (' + moved + ' moved) — show before' : 'Show after the merge';
  document.querySelectorAll('#steps button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === step)));
  document.querySelectorAll('#screens button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === screen)));
}
function load() { frame.srcdoc = JSON.parse(document.getElementById('snap-' + screen).textContent); }
frame.addEventListener('load', () => setTimeout(draw, 50));
document.getElementById('steps').addEventListener('click', (e) => { const i = e.target.dataset.i; if (i !== undefined) { step = Number(i); after = false; draw(); } });
document.getElementById('screens').addEventListener('click', (e) => { const i = e.target.dataset.i; if (i !== undefined) { screen = Number(i); after = false; load(); } });
document.getElementById('after').addEventListener('click', () => { after = !after; draw(); });
load();
`;

const CSS = `
:root { color-scheme: light dark; --bg: #ffffff; --fg: #1b1b1f; --muted: #6b6b76; --line: #dcdce2; --card: #f6f6f8; --mark: #e0218a; }
@media (prefers-color-scheme: dark) { :root { --bg: #17171a; --fg: #ececf1; --muted: #9a9aa6; --line: #34343c; --card: #202026; } }
* { box-sizing: border-box; }
body { margin: 0; height: 100vh; display: grid; grid-template-columns: 360px 1fr; background: var(--bg); color: var(--fg); font: 15px/1.5 system-ui, sans-serif; }
aside { padding: 20px; overflow-y: auto; border-right: 1px solid var(--line); }
h1 { font-size: 18px; margin: 0 0 12px; }
h2 { font-size: 17px; margin: 16px 0 8px; text-wrap: balance; }
p { margin: 0 0 10px; }
.row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
button { font: inherit; padding: 5px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--fg); cursor: pointer; }
button[aria-pressed="true"] { border-color: var(--mark); box-shadow: inset 0 0 0 1px var(--mark); }
button:disabled { color: var(--muted); cursor: default; }
button:focus-visible { outline: 2px solid var(--mark); outline-offset: 2px; }
.fact { font-variant-numeric: tabular-nums; border-left: 3px solid var(--mark); padding-left: 10px; }
.reason { font-size: 13px; background: var(--card); padding: 8px 10px; border-radius: 6px; }
.muted { color: var(--muted); font-size: 13px; }
iframe { width: 100%; height: 100%; border: 0; background: #fff; }
@media (max-width: 800px) { body { grid-template-columns: 1fr; grid-template-rows: auto 70vh; height: auto; } aside { border-right: 0; border-bottom: 1px solid var(--line); } }
`;

const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// JSON inside a script element: the text must not close the element.
const inScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

export function story({ screens, draft, decisions, inventory, lessons }) {
  const data = { steps: STEPS, max: MAX_MARKS, near: nearBy(draft, decisions), elements: inventory.elements.map((entry) => ({ matcher: entry.matcher, use: entry.use ?? null })), lessons: lessons.filter((lesson) => STEPS.some((step) => step.id === lesson.id)) };
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Design system story</title><style>${CSS}</style></head>
<body>
<aside>
<h1>The principles, on your screens</h1>
<div class="row" id="screens">${screens.map((screen, i) => `<button data-i="${i}">${esc(screen.name)}</button>`).join('')}</div>
<div class="row" id="steps">${STEPS.map((step, i) => `<button data-i="${i}">${i + 1}. ${esc(step.label)}</button>`).join('')}</div>
<button id="after"></button>
<div id="text"></div>
</aside>
<iframe id="screen" title="A screen of the app" sandbox="allow-same-origin"></iframe>
<script type="application/json" id="data">${inScript(data)}</script>
${screens.map((screen, i) => `<script type="application/json" id="snap-${i}">${inScript(screen.html)}</script>`).join('\n')}
<script>${CLIENT}</script>
</body></html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const out = flag('--out');
  const count = Number(flag('--screens') ?? 3);
  if (!out || args.length % 2 || !Number.isInteger(count) || count < 1) { console.error('usage: story.mjs --out <dir> [--capture <dir>] [--screens <n>]'); process.exit(2); }
  const stop = (message, code) => { console.error(message); process.exit(code); };
  const read = (name, need) => {
    const file = join(out, name);
    if (!existsSync(file)) return need ? stop(`COULD NOT RUN: no ${name} — ${need}`, 1) : null;
    try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) { return stop(`${name}: does not parse: ${error.message}`, 2); }
  };
  const draft = read('proposal.draft.json', 'run proposal.mjs draft first');
  const inventory = read('inventory.json', 'run scorecard.mjs first');
  const decisions = read('decisions.json') ?? [];

  let capture = flag('--capture');
  if (!capture) {
    const found = spawnSync(process.execPath, [join(here, '../../delivery-pipeline/scripts/artifacts.mjs'), 'get', 'ui-capture'], { encoding: 'utf8' });
    const path = found.stdout.match(/^ARTIFACT: ui-capture (.+) at \S+ behind/)?.[1];
    if (found.status !== 0 || !path) stop('COULD NOT RUN: no capture of ui-audit — run its capture step, or pass --capture <dir>. guide.mjs gives the guide with no screens.', 1);
    capture = join(gitRoot(), path);
  }
  const log = join(capture, 'capture/capture.jsonl');
  if (!existsSync(log)) stop(`COULD NOT RUN: no ${log}`, 1);
  const rows = readFileSync(log, 'utf8').split('\n').flatMap((line) => { try { return line ? [JSON.parse(line)] : []; } catch { return []; } })
    .filter((row) => row.status === 'ok' && row.snapshot && existsSync(join(capture, 'capture', row.snapshot)));
  if (!rows.length) stop('COULD NOT RUN: the capture holds no copy of a screen — it is older than this version; run the capture step of ui-audit again', 1);
  // The screens with the most on them show the most.
  const screens = rows.map((row) => ({ name: `${row.screen} · ${row.state}`, html: readFileSync(join(capture, 'capture', row.snapshot), 'utf8') }))
    .sort((a, b) => b.html.length - a.html.length || (a.name < b.name ? -1 : 1)).slice(0, count);
  const lessons = JSON.parse(readFileSync(join(here, '../guide/lessons.json'), 'utf8'));
  writeFileSync(join(out, 'story.html'), story({ screens, draft, decisions, inventory, lessons }));
  console.log(`STORY: ${screens.length} of ${rows.length} screens, ${STEPS.length} steps — ${join(out, 'story.html')}`);
}
