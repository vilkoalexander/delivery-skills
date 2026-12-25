#!/usr/bin/env node
// usage: page.mjs --out <dir>      run in the project
// Writes <dir>/proposal.html from <dir>/proposal.json: one file with no script and no
// request to another host, so the owner can open it from the disk or as an artifact.
// The page is for a person who did not see the run: what to decide comes first, the full data last.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { page } from './lib/page.mjs';
import { readJson, stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--out') stop('usage: page.mjs --out <dir>');
const source = join(args[1], 'proposal.json');
if (!existsSync(source)) stop('COULD NOT RUN: no proposal.json — run proposal.mjs build first', 1);
const proposal = readJson(source);
const answers = join(args[1], 'decisions.json');
let decisions = [];
try { if (existsSync(answers)) decisions = [].concat(JSON.parse(readFileSync(answers, 'utf8'))); } catch { decisions = []; }
writeFileSync(join(args[1], 'proposal.html'), page(proposal, decisions.filter((d) => d && typeof d.id === 'string')));
console.log(`PAGE: ${join(args[1], 'proposal.html')}`);
