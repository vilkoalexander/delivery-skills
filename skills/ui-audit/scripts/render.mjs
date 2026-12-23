// usage: render.mjs <dir>   writes <dir>/report.html from template.html and <dir>/findings.json
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: render.mjs <dir>');
  process.exit(2);
}
const source = join(dir, 'findings.json');
if (!existsSync(source)) {
  console.error(`RENDER: no findings.json in ${dir} — run findings.mjs build first`);
  process.exit(2);
}
const escapes = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' };
const json = JSON.stringify(JSON.parse(readFileSync(source, 'utf8'))).replace(/[<>&\u2028\u2029]/g, (c) => escapes[c]);
const template = readFileSync(join(import.meta.dirname, '../template.html'), 'utf8');
writeFileSync(join(dir, 'report.html'), template.replace('__FINDINGS__', () => json));
