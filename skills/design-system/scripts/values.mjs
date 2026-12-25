#!/usr/bin/env node
// usage: values.mjs [--out <dir>]      run in the project
// Lists the style values of the project: each literal value by family, each variable with
// its uses, and each raw value. A value is raw when its file is not in the tokens layer and
// (a) it is a literal, or (b) the file is in domain, pages or no layer and it sets the look
// of an element, even with a token: a page holds no look.
// Reads .css .scss .less, <style> blocks, Angular `styles`, style attributes and classes.
// With --out it writes <dir>/values.json. No browser.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitRoot, layerOrExit } from './lib/layer.mjs';
import { scan, valuesLines } from './lib/values.mjs';

const args = process.argv.slice(2);
const out = args[0] === '--out' ? args[1] : undefined;
if (args.length && (!out || args.length !== 2)) {
  console.error('usage: values.mjs [--out <dir>]');
  process.exit(2);
}
const root = gitRoot();
const values = scan(root, layerOrExit(root));
if (out) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'values.json'), `${JSON.stringify(values, null, 2)}\n`);
}
for (const line of valuesLines(values)) console.log(line);
