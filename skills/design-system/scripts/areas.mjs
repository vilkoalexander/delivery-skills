#!/usr/bin/env node
// usage: areas.mjs --out <dir> | areas.mjs rows <chunk id> --out <dir>      run in the project
// The stage `migrate`. Turns the meter rows of the domain and page files into <dir>/areas.json,
// the plan that chunked-delivery runs: one chunk for each area, domain before pages, the
// smallest area first. The area of a file is the area of the screens of the ui-audit map that
// show it. A file that screens of two areas show is in the area `shared`, which is first in
// its layer. A file that no screen shows has the area of its directory. An area with more than
// 25 files is split by sub directory. Each chunk names the screens that show one of its files,
// and the states of those screens that the capture does not take. Stop 2 is after the smallest
// chunk that names a screen, and that chunk is first. Each `does` and `verify` sentence is
// built here.
// `rows` prints the meter rows that the files of one chunk of areas.json still have, and
// exits 1 when there is one. Each command has the path of the plugin on this computer. The
// script edits no file of the project.
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { readJson, stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';
import { areaList, mapFile, meterRows, screensOf } from './lib/areas.mjs';
import { sha } from './lib/io.mjs';
import { gitRoot, layerOrExit } from './lib/layer.mjs';

const args = process.argv.slice(2);
const isRows = args[0] === 'rows';
const rest = isRows ? args.slice(2) : args;
if (rest.length !== 2 || rest[0] !== '--out' || !rest[1] || (isRows && (!args[1] || args[1] === '--out'))) stop('usage: areas.mjs --out <dir> | areas.mjs rows <chunk id> --out <dir>', 2);
const out = rest[1];
const root = gitRoot();
const read = readJson;

if (isRows) {
  if (!existsSync(join(out, 'areas.json'))) stop(`COULD NOT RUN: no areas.json in ${out} — run areas.mjs first`, 1);
  const chunk = (read(join(out, 'areas.json')).chunks ?? []).find((one) => one.id === args[1]);
  if (!chunk) stop(`AREAS: no chunk ${args[1]} in areas.json`, 2);
  const left = meterRows(root, layerOrExit(root), chunk.files);
  for (const row of left) console.log(`ROW: ${row.file} ${row.kind} ${row.detail}`);
  console.log(`ROWS: ${left.length}`);
  process.exit(left.length ? 1 : 0);
}

const built = spawnSync(process.execPath, [join(import.meta.dirname, 'state.mjs'), 'require', 'build', '--out', out], { stdio: ['ignore', 'inherit', 'inherit'] });
if (built.status !== 0) process.exit(built.status ?? 1);
const layer = layerOrExit(root);
const map = mapFile(root);
if (!map) stop('COULD NOT RUN: no map of ui-audit — run the UI audit to step 4 first', 1);
const screens = read(map);
if (typeof screens?.app !== 'string' || !Array.isArray(screens.screens)) stop(`${map}: needs "app" and a "screens" array`, 2);

const made = areaList({ rows: meterRows(root, layer), layer, screens: screensOf(root, screens, layer), proposal: read(join(out, 'proposal.json')), out });
// No date in the file: the same code and the same proposal must give the same bytes.
const hash = sha(join(out, 'proposal.json'));
writeFileSync(join(out, 'areas.json'), `${JSON.stringify({ proposal: hash, chunks: made.chunks }, null, 2)}\n`);
record('ds-areas', join(out, 'areas.json'));
for (const line of made.lines) console.log(line);
