#!/usr/bin/env node
// usage: stories.mjs check | shoot [--only <a,b>] | accept [--only <a,b>] | compare --only <a,b>   --out <dir>      run in the project
// Reads the built workshop in <dir>/workshop. --only takes component names; <file>#<name> when two have one name.
//   check     one line for each base or pattern component with no story for a required state
//   shoot     a screenshot of each story at 1280 and 320 wide in <dir>/shots, and the measurements of
//             each story in <dir>/stories.json: overflow at 320, axe, keyboard, error, unstable, and
//             baseline: same, changed or none against <dir>/baseline.
//             Each story is shot again in each run. --only measures the named components; a story of
//             another component keeps its earlier measurements when it was ok.
//   accept    the shots of the named components become <dir>/baseline, and their rows become baseline same
//   compare   each story against the baseline; a difference outside the named components fails
// accept needs the approval of the design: the baseline is what the owner agreed to.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { overflowScript } from '../../ui-audit/scripts/checks.mjs';
import { buildInventory } from './inventory.mjs';
import { gitRoot, layerOrExit } from './layer.mjs';
import { byComponent, isId, keyOf, readIndex, requiredFor, Unreadable } from './lib/story-index.mjs';

const here = import.meta.dirname;
const BROWSER = join(here, '../../ui-audit/scripts/browser.sh');
const WIDTHS = [1280, 320];
const HEIGHT = 800;
const READY_MS = 10000;
const AT_ONCE = 4;
const STILL = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; scroll-behavior: auto !important; }';
const NO_KEYBOARD = { focusable: 0, reached: 0, noFocusStyle: [] };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.woff2': 'font/woff2' };

