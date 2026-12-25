// The one browser of the plugin: Playwright and axe, installed by browser.sh outside the repository.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

export const BROWSER = join(import.meta.dirname, '../../browser.sh');
export const INSTALL = `run bash ${BROWSER} ensure`;

// null when the browser is not installed: the caller says so in its own words, with INSTALL.
export function loadBrowser() {
  const found = spawnSync('bash', [BROWSER, 'path'], { encoding: 'utf8' });
  const dir = found.stdout.trim();
  if (found.status !== 0 || !existsSync(join(dir, 'node_modules/playwright'))) return null;
  const load = createRequire(join(dir, 'node_modules/x.js'));
  return { chromium: load('playwright').chromium, AxeBuilder: load('@axe-core/playwright').AxeBuilder };
}
