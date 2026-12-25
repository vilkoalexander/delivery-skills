#!/usr/bin/env node
// usage: chunks.mjs --out <dir> [--dir <d>] | chunks.mjs gate      run in the project
// The stage `build`. Turns the approved proposal into <dir>/chunks.json, the plan that
// chunked-delivery runs: the workshop, one chunk for each token family that changes, one
// for each base component and pattern, in the order to build. Each `does` and `verify`
// sentence is built here from the proposal, the inventory and the scorecard; the agent
// types none. With more than one workshop and no workshop.json, --dir names the one to use. `gate` prints the step of the static gate that runs the meter, and exits 1
// when no workspace of delivery.json runs it on a file of the layer. Each command has the
// path of the plugin on this computer. The script edits no file of the project.
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { NEEDS, SUPPORTED, chunkList, gate, placeOf } from './lib/chunks.mjs';
import { sha } from './lib/io.mjs';
import { detect } from './lib/detect.mjs';
import { gitRoot, layerOrExit } from './lib/layer.mjs';
import { check } from './lib/proposal.mjs';
import { options, readJson, stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';

const args = process.argv.slice(2);
const usage = () => stop('usage: chunks.mjs --out <dir> [--dir <d>] | chunks.mjs gate', 2);
const isGate = args.length === 1 && args[0] === 'gate';
const flags = isGate ? {} : options(args, ['--out', '--dir']) ?? usage();
if (Object.values(flags).includes('')) usage();
const out = flags['--out'];
if (!isGate && !out) usage();
const root = gitRoot();
if (isGate) { gate(root, stop); process.exit(0); }

const approved = spawnSync(process.execPath, [join(import.meta.dirname, 'state.mjs'), 'require', 'design', '--out', out], { stdio: ['ignore', 'inherit', 'inherit'] });
if (approved.status !== 0) process.exit(approved.status ?? 1);
const layer = layerOrExit(root);
const problems = check(root, out);
if (problems.length) stop(problems.join('\n'), problems[0].startsWith('COULD NOT RUN') ? 1 : 2);
for (const name of NEEDS) if (!existsSync(join(out, name))) stop(`COULD NOT RUN: no ${name} in ${out} — run scorecard.mjs first`, 1);

const read = (name) => readJson(join(out, name));
const proposal = read('proposal.json');
const workshop = existsSync(join(out, 'workshop.json')) ? read('workshop.json') : null;
if (workshop?.built !== true && !SUPPORTED.includes(proposal.stack)) stop(`COULD NOT RUN: Storybook has no support for the stack ${proposal.stack} — the proposal is the result`, 1);

const stack = detect(root);
const place = placeOf(root, layer, stack, workshop, flags['--dir']);
if (place.error) stop(place.error, 2);

const made = chunkList({ proposal, inventory: read('inventory.json'), scorecard: read('scorecard.json'), values: read('values.json'), layer, stack, workshop, ...place, out });
// No date in the file: the same proposal and the same workshop must give the same bytes.
const hash = sha(join(out, 'proposal.json'));
writeFileSync(join(out, 'chunks.json'), `${JSON.stringify({ proposal: hash, chunks: made.chunks, notPlanned: made.notPlanned }, null, 2)}\n`);
record('ds-chunks', join(out, 'chunks.json'));
for (const line of made.lines) console.log(line);
