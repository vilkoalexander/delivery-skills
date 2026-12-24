// Operates every control of every map state, one fresh page per control, and records what changed.
//
//   node crawl.mjs --map <map> --out <dir> [--area A] [--role R] [--width W] [--instance I] [--minutes N]
//   node crawl.mjs status --map <map> --out <dir>     the CRAWL lines of the rows on disk; no browser
//
// Rows go to <out>/crawl/<role>@<width>.jsonl, so one process per role and width can run at once.
// A second run skips the states that are done. Only an instance with "shared": false is crawled.
// DELETE requests are answered 204 and never reach the server.
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { classifyRequest, isSignedOut } from './checks.mjs';

const here = import.meta.dirname;
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const [mapPath, out] = [flag('--map'), flag('--out')];
const fail = (message, code = 2) => { console.error(message); process.exit(code); };
if (!mapPath || !out) fail('usage: crawl.mjs [status] --map <map> --out <dir> [--area A] [--role R] [--width W] [--instance I] [--minutes N]');

const need = (r) => {
  if (r.status === 0) return r.stdout;
  process.stderr.write(r.stderr || r.stdout);
  process.exit(r.status ?? 1);
};
const node = (script, ...rest) => need(spawnSync(process.execPath, [join(here, script), ...rest], { encoding: 'utf8' }));
const statusOnly = args[0] === 'status';
if (!statusOnly) node('layer.mjs', 'check', '--env');
const layer = JSON.parse(node('layer.mjs', 'json'));
const filters = ['--area', '--role'].flatMap((f) => (flag(f) ? [f, flag(f)] : []));
const statesOf = (...rest) => node('map.mjs', 'states', mapPath, ...rest).split('\n').filter(Boolean).map((l) => JSON.parse(l));
const allStates = statesOf();
const states = filters.length ? statesOf(...filters) : allStates;

const dir = join(out, 'crawl');
const fileOf = (role, width) => join(dir, `${role}@${width}.jsonl`);
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n').flatMap((l) => {
  try { return l ? [JSON.parse(l)] : []; } catch { return []; }
});
const RESULTS = ['changed', 'nothing', 'failed', 'disabled', 'skipped'];
function summary() {
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort() : [];
  if (!files.length) return ['CRAWL: no rows'];
  return files.map((name) => {
    const rows = read(join(dir, name));
    const [role, width] = name.replace(/\.jsonl$/, '').split('@');
    const total = allStates.filter((s) => s.role === role).length;
    const controls = rows.filter((r) => r.control);
    const counts = RESULTS.map((result) => `${controls.filter((r) => r.result === result).length} ${result}`).join(', ');
    const unreached = rows.filter((r) => r.result === 'unreached').length;
    return `CRAWL: ${role}@${width} ${rows.filter((r) => r.done).length}/${total} states, ${unreached} unreached; ${controls.length} controls: ${counts}`;
  });
}
if (statusOnly) {
  summary().forEach((line) => console.log(line));
  process.exit(0);
}

const instance = flag('--instance') ? layer.instances.find((i) => i.name === flag('--instance')) : layer.instances.find((i) => !i.shared) ?? layer.instances[0];
if (!instance) fail(`CRAWL: unknown instance ${flag('--instance')}`);
if (instance.shared) fail(`CRAWL: instance ${instance.name} is shared — the crawl operates every control, so it needs an instance with "shared": false`);
const width = Number(flag('--width') ?? layer.viewports[0]);
if (!layer.viewports.includes(width)) fail(`CRAWL: width ${flag('--width')} is not a viewport of the layer (${layer.viewports.join(', ')})`);
const minutes = Number(flag('--minutes') ?? 60);
if (!(minutes > 0)) fail('CRAWL: --minutes needs a number above 0');
const deadline = Date.now() + minutes * 60000;

const browserDir = need(spawnSync('bash', [join(here, 'browser.sh'), 'path'], { encoding: 'utf8' })).trim();
if (!existsSync(join(browserDir, 'node_modules/playwright'))) {
  console.log(`CRAWL: browser not installed — run bash ${join(here, 'browser.sh')} ensure`);
  process.exit(1);
}
const { chromium } = createRequire(join(browserDir, 'node_modules/x.js'))('playwright');

const { signIn } = layer;
const options = { signInUrl: signIn.url, ignoreHosts: layer.ignoreHosts };
const exceptions = layer.exceptions.map((e) => e.toLowerCase());
const SIGN_OUT = /log ?out|sign ?out/i;
const settle = (page) => page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
const statePath = (role) => join(out, 'crawl-state', `${role}@${width}.json`);