const stop = (message, code) => { console.error(message); process.exit(code); };
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sha = (file) => hash(readFileSync(file));
// An id can have a letter of any script: the file name keeps a-z, 0-9, "-" and "_", and has the code of each other character.
const safe = (id) => id.replace(/[^a-z0-9_-]/gu, (char) => `~${char.codePointAt(0).toString(16)}~`);
const shotOf = (id, width) => `${safe(id)}@${width}.png`;
const sorted = (rows) => [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
// A row and a baseline entry hold the component as <file>#<name>.
const nameOf = (component) => component?.split('#').pop() ?? null;
const isNamed = (only, component) => component !== null && (only.includes(nameOf(component)) || only.includes(component));
const label = (component) => nameOf(component) ?? 'no component';

function json(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (error) { return stop(`${path} does not parse: ${error.message}`, 2); }
}

function indexOf(out) {
  const dir = join(out, 'workshop');
  if (!existsSync(join(dir, 'index.json'))) stop(`COULD NOT RUN: no index.json in ${dir} — build the workshop first`, 1);
  const built = existsSync(join(out, 'workshop.json')) ? json(join(out, 'workshop.json')) : null;
  try { return readIndex(dir, typeof built?.dir === 'string' ? built.dir : '.', gitRoot()); } catch (error) { if (error instanceof Unreadable) return stop(error.message, 2); throw error; }
}

function rowsOf(out) {
  const path = join(out, 'stories.json');
  if (!existsSync(path)) stop(`COULD NOT RUN: no stories.json in ${out} — run shoot first`, 1);
  const rows = json(path);
  const isRow = (row) => isId(row?.id) && ['ok', 'error', 'unstable'].includes(row.status) && (row.component === null || typeof row.component === 'string');
  if (!Array.isArray(rows) || !rows.every(isRow)) stop(`${path}: must be a list of rows with an id, a component and a status`, 2);
  return rows;
}

function baselineOf(out) {
  const path = join(out, 'baseline/index.json');
  if (!existsSync(path)) return null;
  const index = json(path);
  const isEntry = (entry) => (entry?.component === null || typeof entry?.component === 'string') && WIDTHS.every((width) => /^[0-9a-f]{64}$/.test(entry.sha256?.[width] ?? ''));
  if (index === null || typeof index !== 'object' || Array.isArray(index) || !Object.entries(index).every(([id, entry]) => isId(id) && isEntry(entry))) stop(`${path}: must be an object of story ids, each with a component and a sha256 for ${WIDTHS.join(' and ')}`, 2);
  return index;
}

export function approved(out) {
  const done = spawnSync(process.execPath, [join(here, 'state.mjs'), 'require', 'design', '--out', out], { encoding: 'utf8' });
  if (done.status !== 0) stop((done.stderr || done.stdout).trimEnd(), 1);
}

function unknown(command, only, components, where) {
  const hits = (name) => [...new Set(components.filter((component) => isNamed([name], component)))];
  const missing = (only ?? []).filter((name) => !hits(name).length);
  if (missing.length) stop(`${command}: no ${where.replace('<name>', missing.join(', '))}`, 2);
  const twice = (only ?? []).find((name) => hits(name).length > 1);
  if (twice) stop(`${command}: ${hits(twice).length} components have the name ${twice} — give <file>#<name>: ${hits(twice).join(', ')}`, 2);
}

function check(root, out) {
  const stories = indexOf(out);
  const layer = layerOrExit(root);
  const inventory = buildInventory(root, layer);
  const { components, files } = byComponent(stories, inventory);
  const scored = inventory.components.filter((component) => ['base', 'patterns'].includes(component.layer));
  const text = (component) => (files.has(keyOf(component)) && existsSync(join(root, files.get(keyOf(component)))) ? readFileSync(join(root, files.get(keyOf(component))), 'utf8') : '');
  const excepted = (component, state) => layer.exceptions.some((exception) => `${component.file} state ${state}`.includes(exception.match));
  const lines = scored.flatMap((component) => requiredFor(layer, component, components.get(keyOf(component)), text(component)).filter((state) => !excepted(component, state)).map((state) => `STORIES: ${keyOf(component)} has no story for ${state}`));
  console.log(lines.length ? lines.join('\n') : `STORIES: ${scored.length} components, each required state has a story`);
  return lines.length ? 1 : 0;
}

export function loadBrowser() {
  const found = spawnSync('bash', [BROWSER, 'path'], { encoding: 'utf8' });
  const dir = found.stdout.trim();
  if (found.status !== 0 || !existsSync(join(dir, 'node_modules/playwright'))) stop(`COULD NOT RUN: browser not installed — run bash ${BROWSER} ensure`, 1);
  const load = createRequire(join(dir, 'node_modules/x.js'));
  return { chromium: load('playwright').chromium, AxeBuilder: load('@axe-core/playwright').AxeBuilder };
}

function serve(dir) {
  const server = createServer((request, response) => {
    let file = null;
    try { file = join(dir, posix.normalize(decodeURIComponent(new URL(request.url, 'http://local').pathname))); } catch { /* not a path */ }
    if (!file || !existsSync(file) || !statSync(file).isFile()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    return response.end(readFileSync(file));
  });
  return new Promise((done) => { server.listen(0, '127.0.0.1', () => done(server)); });
}

// Runs in a page: the count of pixels that differ between two PNG files, on the larger of the two sizes.
async function pixelsInPage([one, two]) {
  const load = (data) => new Promise((done, fail) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = () => fail(new Error('not an image'));
    image.src = `data:image/png;base64,${data}`;
  });
  const images = await Promise.all([load(one), load(two)]);
  const [width, height] = [Math.max(images[0].width, images[1].width), Math.max(images[0].height, images[1].height)];
  const [a, b] = images.map((image) => {
    const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, width, height).data;
  });
  let count = 0;
  for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) count++;
  return count;
}
export const pixels = (page, one, two) => page.evaluate(pixelsInPage, [one.toString('base64'), two.toString('base64')]);

// Storybook puts a class on the body when a story throws, does not exist or is not prepared yet.
// A story can render outside the root only, as a dialog in a portal does; the parts of the workshop itself have an sb- class.
const readyScript = `(() => {
  if (!document.body) return false;
  if (/\\bsb-show-(errordisplay|nopreview)\\b/.test(document.body.className)) return { error: (document.querySelector('#error-message')?.textContent ?? '').trim() || 'the workshop shows no story' };
  if (document.fonts.status !== 'loaded' || /\\bsb-show-preparing-/.test(document.body.className)) return false;
  const root = document.querySelector('#storybook-root, #root');
  const outside = (el) => el !== root && !['SCRIPT', 'STYLE'].includes(el.tagName) && !el.matches('[class*="sb-"], #storybook-docs') && el.checkVisibility({ visibilityProperty: true });
  return Boolean(root?.hasChildNodes()) || [...document.body.children].some(outside);
})()`;

