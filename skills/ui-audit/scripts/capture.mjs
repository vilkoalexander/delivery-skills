// usage: capture.mjs --map <map> --out <dir> [--area A] [--role R] [--instance I] [--fresh]
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { censusScript, classifyRequest, geometryScript, isSignedOut, overflowScript, rawKeys, snapshotScript, stylesScript, resultPath } from './checks.mjs';

const here = import.meta.dirname;
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const [mapPath, out] = [flag('--map'), flag('--out')];
if (!mapPath || !out) {
  console.error('usage: capture.mjs --map <map> --out <dir> [--area A] [--role R] [--instance I] [--fresh]');
  process.exit(2);
}

const sh = (cmd, argv) => spawnSync(cmd, argv, { encoding: 'utf8' });
const need = (r) => {
  if (r.status === 0) return r.stdout;
  process.stderr.write(r.stderr || r.stdout);
  process.exit(r.status ?? 1);
};
need(sh(process.execPath, [join(here, 'layer.mjs'), 'check', '--env']));
const layer = JSON.parse(need(sh(process.execPath, [join(here, 'layer.mjs'), 'json'])));
const filters = ['--area', '--role'].flatMap((f) => (flag(f) ? [f, flag(f)] : []));
const states = need(sh(process.execPath, [join(here, 'map.mjs'), 'states', mapPath, ...filters])).split('\n').filter(Boolean).map((l) => JSON.parse(l));

const browserDir = need(sh('bash', [join(here, 'browser.sh'), 'path'])).trim();
if (!existsSync(join(browserDir, 'node_modules/playwright'))) {
  console.log(`CAPTURE: browser not installed — run bash ${join(here, 'browser.sh')} ensure`);
  process.exit(1);
}
const load = createRequire(join(browserDir, 'node_modules/x.js'));
const { chromium } = load('playwright');
const { AxeBuilder } = load('@axe-core/playwright');

const instance = flag('--instance') ? layer.instances.find((i) => i.name === flag('--instance')) : layer.instances[0];
if (!instance) {
  console.error(`CAPTURE: unknown instance ${flag('--instance')}`);
  process.exit(2);
}
const { signIn } = layer;
const options = { signInUrl: signIn.url, ignoreHosts: layer.ignoreHosts };
const file = join(out, 'capture/capture.jsonl');
const key = (r) => resultPath(r.screen, r.state, r.role, r.width);
const parse = () => (existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n').flatMap((l) => {
  try { return l ? [JSON.parse(l)] : []; } catch { return []; }
});
const mine = new Set(states.flatMap((s) => layer.viewports.map((width) => key({ ...s, width }))));
const retry = (r) => r.status === 'UNREACHED' && /^(signed out|timed out)/.test(r.reason ?? '');
let kept = parse().filter((r) => !(retry(r) && mine.has(key(r))));
if (args.includes('--fresh')) {
  if (filters.length) for (const k of mine) rmSync(join(out, 'capture', `${k}.png`), { force: true });
  else rmSync(join(out, 'capture'), { recursive: true, force: true });
  kept = filters.length ? kept.filter((r) => !mine.has(key(r))) : [];
}
const other = kept.find((r) => r.instance !== instance.name);
if (other) {
  console.error(`CAPTURE: ${out} holds results of instance ${other.instance ?? '(none)'} — use --fresh with no filter, or another --out`);
  process.exit(2);
}
mkdirSync(dirname(file), { recursive: true });
writeFileSync(`${file}.tmp`, kept.map((r) => `${JSON.stringify(r)}\n`).join(''));
renameSync(`${file}.tmp`, file);
const done = new Set(kept.map(key));

const signedIn = new Set();
const resigned = new Set();
const suspect = new Map();
const dead = new Map();
const live = new Set();
const statePath = (role) => join(out, 'state', `${role}.json`);
const settle = (page) => page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
const browser = await chromium.launch();
const open = async (options, stop) => {
  if (stop.on) throw new Error('cancelled');
  const context = await browser.newContext(options);
  context.setDefaultTimeout(15000);
  live.add(context);
  return context;
};

async function signInRole(role, account, stop) {
  const creds = { $USER: process.env[account.userEnv], $PASSWORD: process.env[account.passwordEnv] };
  const context = await open(undefined, stop);
  try {
    const page = await context.newPage();
    await page.goto(instance.url + signIn.url);
    for (const [selector, value] of Object.entries(signIn.fill)) await page.fill(selector, creds[value] ?? value);
    await page.locator(signIn.submit).click();
    await page.locator(signIn.ready).waitFor();
    await settle(page);
    mkdirSync(dirname(statePath(role)), { recursive: true });
    if (stop.on) return;
    await context.storageState({ path: statePath(role) });
    chmodSync(statePath(role), 0o600);
    signedIn.add(role);
  } finally {
    live.delete(context);
    await context.close();
  }
}

