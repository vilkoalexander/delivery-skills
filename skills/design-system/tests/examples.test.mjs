import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { commit, fixture, readJson, run, SKILL, write } from './helpers.mjs';

test('examples/judged.json passes on the fixture', () => {
  const dir = fixture('angular', { 'libs/ui/old/old.component.ts': "@Component({ selector: 'ui-old', template: `<i></i>` })\nexport class OldComponent {}\n" });
  const layer = readJson(dir, '.delivery-skills/design-system.json');
  write(dir, { '.delivery-skills/design-system.json': { ...layer, layers: { tokens: layer.layers.tokens } }, 'out/judged.json': readFileSync(join(SKILL, 'examples/judged.json'), 'utf8') });
  const done = run(dir, 'scorecard.mjs', ['--out', 'out']);
  assert.equal(done.err, '');
  assert.equal(done.code, 0);
  assert.equal(readJson(dir, 'out/scorecard.json').system.find((l) => l.id === 'naming').status, 'fail');
});

// The files that one stage writes and another stage or skill reads. Each example is the real output on the fixture.
const MADE = ['inventory.json', 'values.json', 'scorecard.json', 'to-judge.json', 'proposal.draft.json', 'to-decide.json'];
const steady = (file, data) => (file === 'scorecard.json' ? { ...data, at: '<time>', commit: '<commit>' } : data);

test('the example of each exchanged file is what the scripts write on the fixture', () => {
  const dir = fixture('angular');
  commit(dir);
  assert.equal(run(dir, 'scorecard.mjs', ['--out', 'out']).code, 0);
  assert.equal(run(dir, 'proposal.mjs', ['draft', '--out', 'out']).code, 0);
  for (const file of MADE) {
    if (process.env.EXAMPLES_WRITE) write(SKILL, { [`examples/made/${file}`]: steady(file, readJson(dir, `out/${file}`)) });
    assert.deepEqual(steady(file, readJson(dir, `out/${file}`)), readJson(SKILL, `examples/made/${file}`), `${file}: run the tests once with EXAMPLES_WRITE=1`);
  }
});
