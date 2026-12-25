#!/usr/bin/env node
// usage: story.mjs --out <dir> [--capture <dir>] [--screens <n>]      run in the project, after proposal.mjs draft
// Writes <dir>/story.html: real screens of the app, from the capture of ui-audit, with a
// marker on each element that shows a principle of the guide. The markers come from the
// near values of the draft and from the elements of the inventory; the answers in
// decisions.json give the "after" of a merge. The page needs no host and no running app.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { find } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { readJson, readJsonl, stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';
import { STEPS, story } from './lib/story.mjs';

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const out = flag('--out');
const count = Number(flag('--screens') ?? 3);
if (!out || args.length % 2 || !Number.isInteger(count) || count < 1) stop('usage: story.mjs --out <dir> [--capture <dir>] [--screens <n>]');
const read = (name, need) => {
  const file = join(out, name);
  if (!existsSync(file)) return need ? stop(`COULD NOT RUN: no ${name} — ${need}`, 1) : null;
  return readJson(file);
};
const draft = read('proposal.draft.json', 'run proposal.mjs draft first');
const inventory = read('inventory.json', 'run scorecard.mjs first');
const decisions = read('decisions.json') ?? [];

let capture = flag('--capture');
if (!capture) {
  const found = find('ui-capture');
  if (!found) stop('COULD NOT RUN: no capture of ui-audit — run its capture step, or pass --capture <dir>. guide.mjs gives the guide with no screens.', 1);
  capture = found.file;
}
const log = join(capture, 'capture/capture.jsonl');
if (!existsSync(log)) stop(`COULD NOT RUN: no ${log}`, 1);
const rows = readJsonl(log, { tolerant: true })
  .filter((row) => row.status === 'ok' && row.snapshot && existsSync(join(capture, 'capture', row.snapshot)));
if (!rows.length) stop('COULD NOT RUN: the capture holds no copy of a screen — it is older than this version; run the capture step of ui-audit again', 1);
// The screens with the most on them show the most.
const screens = rows.map((row) => ({ name: `${row.screen} · ${row.state}`, html: readFileSync(join(capture, 'capture', row.snapshot), 'utf8') }))
  .sort((a, b) => b.html.length - a.html.length || (a.name < b.name ? -1 : 1)).slice(0, count);
const lessons = JSON.parse(readFileSync(join(import.meta.dirname, '../guide/lessons.json'), 'utf8'));
writeFileSync(join(out, 'story.html'), story({ screens, draft, decisions, inventory, lessons }));
console.log(`STORY: ${screens.length} of ${rows.length} screens, ${STEPS.length} steps — ${join(out, 'story.html')}`);
