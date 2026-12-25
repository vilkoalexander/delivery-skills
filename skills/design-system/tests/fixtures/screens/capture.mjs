// Stands in for capture.mjs of ui-audit in the tests: writes the rows of the file that FAKE_ROWS names.
// A row can hold `shot`, the bytes of its screenshot. FAKE_ARGS names a file that gets the arguments.
// FAKE_RECORD makes the record of capture.mjs; FAKE_WAIT is a time in ms before the rows.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { record } from '../../../../delivery-pipeline/scripts/artifacts.mjs';

const args = process.argv.slice(2);
const flag = (name) => args[args.indexOf(name) + 1];
if (process.env.FAKE_ARGS) writeFileSync(process.env.FAKE_ARGS, JSON.stringify(args));
if (!existsSync(flag('--map'))) { console.error('MAP: no map'); process.exit(2); }
if (process.env.FAKE_FAIL) { console.error(process.env.FAKE_FAIL); process.exit(1); }
if (process.env.FAKE_WAIT) await new Promise((done) => { setTimeout(done, Number(process.env.FAKE_WAIT)); });
const dir = join(flag('--out'), 'capture');
mkdirSync(dir, { recursive: true });
const rows = JSON.parse(readFileSync(process.env.FAKE_ROWS, 'utf8'));
for (const row of rows.filter((one) => one.screenshot)) {
  mkdirSync(dirname(join(dir, row.screenshot)), { recursive: true });
  writeFileSync(join(dir, row.screenshot), row.shot ?? 'a picture');
}
writeFileSync(join(dir, 'capture.jsonl'), rows.map(({ shot, ...row }) => `${JSON.stringify(row)}\n`).join(''));
if (process.env.FAKE_RECORD) record('ui-capture', flag('--out'));
console.log(`CAPTURE: ${rows.length} ok`);
