import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, posix } from 'node:path';
import { record } from '../../../delivery-pipeline/scripts/artifacts.mjs';
import { readJson, stop } from '../../../delivery-pipeline/scripts/lib/cli.mjs';
import { INSTALL, loadBrowser as loadShared } from '../../../delivery-pipeline/scripts/lib/ui/browser.mjs';
import { overflowScript } from '../../../delivery-pipeline/scripts/lib/ui/page-scripts.mjs';
import { buildInventory } from './inventory.mjs';
import { gitRoot, layerOrExit } from './layer.mjs';
import { byComponent, isId, readDocs, readIndex, requiredFor, Unreadable } from './story-index.mjs';
import { keyOf } from './order.mjs';

const here = join(import.meta.dirname, '..');
const WIDTHS = [1280, 320];
const HEIGHT = 800;
const READY_MS = 10000;
const SETTLE_MS = 3000;
const SETTLE_STEP_MS = 200;
const MAX_OPENS = 3;
const AT_ONCE = 4;
const STILL = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; scroll-behavior: auto !important; }';
const NO_KEYBOARD = { focusable: 0, reached: 0, noFocusStyle: [] };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.woff2': 'font/woff2' };

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sha = (file) => hash(readFileSync(file));
// An id can have a letter of any script: the file name keeps a-z, 0-9, "-" and "_", and has the code of each other character.
const safe = (id) => id.replace(/[^a-z0-9_-]/gu, (char) => `~${char.codePointAt(0).toString(16)}~`);
const shotOf = (id, width) => `${safe(id)}@${width}.png`;
// A picture of a state or of a Docs page is at the first width only.
const stateShot = (id, name) => `${safe(id)}@${WIDTHS[0]}.${name}.png`;
const isStory = (row) => row.kind !== 'docs';
const sorted = (rows) => [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
// A row and a baseline entry hold the component as <file>#<name>.
const nameOf = (component) => component?.split('#').pop() ?? null;
const isNamed = (only, component) => component !== null && (only.includes(nameOf(component)) || only.includes(component));
const label = (component) => nameOf(component) ?? 'no component';

function indexOf(out, read = readIndex) {
  const dir = join(out, 'workshop');
  if (!existsSync(join(dir, 'index.json'))) stop(`COULD NOT RUN: no index.json in ${dir} — build the workshop first`, 1);
  const built = existsSync(join(out, 'workshop.json')) ? readJson(join(out, 'workshop.json')) : null;
  try { return read(dir, typeof built?.dir === 'string' ? built.dir : '.', gitRoot()); } catch (error) { if (error instanceof Unreadable) return stop(error.message, 2); throw error; }
}

function rowsOf(out) {
  const path = join(out, 'stories.json');
  if (!existsSync(path)) stop(`COULD NOT RUN: no stories.json in ${out} — run shoot first`, 1);
  const rows = readJson(path);
  const isRow = (row) => isId(row?.id) && ['ok', 'error', 'unstable'].includes(row.status) && (row.component === null || typeof row.component === 'string') && [undefined, 'docs'].includes(row.kind);
  if (!Array.isArray(rows) || !rows.every(isRow)) stop(`${path}: must be a list of rows with an id, a component and a status`, 2);
  return rows;
}

function baselineOf(out) {
  const path = join(out, 'baseline/index.json');
  if (!existsSync(path)) return null;
  const index = readJson(path);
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

export function check(root, out) {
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

export const loadBrowser = () => loadShared() ?? stop(`COULD NOT RUN: browser not installed — ${INSTALL}`, 1);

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
// docs: the page is a Docs page, which renders in its own root.
const readyScript = (docs) => `(() => {
  if (!document.body) return false;
  if (/\\bsb-show-(errordisplay|nopreview)\\b/.test(document.body.className)) return { error: (document.querySelector('#error-message')?.textContent ?? '').trim() || 'the workshop shows no story' };
  if (document.fonts.status !== 'loaded' || /\\bsb-show-preparing-/.test(document.body.className)) return false;
  if (${docs}) return Boolean(document.querySelector('#storybook-docs')?.hasChildNodes());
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

// null when the story or the Docs page is ready, else why it is not.
async function ready(page, url, docs = false) {
  const until = Date.now() + READY_MS;
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: READY_MS });
    await page.addStyleTag({ content: STILL });
    const state = await (await page.waitForFunction(readyScript(docs), null, { timeout: Math.max(1, until - Date.now()) })).jsonValue();
    return state === true ? null : state.error;
  } catch (error) {
    return /timeout/i.test(error.message) ? `not ready after ${READY_MS / 1000} s` : error.message.split('\n')[0];
  }
}

const resize = async (page, width) => {
  await page.setViewportSize({ width, height: HEIGHT });
  await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
};

// A global of the workshop or an icon can come after the page is ready: the frame is the last of two equal ones.
// still: false when no two frames in a row were equal in SETTLE_MS.
async function settle(page, differ, shot) {
  const until = Date.now() + SETTLE_MS;
  let last = await shot();
  for (;;) {
    await page.waitForTimeout(SETTLE_STEP_MS);
    const frame = await shot();
    const still = last.equals(frame) || await pixels(differ, last, frame) === 0;
    if (still || Date.now() >= until) return { frame, still };
    last = frame;
  }
}

// Runs in a page: the first element that takes the pointer, and each element that opens a layer. A native select opens no layer that a picture shows.
function probeInPage(most) {
  const root = document.querySelector('#storybook-root, #root');
  const path = (el) => {
    const parts = [];
    for (let at = el; at && at !== root && at !== document.body; at = at.parentElement) {
      const like = [...at.parentElement.children].filter((one) => one.tagName === at.tagName);
      parts.unshift(at.id ? `#${at.id}` : at.tagName.toLowerCase() + (like.length > 1 ? `:nth-of-type(${like.indexOf(at) + 1})` : ''));
    }
    return parts.join(' > ');
  };
  const all = (selector) => [...document.body.querySelectorAll(selector)].filter((el) => !el.closest('[class*="sb-"], #storybook-docs, [inert]')
    && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && el.checkVisibility({ visibilityProperty: true }));
  const hover = all('a[href], button, input, select, textarea, summary, [role="button"], [tabindex]')[0] ?? null;
  const opens = all('[aria-haspopup]:not([aria-haspopup="false"]), [aria-expanded="false"], [role="combobox"]').filter((el) => el.tagName !== 'SELECT').slice(0, most);
  window.__probe = { hover, opens, before: new Set() };
  return { hover: hover && path(hover), opens: opens.map(path) };
}

