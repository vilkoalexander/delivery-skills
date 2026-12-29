import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { SKIP_DIR } from '../../../delivery-pipeline/scripts/lib/ui/templates.mjs';
import { projectFiles } from './values.mjs';
import { above, jsonOrNull, quote } from './io.mjs';

export const SUPPORTED = ['angular', 'react'];
const MAIN = /^main\.[cm]?[jt]sx?$/;
export const NATIVE_WEB = '@storybook/react-native-web-vite';
export const DEVICE_DIR = '.rnstorybook';
// The on-device Storybook generates this file in its config directory.
const DEVICE_FILE = /^storybook\.requires\./;
const BUILD_NAMES = ['build-storybook', 'storybook:build', 'storybook-build', 'build:storybook'];
const BUILD_COMMAND = /^(?:(?:npx|pnpm|yarn) )?(?:storybook build|sb build|ng run [^\s:]+:build-storybook|nx (?:run )?[^\s:]+:build-storybook|nx build-storybook \S+)(?: |$)/;
// The script name goes to a shell, and the output directory goes to the end of the command.
const SAFE_NAME = /^[\w:.-]+$/;
const ONE_COMMAND = /^[^;&|`$<>\n]*$/;
const RUNNING_MS = 10000;

function frameworkOf(text) {
  const at = text.search(/\bframework\b/);
  const name = at === -1 ? null : text.slice(at).match(/@storybook\/([a-z0-9-]+)/)?.[1];
  if (!name) return null;
  return name.includes('react-native-web') ? 'react-native-web' : name === 'react-native' ? 'react-native' : name.includes('angular') ? 'angular' : /react|nextjs/.test(name) ? 'react' : name;
}

// The package of the workshop first, then each package above it: in a monorepo the scripts are in a workspace root.
const packages = (root, dir) => above(dir).map((cwd) => ({ cwd, body: jsonOrNull(join(root, cwd, 'package.json')) ?? {} }));

function scriptOf(root, dir) {
  for (const { cwd, body } of packages(root, dir)) {
    const scripts = Object.entries(body.scripts ?? {}).filter(([name, command]) => SAFE_NAME.test(name) && typeof command === 'string');
    const script = scripts.find(([name]) => BUILD_NAMES.includes(name)) ?? scripts.find(([, command]) => BUILD_COMMAND.test(command.trim()) && ONE_COMMAND.test(command));
    if (script) return { name: script[0], cwd };
  }
  return null;
}

function buildOf(root, dir, layer) {
  if (layer.workshop?.build) return { build: layer.workshop.build, cwd: '.' };
  const script = scriptOf(root, dir);
  // --no-install: a workshop that is not installed must fail, not come from the network.
  return script ? { build: `npm run ${script.name}`, cwd: script.cwd } : { build: 'npx --no-install storybook build', cwd: dir };
}

// The package file with the build script of the workshop; with no such script, the nearest package file.
export function packageFileOf(root, dir) {
  const at = scriptOf(root, dir)?.cwd ?? above(dir).find((cwd) => existsSync(join(root, cwd, 'package.json'))) ?? '.';
  return join(at, 'package.json');
}

function versionOf(root, dir) {
  for (const { body } of packages(root, dir)) {
    const deps = { ...body.peerDependencies, ...body.dependencies, ...body.devDependencies };
    const range = deps.storybook ?? Object.entries(deps).find(([name]) => name.startsWith('@storybook/'))?.[1];
    if (range !== undefined) return String(range).match(/\d+(\.\d+)*/)?.[0] ?? String(range);
  }
  return 'unknown';
}

function configDirs(root) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || SKIP_DIR.has(entry.name)) continue;
      if (!['.storybook', DEVICE_DIR].includes(entry.name)) { if (!entry.name.startsWith('.')) walk(join(dir, entry.name)); continue; }
      const files = readdirSync(join(dir, entry.name));
      const main = files.find((name) => MAIN.test(name));
      const framework = main ? frameworkOf(readFileSync(join(dir, entry.name, main), 'utf8')) : null;
      const onDevice = entry.name === DEVICE_DIR || framework === 'react-native' || files.some((name) => DEVICE_FILE.test(name));
      if (main || onDevice) found.push({ dir: relative(root, dir) || '.', config: relative(root, join(dir, entry.name)), main, framework, onDevice });
    }
  };
  walk(root);
  return found.sort((a, b) => a.dir.localeCompare(b.dir));
}

export function findWorkshops(root, layer) {
  return configDirs(root).filter((entry) => !entry.onDevice)
    .map(({ dir, config, main, framework }) => ({ dir, config: join(config, main), framework, version: versionOf(root, dir), ...buildOf(root, dir, layer) }));
}

export const onDeviceWorkshops = (root) => configDirs(root).filter((entry) => entry.onDevice).map(({ dir, config }) => ({ dir, config }));

// The workshop to use, or the line and the exit code that say why there is no one workshop.
export function chooseWorkshop(root, all, dir) {
  const named = dir && (relative(root, resolve(dir)) || '.');
  const names = all.map((workshop) => workshop.dir).join(', ');
  if (named && !all.some((workshop) => workshop.dir === named)) return { error: `WORKSHOP: no workshop in ${named} (found: ${names})` };
  if (!named && all.length > 1) return { error: `WORKSHOP: ${all.length} workshops, give --dir: ${names}` };
  return { workshop: named ? all.find((entry) => entry.dir === named) : all[0] };
}

// npm gives a flag to the script only after "--".
export const withOutput = (build, target) => `${build}${/^npm run /.test(build) && !build.includes(' -- ') ? ' --' : ''} --output-dir ${quote(target)}`;
export const lastLine = (text) => text.replace(/\u001b\[[0-9;]*m/g, '').split('\n').map((line) => line.trim()).filter(Boolean).at(-1)?.slice(0, 200);

// The files below `out` are not a part of it: a build or a shoot must not change the hash.
export function sourceHash(root, layer, out) {
  const made = out ? `${relative(root, resolve(out))}/` : null;
  const hash = createHash('sha256');
  for (const file of projectFiles(root, layer)) {
    if (made && file.startsWith(made)) continue;
    const body = readFileSync(join(root, file));
    hash.update(`${file}\0${body.length}\0`).update(body);
  }
  return hash.digest('hex');
}

const storiesOf = (index) => (index?.entries && typeof index.entries === 'object' ? Object.values(index.entries).filter((entry) => entry?.type === 'story') : null);
export const countStories = (target) => storiesOf(jsonOrNull(join(target, 'index.json')))?.length ?? null;

// Nx refuses to cache an output directory that is outside its workspace, and then the build fails.
export const buildEnv = (root, workshop) => ([...above(workshop.cwd), ...above(workshop.dir)].some((dir) => existsSync(join(root, dir, 'nx.json'))) ? { ...process.env, NX_SKIP_NX_CACHE: 'true' } : process.env);

// The workshop that a person has open, against the built one in target: { code, line }.
// A dev server answers index.json with the text of its error when a story file does not parse.
export async function running(url, target) {
  if (!url) return { code: 0, line: 'RUNNING: NOT CHECKED — the layer has no workshop url' };
  const built = storiesOf(jsonOrNull(join(target, 'index.json')));
  if (!built) return { code: 1, line: `COULD NOT RUN: no index.json in ${target} — build the workshop first` };
  const address = `${url.replace(/\/+$/, '')}/index.json`;
  let status;
  let text;
  try {
    const response = await fetch(address, { signal: AbortSignal.timeout(RUNNING_MS) });
    [status, text] = [response.status, await response.text()];
  } catch (error) {
    return { code: 1, line: `RUNNING: ${address} does not answer — ${error.cause?.code ?? error.message}` };
  }
  let index = null;
  try { index = JSON.parse(text); } catch { /* the text of an error */ }
  const there = status === 200 ? storiesOf(index) : null;
  if (!there) return { code: 1, line: `RUNNING: ${address} is not a story index — ${text.replace(/\u001b\[[0-9;]*m/g, '').replace(/\s+/g, ' ').trim().slice(0, 400) || `status ${status}`}` };
  const ids = new Set(there.map((entry) => entry.id));
  const missing = built.map((entry) => entry.id).filter((id) => !ids.has(id));
  return missing.length
    ? { code: 1, line: `RUNNING: ${missing.length} of the ${built.length} built stories are not in ${url}: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? `, ${missing.length - 5} more` : ''}` }
    : { code: 0, line: `RUNNING: ${url} has each of the ${built.length} built stories` };
}