const LOOK = ['outlineStyle', 'outlineWidth', 'outlineColor', 'outlineOffset', 'boxShadow', 'backgroundColor', 'backgroundImage', ...['Top', 'Right', 'Bottom', 'Left'].flatMap((side) => [`border${side}Style`, `border${side}Width`, `border${side}Color`])];
const focusScript = `(() => {
  const root = document.querySelector('#storybook-root, #root');
  const look = (el) => { const style = getComputedStyle(el); return ${JSON.stringify(LOOK)}.map((name) => style[name]).join('|'); };
  const path = (el) => {
    const parts = [];
    for (let at = el; at && at !== root; at = at.parentElement) {
      const like = [...at.parentElement.children].filter((one) => one.tagName === at.tagName);
      parts.unshift(at.id ? '#' + at.id : at.tagName.toLowerCase() + (like.length > 1 ? ':nth-of-type(' + (like.indexOf(at) + 1) + ')' : ''));
    }
    return parts.join(' > ');
  };
  const all = [...root.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]:not([contenteditable="false"])')]
    .filter((el) => !el.disabled && el.tabIndex >= 0 && el.type !== 'hidden' && !el.closest('[inert]') && el.checkVisibility({ visibilityProperty: true }));
  // One radio of a group takes the Tab key.
  const group = (el) => (el.type === 'radio' && el.name ? all.find((one) => one.type === 'radio' && one.name === el.name && one.form === el.form) : el);
  window.__focus = { list: all.filter((el) => group(el) === el), group, path, look, rest: new Map(all.map((el) => [el, look(el)])) };
  return window.__focus.list.length;
})()`;
const stepScript = `(() => {
  const { list, group, path, look, rest } = window.__focus;
  const el = document.activeElement;
  return rest.has(el) ? { at: list.indexOf(group(el)), same: look(el) === rest.get(el), path: path(el) } : null;
})()`;

async function keyboard(page) {
  const focusable = await page.evaluate(focusScript);
  const reached = new Set();
  const noFocusStyle = new Set();
  for (let press = 0; press < focusable + 2 && reached.size < focusable; press++) {
    await page.keyboard.press('Tab');
    const hit = await page.evaluate(stepScript);
    if (!hit) continue;
    reached.add(hit.at);
    if (hit.same) noFocusStyle.add(hit.path);
  }
  await page.evaluate(() => document.activeElement?.blur());
  return { focusable, reached: reached.size, noFocusStyle: [...noFocusStyle] };
}

// null when the story is ready, else why it is not.
async function ready(page, url) {
  const until = Date.now() + READY_MS;
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: READY_MS });
    await page.addStyleTag({ content: STILL });
    const state = await (await page.waitForFunction(readyScript, null, { timeout: Math.max(1, until - Date.now()) })).jsonValue();
    return state === true ? null : state.error;
  } catch (error) {
    return /timeout/i.test(error.message) ? `not ready after ${READY_MS / 1000} s` : error.message.split('\n')[0];
  }
}

const resize = async (page, width) => {
  await page.setViewportSize({ width, height: HEIGHT });
  await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
};

// taken: the new shot at each width, in the order of WIDTHS.
async function againstBaseline({ differ, out, base }, id, taken) {
  if (!base?.[id]) return 'none';
  for (const [at, width] of WIDTHS.entries()) {
    if (hash(taken[at]) === base[id].sha256[width]) continue;
    const kept = join(out, 'baseline', shotOf(id, width));
    if (!existsSync(kept) || await pixels(differ, taken[at], readFileSync(kept)).catch(() => 1) > 0) return 'changed';
  }
  return 'same';
}

// full: the measurements too. Else the two shots only.
// The two shots come first: a Tab or a blur can change the story, and then the shots of the two modes differ.
async function shootOne(run, story, full) {
  const { context, differ, AxeBuilder, url, shots, base } = run;
  const page = await context.newPage();
  const said = [];
  page.on('console', (message) => { if (message.type() === 'error') said.push(message.text()); });
  page.on('pageerror', (error) => said.push(error.message));
  const shot = () => page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
  const broken = (error) => ({ status: 'error', overflow: [], axe: [], keyboard: NO_KEYBOARD, error, baseline: base?.[story.id] ? 'changed' : 'none' });
  try {
    const failed = await ready(page, `${url}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story`);
    if (failed !== null) return broken([...new Set([failed, ...said])].join(' · ').slice(0, 400));
    const wide = await shot();
    const found = { status: 'ok' };
    if (full) {
      const second = await shot();
      if (!wide.equals(second) && await pixels(differ, wide, second) > 0) found.status = 'unstable';
    }
    await resize(page, WIDTHS[1]);
    const narrow = await shot();
    writeFileSync(join(shots, shotOf(story.id, WIDTHS[0])), wide);
    writeFileSync(join(shots, shotOf(story.id, WIDTHS[1])), narrow);
    if (full) {
      found.overflow = (await page.evaluate(`(() => {${overflowScript}})()`)).map(({ selector, by }) => ({ width: WIDTHS[1], selector, by }));
      await resize(page, WIDTHS[0]);
      found.axe = (await new AxeBuilder({ page }).include('#storybook-root, #root').analyze()).violations
        .filter((violation) => ['serious', 'critical'].includes(violation.impact))
        .map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.length }));
      found.keyboard = await keyboard(page);
    }
    return { ...found, error: null, baseline: await againstBaseline(run, story.id, [wide, narrow]) };
  } catch (error) {
    return broken(error.message.split('\n')[0]);
  } finally {
    await page.close().catch(() => {});
  }
}

