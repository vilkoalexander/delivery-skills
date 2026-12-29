#!/usr/bin/env node
// usage: stories.mjs check | shoot [--only <a,b>] | accept [--only <a,b>] | compare --only <a,b> [--wave <c,d>] | shots --only <a,b>   --out <dir>      run in the project
// Reads the built workshop in <dir>/workshop. --only takes component names; <file>#<name> when two have one name.
//   check     one line for each base or pattern component with no story for a required state
//   shoot     a screenshot of each story at 1280 and 320 wide in <dir>/shots, and the measurements of
//             each story in <dir>/stories.json: overflow at 320, axe, keyboard, error, unstable, and
//             baseline: same, changed or none against <dir>/baseline. The shot waits for two equal frames.
//             states: <id>@1280.hover.png, the first interactive element with the pointer on it, and
//             <id>@1280.open-<n>.png, each element that opens a layer after a click, with the problem
//             that the click changed no pixel or that the layer is not visible or is cut.
//             A row with kind docs for each Docs page: ok or error, and <id>@1280.docs.png.
//             Each story is shot again in each run. --only measures the named components; a story of
//             another component keeps its earlier measurements when it was ok.
//   accept    the shots of the named components become <dir>/baseline, and their rows become baseline same
//   compare   each story against the baseline; a difference outside the named components fails
//             --wave names the components of the chunks that are built at the same time: a difference
//             there does not fail, and accept does not take it
//   shots     the path of each picture of the named components, for the reader of the pictures
// accept needs the approval of the design: the baseline is what the owner agreed to.
import { options, stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';
import { gitRoot } from './lib/layer.mjs';
import { accept, check, compare, shoot, shots } from './lib/stories.mjs';

const [command, ...rest] = process.argv.slice(2);
const usage = () => stop('usage: stories.mjs check | shoot [--only <a,b>] | accept [--only <a,b>] | compare --only <a,b> [--wave <c,d>] | shots --only <a,b>   --out <dir>', 2);
const flags = options(rest, ['--out', '--only', '--wave']) ?? usage();
const out = flags['--out'];
const names = (flag) => flags[flag]?.split(',').map((name) => name.trim()).filter(Boolean) ?? null;
const only = names('--only');
const wave = names('--wave');
if (!['check', 'shoot', 'accept', 'compare', 'shots'].includes(command) || !out || (command === 'check' && only) || (command === 'compare' && !only) || (command === 'shots' && !only?.length) || (command !== 'compare' && wave)) usage();
const root = gitRoot();
process.exit(await { check: () => check(root, out), shoot: () => shoot(root, out, only), accept: () => accept(out, only), compare: () => compare(out, only, wave ?? []), shots: () => shots(out, only) }[command]());
