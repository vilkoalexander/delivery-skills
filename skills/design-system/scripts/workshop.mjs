#!/usr/bin/env node
// usage: workshop.mjs status [--dir <d>] [--out <dir>] | build [--dir <d>] --out <dir>      run in the project
// Finds the workshop: each directory .storybook with a main file. A workshop of React Native
// that runs only on a device has no static build: it is named, and it is not the workshop. `build` runs its build
// command with the output directory <dir>/workshop and writes <dir>/workshop.json, with a
// hash of the project files in `sources`; it needs
// the approval of the design. With more than one workshop, --dir names the one to use.
// Exit 1: the workshop does not build, there is none to build, or there is no approval.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { SKIP_DIR } from '../../delivery-pipeline/scripts/lib/ui/templates.mjs';
import { detect } from './detect.mjs';
import { gitRoot, layerOrExit } from './layer.mjs';
import { projectFiles } from './values.mjs';

const SUPPORTED = ['angular', 'react'];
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
const json = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

function frameworkOf(text) {
  const at = text.search(/\bframework\b/);
  const name = at === -1 ? null : text.slice(at).match(/@storybook\/([a-z0-9-]+)/)?.[1];
  if (!name) return null;
  return name.includes('react-native-web') ? 'react-native-web' : name === 'react-native' ? 'react-native' : name.includes('angular') ? 'angular' : /react|nextjs/.test(name) ? 'react' : name;
}

// The package of the workshop first, then each package above it: in a monorepo the scripts are in a workspace root.
const above = (dir) => (dir === '.' ? ['.'] : [dir, ...above(dirname(dir))]);
const packages = (root, dir) => above(dir).map((cwd) => ({ cwd, body: json(join(root, cwd, 'package.json')) ?? {} }));

function scriptOf(root, dir) {
  for (const { cwd, body } of packages(root, dir)) {
    const scripts = Object.entries(body.scripts ?? {}).filter(([name, command]) => SAFE_NAME.test(name) && typeof command === 'string');
    const script = scripts.find(([name]) => BUILD_NAMES.includes(name)) ?? scripts.find(([, command]) => BUILD_COMMAND.test(command.trim()) && ONE_COMMAND.test(command));
    if (script) return { name: script[0], cwd };
  }
  return null;
}

function buildOf(root, dir, layer) {
  if (layer.workshop) return { build: layer.workshop.build, cwd: '.' };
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

const quote = (text) => `'${text.replaceAll("'", "'\\''")}'`;
// npm gives a flag to the script only after "--".
const withOutput = (build, target) => `${build}${/^npm run /.test(build) && !build.includes(' -- ') ? ' --' : ''} --output-dir ${quote(target)}`;
const lastLine = (text) => text.replace(/\u001b\[[0-9;]*m/g, '').split('\n').map((line) => line.trim()).filter(Boolean).at(-1)?.slice(0, 200);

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

function countStories(target) {
  const entries = json(join(target, 'index.json'))?.entries;
  return entries && typeof entries === 'object' ? Object.values(entries).filter((entry) => entry?.type === 'story').length : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  const stop = (message, code) => { console.error(message); process.exit(code); };
  const usage = () => stop('usage: workshop.mjs status [--dir <d>] [--out <dir>] | build [--dir <d>] --out <dir>', 2);
  const flags = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (!['--dir', '--out'].includes(rest[i]) || !rest[i + 1] || flags[rest[i]]) usage();
    flags[rest[i]] = rest[i + 1];
  }
  const out = flags['--out'];
  if (!['status', 'build'].includes(command) || (command === 'build' && !out)) usage();

  const root = gitRoot();
  const layer = layerOrExit(root);
  const all = findWorkshops(root, layer);
  if (!all.length) {
    const stack = detect(root);
    const [device] = onDeviceWorkshops(root);
    console.log(device ? `WORKSHOP: ${device.dir} is an on-device workshop — the checks need the web one beside it`
      : stack.native ? 'WORKSHOP: none — the first chunk adds one'
        : `WORKSHOP: none — ${stack.framework} is ${SUPPORTED.includes(stack.framework) ? 'supported' : 'not supported'}`);
    process.exit(command === 'build' ? 1 : 0);
  }
  const { workshop, error: unclear } = chooseWorkshop(root, all, flags['--dir']);
  if (unclear) stop(unclear, 2);

  const say = (result) => {
    console.log(result.built ? `WORKSHOP: built ${result.stories} stories in ${join(out, 'workshop')}` : `WORKSHOP: does not build — ${result.error}`);
    process.exit(result.built ? 0 : 1);
  };

  if (command === 'status') {
    const result = out ? json(join(out, 'workshop.json')) : null;
    if (result?.dir === workshop.dir) say(result);
    console.log(`WORKSHOP: ${workshop.dir} storybook ${workshop.version} — not built`);
    process.exit(0);
  }

  const target = resolve(out, 'workshop');
  rmSync(target, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  // The built workshop and the shots are made again in each run: git does not keep them. The baseline is kept.
  const ignore = join(out, '.gitignore');
  const kept = existsSync(ignore) ? readFileSync(ignore, 'utf8').split('\n').filter(Boolean) : [];
  const lines = ['workshop/', 'shots/'].filter((line) => !kept.includes(line));
  if (lines.length) writeFileSync(ignore, `${[...kept, ...lines].join('\n')}\n`);
  const done = spawnSync(withOutput(workshop.build, target), { cwd: join(root, workshop.cwd), shell: true, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const stories = done.status === 0 ? countStories(target) : null;
  const error = done.status !== 0 ? lastLine(done.stderr ?? '') ?? lastLine(done.stdout ?? '') ?? done.error?.message ?? `exit ${done.status}` : stories === null ? `no index.json in ${join(out, 'workshop')}` : null;
  // After the build: a build can make the token files again, and they are part of the hash.
  const sources = sourceHash(root, layer, out);
  const result = { dir: workshop.dir, version: workshop.version, built: error === null, stories, error, sources };
  writeFileSync(join(out, 'workshop.json'), `${JSON.stringify(result, null, 2)}\n`);
  record('ds-workshop', join(out, 'workshop.json'));
  say(result);
}
