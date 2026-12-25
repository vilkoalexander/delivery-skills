#!/usr/bin/env node
// The meter of the design system: four numbers that a delivery must not raise.
//
//   node measure.mjs                    METER: values <n> · elements <n> · imports <n> · states <n> · excepted <n>
//   node measure.mjs check <file>...    compares each file with the base commit; UP: <file> <kind> <before> → <after>, exit 1
//
//   DELIVERY_BASE   the commit that the change starts from (default HEAD), as the static gate has it
//
//   values     raw style values outside the tokens layer (the rule of values.mjs)
//   elements   raw elements that a base component replaces, in a file outside base and tokens
//   imports    imports against the direction of the layers, and product imports in the lower three
//   states     required states and variant values of a base or pattern component with no story
//
// The layer of a file is the one its path matches in the layer file. No number is stored:
// check reads the file at the base commit and on disk, so a number can go down and never up.
// An exception of the layer hides a row whose text "<file> <kind> <detail>" holds its match.
import { gitRoot, layerOrExit } from './lib/layer.mjs';
import { check, meter } from './lib/measure.mjs';

const [command, ...rest] = process.argv.slice(2);
if ((command !== undefined && command !== 'check') || (command === 'check' && !rest.length)) {
  console.error('usage: measure.mjs | measure.mjs check <file>...');
  process.exit(2);
}
const root = gitRoot();
const layer = layerOrExit(root);
if (command === 'check') check(root, layer, rest);
else meter(root, layer);
