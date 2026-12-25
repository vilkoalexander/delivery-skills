#!/usr/bin/env node
// usage: proposal.mjs draft|build|check --out <dir>      run in the project
// The stage `design`. draft takes the values and the inventory again and writes
// proposal.draft.json with to-decide.json: each question has a closed set of choices.
// The agent answers in <dir>/decisions.json. build checks the answers and writes
// proposal.json; no line of it is typed by the agent. check fails when a line of
// proposal.json comes from a value or a component that the repository no longer has.
import { mkdirSync } from 'node:fs';
import { gitRoot } from './lib/layer.mjs';
import { build, check, draft } from './lib/proposal.mjs';
import { stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';

const [command, ...args] = process.argv.slice(2);
if (!['draft', 'build', 'check'].includes(command) || args.length !== 2 || args[0] !== '--out') stop('usage: proposal.mjs draft|build|check --out <dir>');
const out = args[1];
const root = gitRoot();
mkdirSync(out, { recursive: true });
if (command === 'draft') for (const line of draft(root, out)) console.log(line);
if (command === 'build') {
  const done = build(root, out);
  for (const line of done.problems) console.error(line);
  for (const line of done.lines) console.log(line);
  process.exit(done.code);
}
if (command === 'check') {
  const problems = check(root, out);
  for (const line of problems) console.error(line);
  process.exit(problems.length ? (problems[0].startsWith('COULD NOT RUN') ? 1 : 2) : 0);
}
