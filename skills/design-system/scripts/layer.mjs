#!/usr/bin/env node
// The project's design-system layer, .delivery-skills/design-system.json: which directory
// is which layer, what is product code, which component replaces which raw element, which
// states a component must show. Everything project-specific comes from here.
//
//   node layer.mjs check    validate; silent when fine, exit 2 with one reason line per problem
//   node layer.mjs json     the layer with defaults applied, as JSON on stdout
//
//   DESIGN_SYSTEM_LAYER   path of the file (default: <git root>/.delivery-skills/design-system.json)
//
// With no file the defaults apply: no directory has a layer, and the scripts sort by signals.
import { gitRoot } from '../../delivery-pipeline/scripts/lib/cli.mjs';
import { layerOrExit } from './lib/layer.mjs';

const [command, ...rest] = process.argv.slice(2);
if (!['check', 'json'].includes(command) || rest.length) {
  console.error('usage: layer.mjs check | json');
  process.exit(2);
}
const layer = layerOrExit(gitRoot());
if (command === 'json') console.log(JSON.stringify(layer, null, 2));