async function inTurn(list, work) {
  const left = [...list.entries()];
  const done = [];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let next = left.shift(); next; next = left.shift()) done[next[0]] = await work(next[1]);
  }));
  return done;
}

async function shoot(root, out, only) {
  const stories = indexOf(out);
  const inventory = buildInventory(root, layerOrExit(root));
  unknown('SHOOT', only, inventory.components.map(keyOf), 'component <name> in the project');
  const { components } = byComponent(stories, inventory);
  const owner = new Map([...components].flatMap(([key, list]) => list.map((story) => [story.id, key])));
  const path = join(out, 'stories.json');
  const earlier = new Map((existsSync(path) ? rowsOf(out) : []).map((row) => [row.id, row]));
  const base = baselineOf(out);
  const { chromium, AxeBuilder } = loadBrowser();
  const shots = join(out, 'shots');
  rmSync(shots, { recursive: true, force: true });
  mkdirSync(shots, { recursive: true });
  const server = await serve(join(out, 'workshop'));
  const browser = await chromium.launch();
  let rows;
  try {
    const context = await browser.newContext({ viewport: { width: WIDTHS[0], height: HEIGHT }, reducedMotion: 'reduce' });
    const run = { context, differ: await context.newPage(), AxeBuilder, url: `http://127.0.0.1:${server.address().port}`, shots, out, base };
    rows = await inTurn(stories, async (story) => {
      const component = owner.get(story.id) ?? null;
      const before = earlier.get(story.id);
      const full = !only || isNamed(only, component) || before?.status !== 'ok';
      const found = await shootOne(run, story, full);
      const kept = full || found.status === 'error' ? found : { ...found, overflow: before.overflow, axe: before.axe, keyboard: before.keyboard };
      return { id: story.id, component, status: kept.status, overflow: kept.overflow, axe: kept.axe, keyboard: kept.keyboard, error: kept.error, baseline: found.baseline };
    });
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
  writeFileSync(path, `${JSON.stringify(rows, null, 2)}\n`);
  record('ds-stories', path);
  const count = (test) => rows.filter(test).length;
  const badKeys = (row) => row.keyboard.reached < row.keyboard.focusable || row.keyboard.noFocusStyle.length > 0;
  console.log(`SHOOT: ${rows.length} stories — ${count((row) => row.status === 'ok')} ok, ${count((row) => row.status === 'error')} error, ${count((row) => row.status === 'unstable')} unstable · overflow ${count((row) => row.overflow.length)} · axe ${count((row) => row.axe.length)} · keyboard ${count(badKeys)}`);
  return 0;
}

function accept(out, only) {
  approved(out);
  const rows = rowsOf(out);
  const old = only ? baselineOf(out) ?? {} : {};
  unknown('ACCEPT', only, [...rows, ...Object.values(old)].map((entry) => entry.component), 'story of <name> in the shots or the baseline');
  const chosen = sorted(rows.filter((row) => !only || isNamed(only, row.component)));
  const refused = chosen.filter((row) => row.status !== 'ok');
  if (refused.length) {
    for (const row of refused) console.log(`ACCEPT: ${row.id} is ${row.status} — not accepted`);
    return 1;
  }
  const from = (row, width) => join(out, 'shots', shotOf(row.id, width));
  const lost = chosen.find((row) => WIDTHS.some((width) => !existsSync(from(row, width))));
  if (lost) stop(`COULD NOT RUN: no shot of ${lost.id} in ${join(out, 'shots')} — run shoot first`, 1);
  const dir = join(out, 'baseline');
  mkdirSync(dir, { recursive: true });
  const index = Object.fromEntries(Object.entries(old).filter(([, entry]) => !isNamed(only, entry.component)));
  for (const row of chosen) {
    for (const width of WIDTHS) copyFileSync(from(row, width), join(dir, shotOf(row.id, width)));
    index[row.id] = { component: row.component, sha256: Object.fromEntries(WIDTHS.map((width) => [width, sha(from(row, width))])) };
  }
  const keep = new Set(['index.json', ...Object.keys(index).flatMap((id) => WIDTHS.map((width) => shotOf(id, width)))]);
  for (const name of readdirSync(dir)) if (!keep.has(name)) rmSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, 'index.json'), `${JSON.stringify(Object.fromEntries(Object.keys(index).sort().map((id) => [id, index[id]])), null, 2)}\n`);
  record('ds-baseline', dir);
  const accepted = new Set(chosen.map((row) => row.id));
  writeFileSync(join(out, 'stories.json'), `${JSON.stringify(rows.map((row) => (accepted.has(row.id) ? { ...row, baseline: 'same' } : row)), null, 2)}\n`);
  console.log(`ACCEPT: ${chosen.length} stories of ${only ? only.join(', ') : 'each component'} in ${dir}`);
  return 0;
}

