import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fixture, readJson, run, SKILL, write } from './helpers.mjs';

test('examples/judged.json passes on the fixture', () => {
  const dir = fixture('angular', { 'libs/ui/old/old.component.ts': "@Component({ selector: 'ui-old', template: `<i></i>` })\nexport class OldComponent {}\n" });
  const layer = readJson(dir, '.delivery-skills/design-system.json');
  write(dir, { '.delivery-skills/design-system.json': { ...layer, layers: { tokens: layer.layers.tokens } }, 'out/judged.json': readFileSync(join(SKILL, 'examples/judged.json'), 'utf8') });
  const done = run(dir, 'scorecard.mjs', ['--out', 'out']);
  assert.equal(done.err, '');
  assert.equal(done.code, 0);
  assert.equal(readJson(dir, 'out/scorecard.json').system.find((l) => l.id === 'naming').status, 'fail');
});