// Runs in a page: the middle of the element after a scroll to it, or null when it is gone. The elements of now are kept, to find a new layer later.
function pointInPage(at) {
  const el = at === null ? window.__probe.hover : window.__probe.opens[at];
  if (!el?.isConnected) return null;
  el.scrollIntoView({ block: 'center', inline: 'center' });
  window.__probe.before = new Set(document.querySelectorAll('*'));
  const box = el.getBoundingClientRect();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// Runs in a page, after the click: what is wrong with the layer that the element opened, or null. The layer is the
// element that aria-controls names, or a new element with the role of a layer. With no such element, nothing is decided.
function layerInPage(at) {
  const el = window.__probe.opens[at];
  if (!el.isConnected || el.getAttribute('aria-expanded') === 'false') return null;
  const named = (el.getAttribute('aria-controls') ?? '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)).find(Boolean);
  const layer = named ?? [...document.querySelectorAll('[role="menu"], [role="listbox"], [role="dialog"], [role="tree"], [role="grid"], dialog[open]')].find((one) => !window.__probe.before.has(one));
  if (!layer) return null;
  const box = layer.getBoundingClientRect();
  if (!box.width || !box.height || !layer.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return 'the opened layer is not visible';
  const [width, height] = [document.documentElement.clientWidth, window.innerHeight];
  return box.left < -1 || box.top < -1 || box.right > width + 1 || box.top >= height ? 'the opened layer is cut by the viewport' : null;
}

// The picture of the hover state of the first interactive element, and of the open state of each element that opens a layer.
// A problem that a script can decide: the click changed no pixel, or the layer is not visible or is cut.
async function states(page, differ, shots, id) {
  const found = [];
  const view = () => page.screenshot({ animations: 'disabled', caret: 'hide' });
  const rest = async () => { await page.mouse.move(0, 0); await page.evaluate(() => document.activeElement?.blur()); };
  try {
    const probe = await page.evaluate(probeInPage, MAX_OPENS);
    const hover = probe.hover === null ? null : await page.evaluate(pointInPage, null);
    if (hover) {
      await page.mouse.move(hover.x, hover.y);
      await page.waitForTimeout(SETTLE_STEP_MS);
      writeFileSync(join(shots, stateShot(id, 'hover')), await view());
      found.push({ state: 'hover', selector: probe.hover });
      await rest();
    }
    for (const [at, selector] of probe.opens.entries()) {
      const point = await page.evaluate(pointInPage, at);
      if (!point) continue;
      // The pointer is on the element before the first picture: a hover style is not the effect of the click.
      await page.mouse.move(point.x, point.y);
      await page.waitForTimeout(SETTLE_STEP_MS);
      const closed = await view();
      await page.mouse.click(point.x, point.y);
      await page.waitForTimeout(SETTLE_STEP_MS);
      const open = await view();
      writeFileSync(join(shots, stateShot(id, `open-${at + 1}`)), open);
      const changed = !closed.equals(open) && await pixels(differ, closed, open) > 0;
      found.push({ state: 'open', selector, problem: changed ? await page.evaluate(layerInPage, at) : 'the click changed no pixel' });
      await page.keyboard.press('Escape');
      await rest();
      await page.waitForTimeout(SETTLE_STEP_MS);
    }
  } catch { /* a story that closes its page on a click has the states found before it */ }
  return found;
}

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

// full: the measurements and the states too. Else the two shots only.
// The two shots come first: a Tab, a blur or a click can change the story, and then the shots of the two modes differ.
async function shootOne(run, story, full) {
  const { context, differ, AxeBuilder, url, shots, base } = run;
  const page = await context.newPage();
  const said = [];
  page.on('console', (message) => { if (message.type() === 'error') said.push(message.text()); });
  page.on('pageerror', (error) => said.push(error.message));
  const shot = () => page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
  const broken = (error) => ({ status: 'error', overflow: [], axe: [], keyboard: NO_KEYBOARD, states: [], error, baseline: base?.[story.id] ? 'changed' : 'none' });
  try {
    const failed = await ready(page, `${url}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story`);
    if (failed !== null) return broken([...new Set([failed, ...said])].join(' · ').slice(0, 400));
    const { frame: wide, still } = await settle(page, differ, shot);
    const found = { status: still ? 'ok' : 'unstable' };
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
      found.states = await states(page, differ, shots, story.id);
    }
    return { ...found, error: null, baseline: await againstBaseline(run, story.id, [wide, narrow]) };
  } catch (error) {
    return broken(error.message.split('\n')[0]);
  } finally {
    await page.close().catch(() => {});
  }
}

// The Docs page of a component: ok with a picture, or an error when it does not render, renders nothing or writes an error to the console.
async function shootDocs(run, docs) {
  const page = await run.context.newPage();
  const said = [];
  page.on('console', (message) => { if (message.type() === 'error') said.push(message.text()); });
  page.on('pageerror', (error) => said.push(error.message));
  try {
    const failed = await ready(page, `${run.url}/iframe.html?viewMode=docs&id=${encodeURIComponent(docs.id)}`, true);
    if (failed === null) writeFileSync(join(run.shots, stateShot(docs.id, 'docs')), (await settle(page, run.differ, () => page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' }))).frame);
    const errors = [...new Set([...(failed === null ? [] : [failed]), ...said])];
    return errors.length ? { status: 'error', error: errors.join(' · ').slice(0, 400) } : { status: 'ok', error: null };
  } catch (error) {
    return { status: 'error', error: error.message.split('\n')[0] };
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

export async function shoot(root, out, only) {
  const stories = indexOf(out);
  const inventory = buildInventory(root, layerOrExit(root));
  unknown('SHOOT', only, inventory.components.map(keyOf), 'component <name> in the project');
  const { components } = byComponent(stories, inventory);
  const owner = new Map([...components].flatMap(([key, list]) => list.map((story) => [story.id, key])));
  const fileOwner = new Map(stories.map((story) => [story.file, owner.get(story.id)]));
  const pages = indexOf(out, readDocs);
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
  let docs;
  try {
    const context = await browser.newContext({ viewport: { width: WIDTHS[0], height: HEIGHT }, reducedMotion: 'reduce' });
    const run = { context, differ: await context.newPage(), AxeBuilder, url: `http://127.0.0.1:${server.address().port}`, shots, out, base };
    rows = await inTurn(stories, async (story) => {
      const component = owner.get(story.id) ?? null;
      const before = earlier.get(story.id);
      const full = !only || isNamed(only, component) || before?.status !== 'ok' || !isStory(before) || !Array.isArray(before.states);
      const found = await shootOne(run, story, full);
      const kept = full || found.status === 'error' ? found : { ...found, overflow: before.overflow, axe: before.axe, keyboard: before.keyboard, states: before.states };
      return { id: story.id, component, status: kept.status, overflow: kept.overflow, axe: kept.axe, keyboard: kept.keyboard, states: kept.states, error: kept.error, baseline: found.baseline };
    });
    docs = await inTurn(pages, async (page) => {
      const component = page.files.map((file) => fileOwner.get(file)).find(Boolean) ?? null;
      const before = earlier.get(page.id);
      const again = !only || isNamed(only, component) || before?.status !== 'ok' || isStory(before);
      return { id: page.id, kind: 'docs', component, ...(again ? await shootDocs(run, page) : { status: before.status, error: before.error ?? null }) };
    });
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
  writeFileSync(path, `${JSON.stringify([...rows, ...docs], null, 2)}\n`);
  record('ds-stories', path);
  const count = (test) => rows.filter(test).length;
  const badKeys = (row) => row.keyboard.reached < row.keyboard.focusable || row.keyboard.noFocusStyle.length > 0;
  const badOpen = (row) => row.states.some((state) => state.problem);
  const pagesWith = (status) => docs.filter((row) => row.status === status).length;
  console.log(`SHOOT: ${rows.length} stories — ${count((row) => row.status === 'ok')} ok, ${count((row) => row.status === 'error')} error, ${count((row) => row.status === 'unstable')} unstable · overflow ${count((row) => row.overflow.length)} · axe ${count((row) => row.axe.length)} · keyboard ${count(badKeys)} · opens ${count(badOpen)} · docs ${pagesWith('ok')} ok, ${pagesWith('error')} error`);
  return 0;
}

export function accept(out, only) {
  approved(out);
  const rows = rowsOf(out);
  const old = only ? baselineOf(out) ?? {} : {};
  unknown('ACCEPT', only, [...rows, ...Object.values(old)].map((entry) => entry.component), 'story of <name> in the shots or the baseline');
  const chosen = sorted(rows.filter((row) => isStory(row) && (!only || isNamed(only, row.component))));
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

// The pictures of the named components: each width, each state and the Docs page.
export function shots(out, only) {
  const rows = rowsOf(out);
  unknown('SHOTS', only, rows.map((row) => row.component), 'story of <name> in the shots');
  const dir = join(out, 'shots');
  const files = existsSync(dir) ? readdirSync(dir).sort() : [];
  const found = sorted(rows.filter((row) => isNamed(only, row.component))).flatMap((row) => files.filter((name) => name.startsWith(`${safe(row.id)}@`)));
  if (!found.length) stop(`COULD NOT RUN: no shot of ${only.join(', ')} in ${dir} — run shoot first`, 1);
  for (const name of found) console.log(join(dir, name));
  console.log(`SHOTS: ${found.length} pictures of ${only.join(', ')}`);
  return 0;
}

// wave: the components of the chunks that are built at the same time. A change there does not fail, and its chunk judges it.
export async function compare(out, only, wave = []) {
  const now = new Map(rowsOf(out).filter(isStory).map((row) => [row.id, row]));
  const base = baselineOf(out);
  if (!base) stop(`COULD NOT RUN: no baseline in ${join(out, 'baseline')} — run accept first`, 1);
  const components = [...now.values(), ...Object.values(base)].map((entry) => entry.component);
  unknown('COMPARE', only, components, 'story of <name> in the shots or the baseline');
  // A component of the wave can have no story at this time.
  unknown('COMPARE', wave.filter((name) => components.some((component) => isNamed([name], component))), components, '');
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
  const total = { same: 0, named: 0, wave: 0, elsewhere: 0 };
  const ids = [...new Set([...now.keys(), ...Object.keys(base)])].sort();
  try {
    for (const id of ids) {
      const component = (now.get(id) ?? base[id]).component;
      const named = isNamed(only, component);
      const lines = await changes(id, component);
      total[!lines.length ? 'same' : named ? 'named' : isNamed(wave, component) ? 'wave' : 'elsewhere']++;
      for (const line of lines) if (!named || !line.startsWith('CHANGED')) console.log(line);
    }
  } finally {
    await browser?.close();
  }
  console.log(`COMPARE: ${ids.length} stories — ${total.same} same, ${total.named} changed in ${only.join(', ') || 'no component'}, ${wave.length ? `${total.wave} changed in the wave, ` : ''}${total.elsewhere} changed elsewhere`);
  return total.elsewhere ? 1 : 0;
}
