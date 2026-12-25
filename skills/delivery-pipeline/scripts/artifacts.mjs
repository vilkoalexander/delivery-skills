#!/usr/bin/env node
// The index of what each skill made, .delivery-skills/.artifacts.json, so that a skill
// finds the result of another one and knows how old it is. One record for each kind.
//
//   node artifacts.mjs put <kind> <path>              record that <path> is the newest <kind>
//   node artifacts.mjs get <kind> [-- <pathspec>...]  ARTIFACT: <kind> <path> at <date> behind <n> [dirty]
//   import { find, record }                           the same two for a Node script
//
// <n> is the count of commits since the record that touch the pathspec (default: all);
// "dirty" means that the pathspec has changes that are not committed.
// Exit 1: no record, the path is gone, or not a git repository. Exit 2: wrong usage.
// Git does not track the index: put writes .delivery-skills/.gitignore for it. The root .gitignore is not changed.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const KIND = /^[a-z]+(-[a-z]+)*$/;
const INDEX = '.delivery-skills/.artifacts.json';
const NAME = '.artifacts.json';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const attempt = (run) => { try { return run(); } catch { return null; } };
const readIndex = (root) => attempt(() => JSON.parse(readFileSync(join(root, INDEX), 'utf8'))) ?? {};

function ignoreIndex(root) {
  if (attempt(() => git(root, 'check-ignore', '-q', INDEX)) !== null) return;
  const ignore = join(root, dirname(INDEX), '.gitignore');
  const body = existsSync(ignore) ? readFileSync(ignore, 'utf8') : '';
  if (body.split('\n').includes(NAME)) return;
  appendFileSync(ignore, `${body && !body.endsWith('\n') ? '\n' : ''}${NAME}\n`);
}

function put(kind, path) {
  const full = resolve(path);
  const from = existsSync(full) && statSync(full).isDirectory() ? full : dirname(full);
  const root = git(from, 'rev-parse', '--show-toplevel');
  const index = readIndex(root);
  index[kind] = { path: relative(root, full), at: new Date().toISOString(), commit: attempt(() => git(root, 'rev-parse', 'HEAD')) };
  mkdirSync(join(root, dirname(INDEX)), { recursive: true });
  writeFileSync(join(root, INDEX), `${JSON.stringify(index, null, 2)}\n`);
  ignoreIndex(root);
}

// For the scripts that make an artifact: the index is a help, never a reason to fail.
export function record(kind, path) {
  attempt(() => put(kind, path));
}

// The newest <kind> and its age for the pathspec, read from cwd: { path, file, at, behind, dirty }.
// behind is null when the commit of the record is not known. With no usable record: { missing }.
function lookup(kind, cwd, pathspec) {
  const root = attempt(() => git(cwd, 'rev-parse', '--show-toplevel'));
  if (!root) return { missing: 'COULD NOT RUN: not a git repository' };
  const entry = readIndex(root)[kind];
  if (!entry) return { missing: `ARTIFACT: no record of ${kind}` };
  if (!existsSync(join(root, entry.path))) return { missing: `ARTIFACT: gone: ${entry.path}` };
  const count = entry.commit ? attempt(() => git(cwd, 'rev-list', '--count', `${entry.commit}..HEAD`, '--', ...pathspec)) : null;
  const dirty = Boolean(attempt(() => git(cwd, 'status', '--porcelain', '--', ...pathspec)));
  return { path: entry.path, file: join(root, entry.path), at: entry.at, behind: count === null ? null : Number(count), dirty };
}

// For the scripts that use the artifact of another skill: null when there is none to use.
export function find(kind, { cwd = process.cwd(), pathspec = ['.'] } = {}) {
  const found = lookup(kind, cwd, pathspec);
  return found.missing ? null : found;
}

function main([command, kind, ...rest]) {
  const stop = (message, code) => { console.error(message); process.exit(code); };
  const usage = () => stop('usage: artifacts.mjs put <kind> <path> | get <kind> [-- <pathspec>...]', 2);
  if (!['put', 'get'].includes(command) || !kind) usage();
  if (!KIND.test(kind)) stop(`ARTIFACT: kind must match ${KIND.source}`, 2);
  if (command === 'put') {
    if (!attempt(() => git(process.cwd(), 'rev-parse', '--show-toplevel'))) stop('COULD NOT RUN: not a git repository', 1);
    if (rest.length !== 1) usage();
    if (!existsSync(rest[0])) stop(`ARTIFACT: gone: ${rest[0]}`, 1);
    put(kind, rest[0]);
    return;
  }

  if (rest.length && rest[0] !== '--') usage();
  const found = lookup(kind, process.cwd(), rest.length > 1 ? rest.slice(1) : ['.']);
  if (found.missing) stop(found.missing, 1);
  console.log(`ARTIFACT: ${kind} ${found.path} at ${found.at} behind ${found.behind ?? 'unknown'}${found.dirty ? ' dirty' : ''}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
