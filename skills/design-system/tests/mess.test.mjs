import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mess } from '../scripts/lib/mess.mjs';
import { commit, project, readJson, run } from './helpers.mjs';

const said = (files) => {
  const dir = project(files);
  commit(dir);
  const done = run(dir, 'scorecard.mjs', ['--out', 'out']);
  assert.equal(done.code, 0, done.all);
  return { lines: done.out.split('\n').filter((line) => line.startsWith('MESS ')), values: readJson(dir, 'out/values.json'), scorecard: readJson(dir, 'out/scorecard.json') };
};

test('each family says what is wrong in plain words, with the counts', () => {
  const { lines, values, scorecard } = said({
    'src/tokens.css': ':root { --ink: #333333; --old: #ff0000; }\n',
    'src/a.scss': [
      '.a { color: var(--ink); background: #343434; margin: 15px; padding: 16px; z-index: 999; box-shadow: 0 2px 4px #000000; }',
      '.b { color: #343434; margin: 15px; padding: 16px; z-index: 1000; box-shadow: 0 -2px 4px #ff0000; }',
      '.c { font-size: 14px; line-height: 14px; }',
      '.d { font-size: 14px; line-height: 20px; }',
      '.e { font-size: 14px; line-height: 22px; }',
      '.f { font-size: 14px; line-height: 14px; z-index: 999; }',
    ].join('\n'),
  });
  assert.deepEqual(lines, [
    'MESS colour: 1 group of colours look the same: #333333 and #343434',
    'MESS colour: 1 named colour is used nowhere: --old',
    'MESS font-size: one text size has many line heights: 14px has 3',
    'MESS font-size: 1 text style has a line height equal to the text size, so lines touch: 14px',
    'MESS spacing: 1 value is off a 4 px grid, in 2 places: 15px (2)',
    'MESS shadow: some shadows fall down and some fall up, so the light has two directions',
    'MESS z-index: 2 stacking numbers have no name, in 3 places: 999, 1000',
  ]);
  assert.deepEqual(scorecard.mess, mess(values));
});

test('a repository with clean values says nothing', () => {
  assert.deepEqual(said({ 'src/a.scss': '.a { margin: 16px; padding: 8px; font-size: 14px; }\n.b { margin: 16px; padding: 8px; font-size: 14px; }\n' }).lines, []);
});
