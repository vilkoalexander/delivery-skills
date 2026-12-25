#!/usr/bin/env node
// usage: guide.mjs --out <dir>      run in the project, after scorecard.mjs
// Writes <dir>/guide.html: why each step of the skill exists, with pictures made from the
// values and components of this repository. The text is guide/lessons.json. The guide is
// optional: no other script reads it.
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { guide } from './lib/guide.mjs';
import { readJson, stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--out') stop('usage: guide.mjs --out <dir>');
const read = (name) => {
  const file = join(args[1], name);
  if (!existsSync(file)) stop(`COULD NOT RUN: no ${name} — run scorecard.mjs first`, 1);
  return readJson(file);
};
const { gitRoot, layerOrExit } = await import('./lib/layer.mjs');
const data = { values: read('values.json'), inventory: read('inventory.json'), scorecard: read('scorecard.json'), layer: layerOrExit(gitRoot()) };
const lessons = readJson(join(import.meta.dirname, '../guide/lessons.json'));
writeFileSync(join(args[1], 'guide.html'), guide(data, lessons));
console.log(`GUIDE: ${lessons.length} parts — ${join(args[1], 'guide.html')}`);
