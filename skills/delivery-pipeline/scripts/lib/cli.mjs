// What each Node script of the plugin needs at its edge: stop with a line, find the
// repository, read a JSON or JSONL file with one failure mode.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

export function stop(message, code = 2) {
  console.error(message);
  process.exit(code);
}

// flagOf(args)('--out'): the word after the flag, undefined when the flag is not there.
export const flagOf = (args) => (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

// The flags of a command line as { '--out': 'dir', '--fresh': true }. names take the next word as
// their value, switches take none. null for a word that is not a flag, a flag given twice, or a name with no value.
export function options(args, names, switches = []) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const word = args[i];
    if (word in flags) return null;
    if (switches.includes(word)) flags[word] = true;
    else if (!names.includes(word) || args[i + 1] === undefined) return null;
    else flags[word] = args[++i];
  }
  return flags;
}

// null outside a repository.
export function gitTop(cwd = process.cwd()) {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
}

export const gitRoot = (cwd = process.cwd()) => gitTop(cwd) ?? cwd;

export class Unparsed extends Error {}

// Throws Unparsed with the path and the reason; a missing file is an error of the same kind.
export function parseJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Unparsed(`${path}: does not parse: ${error.message}`);
  }
}

export function readJson(path) {
  try { return parseJson(path); } catch (error) { return stop(error.message, 2); }
}

// A file that is not there has no rows. tolerant: a broken line is left out, for a log
// that a stopped run may have cut; the default stops, for a file that a script reads as data.
export function readJsonl(path, { tolerant = false } = {}) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').flatMap((line, i) => {
    if (!line.trim()) return [];
    try { return [JSON.parse(line)]; } catch (error) { return tolerant ? [] : stop(`${path}:${i + 1}: does not parse: ${error.message}`, 2); }
  });
}