const listScript = `(() => {
  const SELECTOR = 'button, a[href], input:not([type=hidden]), textarea, select, summary, [role=button], [role=tab], [role=menuitem], [role=option], [role=checkbox], [role=radio], [role=switch], [role=combobox]';
  const shown = (el) => el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) !== false && el.getBoundingClientRect().width > 1;
  const dialogs = [...document.querySelectorAll('[role=dialog], dialog[open], [aria-modal=true]')].filter(shown);
  const scope = dialogs.at(-1) ?? document.body;
  const seen = new Set();
  window.__uiAuditControls = [];
  const found = [];
  for (const el of scope.querySelectorAll(SELECTOR)) {
    if (!shown(el) || el.parentElement?.closest(SELECTOR)) continue;
    const tag = el.tagName.toLowerCase();
    const type = tag === 'input' ? el.type : '';
    const name = (el.getAttribute('aria-label') || el.innerText || el.placeholder || el.name || el.title || '').replace(/\\s+/g, ' ').trim().replace(/\\d+/g, 'n').slice(0, 40);
    const control = [tag, type, el.getAttribute('role') || ''].filter(Boolean).join(':') + ' "' + name + '"';
    if (seen.has(control)) continue;
    seen.add(control);
    window.__uiAuditControls.push(el);
    const text = tag === 'textarea' || (tag === 'input' && !['checkbox', 'radio', 'file', 'button', 'submit', 'reset'].includes(type));
    found.push({
      control, name,
      disabled: Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true',
      kind: type === 'file' ? 'file' : tag === 'select' ? 'select' : text ? (type === 'number' ? 'number' : 'text') : 'click',
      external: tag === 'a' && new URL(el.href, location.href).origin !== location.origin,
    });
  }
  return { found, dialogs: dialogs.length };
})()`;
const snapScript = `(() => ({
  url: location.pathname + location.search + location.hash,
  text: document.body.innerText,
  value: [...document.querySelectorAll('input, textarea, select, [aria-checked], [aria-expanded], [aria-selected], [aria-pressed]')]
    .map((el) => [el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value ?? '', el.getAttribute('aria-checked'), el.getAttribute('aria-expanded'), el.getAttribute('aria-selected'), el.getAttribute('aria-pressed')].join()).join('~'),
}))()`;

const browser = await chromium.launch();
const signedIn = new Set();
async function signInRole(role) {
  const account = layer.accounts.find((a) => a.role === role && (!a.instance || a.instance === instance.name));
  if (!account) throw new Error(`no account for ${role}`);
  const creds = { $USER: process.env[account.userEnv], $PASSWORD: process.env[account.passwordEnv] };
  const context = await browser.newContext();
  context.setDefaultTimeout(15000);
  try {
    const page = await context.newPage();
    await page.goto(instance.url + signIn.url);
    for (const [selector, value] of Object.entries(signIn.fill)) await page.fill(selector, creds[value] ?? value);
    await page.locator(signIn.submit).click();
    await page.locator(signIn.ready).waitFor();
    await settle(page);
    mkdirSync(dirname(statePath(role)), { recursive: true });
    await context.storageState({ path: statePath(role) });
    chmodSync(statePath(role), 0o600);
    signedIn.add(role);
  } finally {
    await context.close();
  }
}

class SignedOut extends Error {}

async function open(context, item) {
  const page = await context.newPage();
  const seen = { requests: [], console: [], calls: 0 };
  page.on('console', (m) => m.type() === 'error' && seen.console.push(m.text().slice(0, 200)));
  page.on('pageerror', (e) => seen.console.push(e.message.slice(0, 200)));
  page.on('request', (r) => ['xhr', 'fetch'].includes(r.resourceType()) && seen.calls++);
  page.on('response', (r) => {
    const bad = classifyRequest({ url: r.url(), status: r.status() }, options);
    if (bad) seen.requests.push(`${bad.kind} ${r.request().method()} ${new URL(r.url()).pathname}`);
  });
  await page.goto(instance.url + item.url);
  await settle(page);
  if (isSignedOut(page.url(), signIn.url)) throw new SignedOut();
  for (const step of item.reach) {
    if (step.click) await page.locator(step.click).first().click();
    if (step.fill) await page.locator(step.fill).first().fill(step.value ?? 'audit');
    if (step.press) await page.keyboard.press(step.press);
    if (step.wait) await (typeof step.wait === 'number' ? page.waitForTimeout(step.wait) : page.locator(step.wait).first().waitFor());
    if (step.goto) await page.goto(instance.url + step.goto);
    await settle(page);
  }
  return { page, seen };
}

async function operate(page, control, index) {
  const handle = (await page.evaluateHandle((i) => window.__uiAuditControls[i], index)).asElement();
  if (control.kind === 'text' || control.kind === 'number') {
    await handle.fill(control.kind === 'number' ? '5' : 'audit', { timeout: 3000 });
    await page.keyboard.press('Tab');
  } else if (control.kind === 'select') {
    const values = await handle.evaluate((el) => [...el.options].filter((o) => !o.disabled && o.value !== el.value).map((o) => o.value));
    if (values.length) await handle.selectOption(values[0], { timeout: 3000 });
  } else {
    await handle.click({ timeout: 3000 });
  }
}

