import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gitRoot, gitTop, options, parseJson, readJsonl, Unparsed } from './cli.mjs';

const dir = mkdtempSync(join(tmpdir(), 'cli-'));
const file = (name, body) => { writeFileSync(join(dir, name), body); return join(dir, name); };
const script = (body) => spawnSync(process.execPath, ['--input-type=module', '-e', `import { readJson, readJsonl, stop } from ${JSON.stringify(join(import.meta.dirname, 'cli.mjs'))}; ${body}`], { encoding: 'utf8' });

test('outside a repository the top is null and the root is the directory', () => {
  assert.equal(gitTop(dir), null);
  assert.equal(gitRoot(dir), dir);
});

test('a JSON file that does not parse, or is not there, names its path', () => {
  assert.throws(() => parseJson(file('bad.json', '{')), (error) => error instanceof Unparsed && error.message.startsWith(`${join(dir, 'bad.json')}: does not parse: `));
  assert.throws(() => parseJson(join(dir, 'none.json')), Unparsed);
  const done = script(`readJson(${JSON.stringify(join(dir, 'bad.json'))})`);
  assert.equal(done.status, 2);
  assert.match(done.stderr, /bad\.json: does not parse/);
});

test('JSONL: no file is no rows, a broken line stops with its number, or is left out when tolerant', () => {
  assert.deepEqual(readJsonl(join(dir, 'none.jsonl')), []);
  const log = file('log.jsonl', '{"a":1}\n\n{"a":\n{"a":3}\n');
  assert.deepEqual(readJsonl(log, { tolerant: true }), [{ a: 1 }, { a: 3 }]);
  const done = script(`readJsonl(${JSON.stringify(log)})`);
  assert.equal(done.status, 2);
  assert.match(done.stderr, /log\.jsonl:3: does not parse/);
});

test('stop prints the line and exits with the code, 2 when none is given', () => {
  assert.deepEqual([script(`stop('x: no', 1)`).status, script(`stop('x: no')`).status, script(`stop('x: no')`).stderr], [1, 2, 'x: no\n']);
});

test('options: a name takes the next word, a switch takes none, and a wrong line is null', () => {
  assert.deepEqual(options(['--out', 'o', '--fresh', '--only', ''], ['--out', '--only'], ['--fresh']), { '--out': 'o', '--fresh': true, '--only': '' });
  assert.deepEqual(options([], ['--out']), {});
  for (const wrong of [['x'], ['--out'], ['--out', 'a', '--out', 'b'], ['--fresh', '--fresh'], ['--other', 'a']]) assert.equal(options(wrong, ['--out'], ['--fresh']), null, wrong.join(' '));
});
