#!/usr/bin/env node
// usage: workshop.mjs status [--dir <d>] [--out <dir>] | build [--dir <d>] --out <dir> | running --out <dir>      run in the project
// Finds the workshop: each directory .storybook with a main file. A workshop of React Native
// that runs only on a device has no static build: it is named, and it is not the workshop. `build` runs its build
// command with the output directory <dir>/workshop and writes <dir>/workshop.json, with a
// hash of the project files in `sources`; it needs
// the approval of the design. With more than one workshop, --dir names the one to use.
// `running` reads index.json of the workshop at `workshop.url` of the layer, the one that a person has open:
// it fails with the text of the server when that is no story index, and when a built story is not in it.
// With no url it prints NOT CHECKED and exits 0.
// Exit 1: the workshop does not build, there is none to build, there is no approval, or the running one fails.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { detect } from './lib/detect.mjs';
import { gitRoot, layerOrExit } from './lib/layer.mjs';
import { SUPPORTED, buildEnv, chooseWorkshop, countStories, findWorkshops, lastLine, onDeviceWorkshops, running, sourceHash, withOutput } from './lib/workshop.mjs';
import { jsonOrNull } from './lib/io.mjs';
import { options, stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';

const [command, ...rest] = process.argv.slice(2);
const usage = () => stop('usage: workshop.mjs status [--dir <d>] [--out <dir>] | build [--dir <d>] --out <dir> | running --out <dir>', 2);
const flags = options(rest, ['--dir', '--out']) ?? usage();
if (Object.values(flags).includes('')) usage();
const out = flags['--out'];
if (!['status', 'build', 'running'].includes(command) || (command !== 'status' && !out) || (command === 'running' && flags['--dir'])) usage();

const root = gitRoot();
const layer = layerOrExit(root);
if (command === 'running') {
  const { code, line } = await running(layer.workshop?.url, join(out, 'workshop'));
  console.log(line);
  process.exit(code);
}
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
  const result = out ? jsonOrNull(join(out, 'workshop.json')) : null;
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
const done = spawnSync(withOutput(workshop.build, target), { cwd: join(root, workshop.cwd), env: buildEnv(root, workshop), shell: true, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const stories = done.status === 0 ? countStories(target) : null;
const error = done.status !== 0 ? lastLine(done.stderr ?? '') ?? lastLine(done.stdout ?? '') ?? done.error?.message ?? `exit ${done.status}` : stories === null ? `no index.json in ${join(out, 'workshop')}` : null;
// After the build: a build can make the token files again, and they are part of the hash.
const sources = sourceHash(root, layer, out);
const result = { dir: workshop.dir, version: workshop.version, built: error === null, stories, error, sources };
writeFileSync(join(out, 'workshop.json'), `${JSON.stringify(result, null, 2)}\n`);
record('ds-workshop', join(out, 'workshop.json'));
say(result);
