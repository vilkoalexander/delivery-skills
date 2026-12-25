import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkExceptions } from './exceptions.mjs';

const problems = (given, opts) => { const out = []; checkExceptions(given, (r) => out.push(r), opts); return out; };

test('a reason under 24 characters is refused', () => assert.match(problems([{ match: 'x', reason: 'too short' }])[0], /24 characters/));
test('"by design" is not a reason', () => assert.match(problems([{ match: 'x', reason: 'by design' + '.'.repeat(20) }])[0], /not a reason/));
test('a reason used twice is refused', () => {
  const r = 'The vendor widget draws this control itself';
  assert.match(problems([{ match: 'a', reason: r }, { match: 'b', reason: r }])[0], /repeats/);
});
test('plain text is refused unless allowText', () => {
  assert.equal(problems(['x'], { allowText: true }).length, 0);
  assert.equal(problems(['x']).length, 1);
});
test('not a list', () => assert.match(problems({})[0], /must be a list/));
test('a good entry is returned with its reason', () => {
  const kept = checkExceptions([{ match: 'x', reason: 'The vendor widget draws this control itself' }], () => assert.fail());
  assert.deepEqual(kept, [{ match: 'x', reason: 'The vendor widget draws this control itself' }]);
});
