#!/usr/bin/env node
// usage: scorecard.mjs --out <dir> [--before <dir of an older scorecard>]      run in the project
// Scores the design system against CHECKLIST.md. It takes the values and the inventory
// again on each run and writes them, with scorecard.json and to-judge.json, to <dir>.
// The judged lines and the layer of each unsorted component come from <dir>/judged.json,
// which the agent writes; a row that the script cannot accept is refused with exit 2.
// A line that needs the workshop is decided from workshop.json and stories.json in <dir>,
// which workshop.mjs and stories.mjs write. Without them, with stories older than the
// workshop, or with code that changed after the build, the line is not-measured, never pass.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitRoot } from './lib/layer.mjs';
import { lines, score } from './lib/scorecard.mjs';
import { stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const out = flag('--out');
const beforeDir = flag('--before');
if (!out || args.length !== (args.includes('--before') ? 4 : 2) || (args.includes('--before') && !beforeDir)) stop('usage: scorecard.mjs --out <dir> [--before <dir of an older scorecard>]');
let before = null;
if (beforeDir) {
  try { before = JSON.parse(readFileSync(join(beforeDir, 'scorecard.json'), 'utf8')); } catch { stop(`SCORECARD: no scorecard.json in ${beforeDir} — --before names the directory of an older scorecard`); }
}
mkdirSync(out, { recursive: true });
for (const line of lines(score(gitRoot(), out), before)) console.log(line);
