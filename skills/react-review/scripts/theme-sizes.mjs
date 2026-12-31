// usage: theme-sizes.mjs <file>   prints NAME<TAB>PX for each font size under 11 px in the Tailwind config above the file
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { themeTokens } from '../../design-system/scripts/lib/tailwind-theme.mjs';

const NAMES = ['js', 'ts', 'mjs', 'cjs'].map((ext) => `tailwind.config.${ext}`);
let dir = dirname(resolve(process.argv[2] ?? '.'));
let config = null;
for (;;) {
  config = NAMES.map((name) => join(dir, name)).find(existsSync) ?? null;
  if (config || existsSync(join(dir, '.git')) || dirname(dir) === dir) break;
  dir = dirname(dir);
}
if (config) {
  for (const token of themeTokens(config, readFileSync(config, 'utf8'))) {
    const size = String(token.value).match(/^([\d.]+)(px|rem)$/);
    const px = size ? Number(size[1]) * (size[2] === 'rem' ? 16 : 1) : NaN;
    if (token.family === 'font-size' && px < 11) console.log(`${token.name.replace(/^fontSize\./, '')}\t${px}`);
  }
}
