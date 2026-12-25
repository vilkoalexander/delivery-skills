// The small reads and texts that more than one script needs, so that each has one behaviour.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

// For a file that may be missing or broken with no harm, as a package.json of another workspace.
export const jsonOrNull = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

export const sha = (file) => (existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : null);

// The directory, then each directory above it, to "." for a relative path and to the root for an absolute one.
export function above(dir) {
  const at = dir || '.';
  return dirname(at) === at ? [at] : [at, ...above(dirname(at))];
}

export const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const quote = (text) => `'${text.replaceAll("'", "'\\''")}'`;

export const SCRIPT_FILE = /\.(ts|tsx|js|jsx|mjs)$/;