async function crawlState(context, item, write) {
  const base = { screen: item.screen, state: item.state, role: item.role, width, instance: instance.name };
  let first;
  try {
    first = await open(context, item);
  } catch (error) {
    if (error instanceof SignedOut) throw error;
    return write({ ...base, result: 'unreached', reason: error.message.split('\n')[0] });
  }
  const { found } = await first.page.evaluate(listScript);
  await first.page.close();
  let shots = 0;
  for (const control of found) {
    const row = { ...base, control: control.control };
    const skip = control.external ? 'external link' : control.kind === 'file' ? 'file input' : SIGN_OUT.test(control.name) ? 'signs out'
      : exceptions.some((e) => control.control.toLowerCase().includes(e)) ? 'exception' : null;
    if (skip) { write({ ...row, result: 'skipped', reason: skip }); continue; }
    if (control.disabled) { write({ ...row, result: 'disabled' }); continue; }
    let page;
    try {
      const opened = await open(context, item);
      page = opened.page;
      const now = await page.evaluate(listScript);
      const index = now.found.findIndex((c) => c.control === control.control);
      if (index < 0) { write({ ...row, result: 'failed', reason: 'not there on a second visit' }); continue; }
      const before = await page.evaluate(snapScript);
      opened.seen.requests.length = opened.seen.console.length = opened.seen.calls = 0;
      await operate(page, control, index);
      await page.waitForTimeout(600);
      await settle(page);
      const after = await page.evaluate(snapScript);
      const dialogs = (await page.evaluate(listScript)).dialogs;
      const changes = [
        ...['url', 'text', 'value'].filter((k) => before[k] !== after[k]),
        ...(dialogs !== now.dialogs ? ['dialog'] : []),
        ...(opened.seen.calls ? ['request'] : []),
      ];
      const result = { ...row, result: changes.length ? 'changed' : 'nothing', changes, requests: [...new Set(opened.seen.requests)], console: [...new Set(opened.seen.console)] };
      if (dialogs > now.dialogs) {
        result.screenshot = `${item.role}/${item.screen}/${item.state}-${++shots}@${width}.png`;
        mkdirSync(dirname(join(dir, result.screenshot)), { recursive: true });
        await page.screenshot({ path: join(dir, result.screenshot) });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        result.escape = (await page.evaluate(listScript)).dialogs < dialogs ? 'closes' : 'stays';
      }
      write(result);
      if (isSignedOut(page.url(), signIn.url)) signedIn.delete(item.role);
    } catch (error) {
      if (error instanceof SignedOut) throw error;
      write({ ...row, result: 'failed', reason: error.message.split('\n')[0] });
    } finally {
      await page?.close().catch(() => {});
    }
  }
  write({ ...base, done: true });
}

const key = (r) => `${r.screen}/${r.state}`;
let stopped = '';
try {
  for (const role of [...new Set(states.map((s) => s.role))]) {
    const file = fileOf(role, width);
    const kept = read(file);
    const done = new Set(kept.filter((r) => r.done || (r.result === 'unreached' && !r.retry)).map(key));
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, kept.filter((r) => done.has(key(r))).map((r) => `${JSON.stringify(r)}\n`).join(''));
    const write = (row) => appendFileSync(file, `${JSON.stringify(row)}\n`);
    let signedOutInARow = 0;
    for (const item of states.filter((s) => s.role === role && !done.has(key(s)))) {
      if (Date.now() > deadline) { stopped = `stopped after ${minutes} min — run again to continue`; break; }
      if (/:\w/.test(item.url)) { write({ screen: item.screen, state: item.state, role, width, instance: instance.name, result: 'unreached', reason: 'no param' }); continue; }
      for (let attempt = 0; attempt < 2; attempt++) {
        let context;
        try {
          if (!signedIn.has(role)) await signInRole(role);
          context = await browser.newContext({ viewport: { width, height: 900 }, storageState: statePath(role) });
          context.setDefaultTimeout(8000);
          await context.route((url) => url.origin === new URL(instance.url).origin, (route) => (route.request().method() === 'DELETE' ? route.fulfill({ status: 204, body: '' }) : route.fallback()));
          const rows = [];
          await crawlState(context, item, (row) => rows.push(row));
          rows.forEach(write);
          signedOutInARow = 0;
          break;
        } catch (error) {
          signedIn.delete(role);
          if (attempt === 1 || !(error instanceof SignedOut)) {
            signedOutInARow++;
            write({ screen: item.screen, state: item.state, role, width, instance: instance.name, result: 'unreached', reason: error instanceof SignedOut ? 'signed out' : `sign-in failed: ${error.message.split('\n')[0]}`, retry: true });
            break;
          }
        } finally {
          await context?.close().catch(() => {});
        }
      }
      if (signedOutInARow >= 2) { stopped = `${role}: signed out twice in a row — run again after you check the account`; break; }
    }
  }
} finally {
  await browser.close();
  for (const role of new Set(states.map((s) => s.role))) rmSync(statePath(role), { force: true });
}

if (stopped) console.log(`CRAWL: ${stopped}`);
summary().forEach((line) => console.log(line));
