// Shared by the tests: a temp git project from a map of files, and a run of one script in it.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const SKILL = join(import.meta.dirname, '..');
export const script = (name) => join(SKILL, 'scripts', name);
const env = { ...process.env, DESIGN_SYSTEM_LAYER: '', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };

export const git = (dir, ...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', env });

export function write(dir, files) {
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), typeof body === 'string' ? body : `${JSON.stringify(body, null, 2)}\n`);
  }
}

const mkdirp = (dir) => { mkdirSync(dir, { recursive: true }); return dir; };

export function project(files = {}, { repo = true } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'design-system-')));
  if (repo) git(dir, 'init', '-q');
  write(dir, files);
  return dir;
}

export function fixture(name, extra = {}) {
  const dir = project();
  cpSync(join(SKILL, 'tests/fixtures', name), dir, { recursive: true });
  // The plugin's own .gitignore holds .delivery-skills/, so the layer of a fixture is kept beside it.
  renameSync(join(dir, 'layer.json'), join(mkdirp(join(dir, '.delivery-skills')), 'design-system.json'));
  write(dir, extra);
  return dir;
}

export const commit = (dir, message = 'base') => { git(dir, 'add', '-A'); git(dir, 'commit', '-qm', message); };

export function run(dir, name, args = [], more = {}) {
  const done = spawnSync(process.execPath, [script(name), ...args], { cwd: dir, encoding: 'utf8', env: { ...env, ...more } });
  return { code: done.status, out: done.stdout, err: done.stderr, all: done.stdout + done.stderr };
}

export const readJson = (dir, file) => JSON.parse(readFileSync(join(dir, file), 'utf8'));