async function compare(out, only) {
  const now = new Map(rowsOf(out).map((row) => [row.id, row]));
  const base = baselineOf(out);
  if (!base) stop(`COULD NOT RUN: no baseline in ${join(out, 'baseline')} — run accept first`, 1);
  unknown('COMPARE', only, [...now.values(), ...Object.values(base)].map((entry) => entry.component), 'story of <name> in the shots or the baseline');
  let browser = null;
  let page = null;
  // The browser starts only for two files with different bytes.
  const differ = async (one, two) => {
    if (!page) {
      browser = await loadBrowser().chromium.launch();
      page = await browser.newPage();
    }
    return pixels(page, readFileSync(one), readFileSync(two));
  };
  const changes = async (id, component) => {
    if (!now.has(id)) return [`GONE: ${id}`];
    if (!base[id]) return [`NEW: ${id}`];
    if (now.get(id).status !== 'ok') return [`CHANGED: ${id} (${label(component)}) is ${now.get(id).status}`];
    const lines = [];
    for (const width of WIDTHS) {
      const [shot, kept] = [join(out, 'shots', shotOf(id, width)), join(out, 'baseline', shotOf(id, width))];
      if (!existsSync(shot)) stop(`COULD NOT RUN: no shot of ${id} in ${join(out, 'shots')} — run shoot first`, 1);
      if (!existsSync(kept)) stop(`${join(out, 'baseline')}: no file ${shotOf(id, width)} — run accept again`, 2);
      if (sha(shot) === base[id].sha256[width]) continue;
      const count = await differ(shot, kept);
      if (count) lines.push(`CHANGED: ${id} (${label(component)}) ${count} pixels at ${width}`);
    }
    return lines;
  };
  const total = { same: 0, named: 0, elsewhere: 0 };
  const ids = [...new Set([...now.keys(), ...Object.keys(base)])].sort();
  try {
    for (const id of ids) {
      const component = (now.get(id) ?? base[id]).component;
      const named = isNamed(only, component);
      const lines = await changes(id, component);
      total[!lines.length ? 'same' : named ? 'named' : 'elsewhere']++;
      for (const line of lines) if (!named || !line.startsWith('CHANGED')) console.log(line);
    }
  } finally {
    await browser?.close();
  }
  console.log(`COMPARE: ${ids.length} stories — ${total.same} same, ${total.named} changed in ${only.join(', ') || 'no component'}, ${total.elsewhere} changed elsewhere`);
  return total.elsewhere ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  const flags = {};
  const usage = () => stop('usage: stories.mjs check | shoot [--only <a,b>] | accept [--only <a,b>] | compare --only <a,b>   --out <dir>', 2);
  for (let i = 0; i < rest.length; i += 2) {
    if (!['--out', '--only'].includes(rest[i]) || rest[i + 1] === undefined || rest[i] in flags) usage();
    flags[rest[i]] = rest[i + 1];
  }
  const out = flags['--out'];
  const only = flags['--only']?.split(',').map((name) => name.trim()).filter(Boolean) ?? null;
  if (!['check', 'shoot', 'accept', 'compare'].includes(command) || !out || (command === 'check' && only) || (command === 'compare' && !only)) usage();
  const root = gitRoot();
  process.exit(await { check: () => check(root, out), shoot: () => shoot(root, out, only), accept: () => accept(out, only), compare: () => compare(out, only) }[command]());
}
