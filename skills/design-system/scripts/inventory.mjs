#!/usr/bin/env node
// usage: inventory.mjs [--out <dir>]      run in the project
// Lists the components of the project with their layer, what each one imports and uses,
// its stories, the raw elements that a base component replaces, and each import that goes
// against the direction of the layers. With --out it writes <dir>/inventory.json.
// The layer of a component is the one its path matches in the layer file. With no match
// the signals decide: a product import is domain, a route is a page, a component that uses
// another one is a pattern, the rest is base. A component that nothing uses stays unsorted.
// Reads Angular and React. Another framework: no components, the elements are still counted.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { buildInventory, inventoryLines } from './lib/inventory.mjs';
import { gitRoot, layerOrExit } from './lib/layer.mjs';

const args = process.argv.slice(2);
const out = args[0] === '--out' ? args[1] : undefined;
if (args.length && (!out || args.length !== 2)) {
  console.error('usage: inventory.mjs [--out <dir>]');
  process.exit(2);
}
const root = gitRoot();
const inventory = buildInventory(root, layerOrExit(root));
if (out) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'inventory.json'), `${JSON.stringify(inventory, null, 2)}\n`);
  record('ds-inventory', join(out, 'inventory.json'));
}
for (const line of inventoryLines(inventory)) console.log(line);