async function capture(item, width, stop) {
  const base = { screen: item.screen, state: item.state, role: item.role, width, instance: instance.name };
  const path = resultPath(item.screen, item.state, item.role, width);
  const unreached = (reason) => ({ ...base, status: 'UNREACHED', reason });
  if (/:\w/.test(item.url)) return unreached('no param');
  if (item.write && instance.shared) return { ...base, status: 'SKIPPED', reason: 'shared' };
  if (item.write || item.reach.some((step) => !step.click)) return { ...base, status: 'WALK' };
  const account = layer.accounts.find((a) => a.role === item.role && (!a.instance || a.instance === instance.name));
  if (!account && !dead.has(item.role)) {
    console.error(`CAPTURE: no account for ${item.role}`);
    dead.set(item.role, `no account for ${item.role}`);
  }
  for (;;) {
    if (stop.on) return unreached('cancelled');
    if (dead.has(item.role)) return unreached(dead.get(item.role));
    if (!signedIn.has(item.role)) {
      try {
        await signInRole(item.role, account, stop);
      } catch (error) {
        if (stop.on) return unreached('cancelled');
        dead.set(item.role, `signed out (sign-in failed: ${error.message.split('\n')[0]})`);
        continue;
      }
    }
    const context = await open({ viewport: { width, height: 900 }, storageState: statePath(item.role) }, stop);
    try {
      const page = await context.newPage();
      const result = { ...base, console: [], requests: [] };
      const note = (r) => r && result.requests.push(r);
      page.on('console', (m) => ['error', 'warning'].includes(m.type()) && result.console.push(`${m.type()}: ${m.text()}`));
      page.on('pageerror', (e) => result.console.push(`error: ${e.message}`));
      page.on('response', (r) => note(classifyRequest({ url: r.url(), status: r.status() }, options)));
      page.on('requestfailed', (r) => note(classifyRequest({ url: r.url(), failure: r.failure()?.errorText ?? 'failed' }, options)));
      await page.goto(instance.url + item.url);
      await settle(page);
      let signedOut = isSignedOut(page.url(), signIn.url);
      for (const { click } of signedOut ? [] : item.reach) {
        const target = page.locator(click);
        await target.first().waitFor({ state: 'attached', timeout: 2000 }).catch(() => {});
        const n = await target.count();
        if (n !== 1) return unreached(`locator ${click} matched ${n}`);
        await target.click();
        await settle(page);
        signedOut = isSignedOut(page.url(), signIn.url);
        if (signedOut) break;
      }
      if (signedOut) {
        if (stop.on) return unreached('cancelled');
        if (!resigned.has(item.role)) {
          resigned.add(item.role);
          signedIn.delete(item.role);
          continue;
        }
        const first = suspect.get(item.role);
        const here = `${item.screen}/${item.state}`;
        if (first && first !== here) dead.set(item.role, 'signed out');
        else suspect.set(item.role, here);
        return unreached('signed out');
      }
      const texts = await page.evaluate(() => [...document.body.querySelectorAll('*')].filter((e) => !e.children.length).map((e) => e.textContent));
      if (stop.on) return unreached('cancelled');
      suspect.delete(item.role);
      resigned.delete(item.role);
      mkdirSync(dirname(join(out, 'capture', path)), { recursive: true });
      await page.screenshot({ path: join(out, 'capture', `${path}.png`), fullPage: true });
      const axe = (await new AxeBuilder({ page }).analyze()).violations
        .filter((v) => ['serious', 'critical'].includes(v.impact))
        .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, targets: v.nodes.slice(0, 3).map((n) => String(n.target)) }));
      if (width === layer.viewports[0]) writeFileSync(join(out, 'capture', `${path}.html`), await page.evaluate(`(() => {${snapshotScript}})()`));
      return {
        ...result,
        status: 'ok',
        screenshot: `${path}.png`,
        ...(width === layer.viewports[0] ? { snapshot: `${path}.html` } : {}),
        axe,
        overflow: await page.evaluate(`(() => {${overflowScript}})()`),
        ...(width === layer.viewports[0] ? { styles: await page.evaluate(`(() => {${stylesScript}})()`) } : {}),
        census: await page.evaluate(`(() => {${censusScript}})()`),
        geometry: await page.evaluate(`(() => {${geometryScript}})()`),
        rawKeys: rawKeys(texts, layer.i18nKeyPatterns),
        brokenImages: await page.evaluate(() => [...document.images].filter((i) => i.complete && !i.naturalWidth).map((i) => i.src)),
      };
    } catch (error) {
      return unreached(error.message.split('\n')[0]);
    } finally {
      live.delete(context);
      await context.close().catch(() => {});
    }
  }
}

let captured = 0;
try {
  for (const item of states) {
    for (const width of layer.viewports) {
      if (done.has(resultPath(item.screen, item.state, item.role, width))) continue;
      const stop = { on: false };
      const fail = (reason) => ({ screen: item.screen, state: item.state, role: item.role, width, instance: instance.name, status: 'UNREACHED', reason });
      const work = capture(item, width, stop).catch((e) => fail(e.message.split('\n')[0]));
      let timer;
      const deadline = new Promise((resolve) => {
        timer = setTimeout(() => {
          stop.on = true;
          resolve(null);
        }, 45000);
      });
      let row = await Promise.race([work, deadline]);
      clearTimeout(timer);
      if (!row) {
        await Promise.all([...live].map((c) => c.close().catch(() => {})));
        await work;
        row = fail('timed out after 45 s');
      }
      appendFileSync(file, `${JSON.stringify(row)}\n`);
      captured++;
    }
  }
} finally {
  await browser.close();
  rmSync(join(out, 'state'), { recursive: true, force: true });
}

const all = parse();
const count = (status) => all.filter((r) => r.status === status).length;
console.log(`RUN: ${captured} written, ${mine.size - captured} already done`);
console.log(`CAPTURE: ${count('ok')} ok, ${count('UNREACHED')} unreached, ${count('SKIPPED')} skipped, ${count('WALK')} to walk`);
record('ui-capture', out);
