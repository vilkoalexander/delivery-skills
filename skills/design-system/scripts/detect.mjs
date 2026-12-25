#!/usr/bin/env node
// usage: detect.mjs [--json]      run in the project
// Names the stack from the dependency files and the file types: framework, styling,
// component library, workshop, lint. It reads each package.json at most three directories
// below the root. A framework with no reader ends the line with "stack: unknown".
import { detect, stackLine } from './lib/detect.mjs';
import { gitRoot } from './lib/layer.mjs';

const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== '--json')) {
  console.error('usage: detect.mjs [--json]');
  process.exit(2);
}
const stack = detect(gitRoot());
console.log(args.length ? JSON.stringify(stack, null, 2) : stackLine(stack));
