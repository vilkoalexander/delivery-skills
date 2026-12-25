import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { before, describe, test } from 'node:test';
import { fixture, readJson, run, SKILL, write } from './helpers.mjs';

const browserDir = spawnSync('bash', [join(SKILL, '../delivery-pipeline/scripts/browser.sh'), 'path'], { encoding: 'utf8' }).stdout.trim();
const skip = existsSync(join(browserDir, 'node_modules/playwright')) ? false : 'browser not installed — run bash skills/delivery-pipeline/scripts/browser.sh ensure';

const BADGE = "import { Badge } from './Badge';\n\nexport default { title: 'Base/Badge', component: Badge };\n\nexport const Default = {};\nexport const LongLabel = {};\n";
const stories = (dir, ...args) => run(dir, 'stories.mjs', [...args, '--out', 'out']);
const entry = (id, file) => [id, { type: 'story', id, title: id.split('--')[0], name: id.split('--')[1], importPath: `./src/ui/${file}.stories.tsx` }];

function workshop(entries) {
  const dir = fixture('react', { 'src/ui/Badge.stories.tsx': BADGE, 'out/proposal.json': '{}' });
  cpSync(join(SKILL, 'tests/fixtures/workshop'), join(dir, 'out/workshop'), { recursive: true });
  if (entries) write(dir, { 'out/workshop/index.json': { v: 5, entries: Object.fromEntries(entries) } });
  assert.equal(run(dir, 'state.mjs', ['approve', 'design', '--out', 'out']).code, 0);
  return dir;
}
const edit = (dir, from, to) => write(dir, { 'out/workshop/iframe.html': readFileSync(join(dir, 'out/workshop/iframe.html'), 'utf8').replace(from, to) });
const size = (dir, id, width) => statSync(join(dir, `out/shots/${id}@${width}.png`)).size;

describe('shoot: the measurements of each story', { skip }, () => {
  let dir;
  let done;
  let row;

  before(() => {
    dir = workshop([
      entry('base-button--default', 'Button'), entry('checks--wide', 'Button'), entry('checks--no-label', 'Button'), entry('checks--no-outline', 'Badge'),
      entry('checks--throws', 'Badge'), entry('checks--never', 'Badge'), entry('checks--clock', 'Other'), entry('checks--not-there', 'Other'),
      entry('checks--portal', 'Badge'), entry('проверка--кнопка', 'Button'),
    ]);
    done = stories(dir, 'shoot');
    row = Object.fromEntries(readJson(dir, 'out/stories.json').map((one) => [one.id, one]));
  });

  test('the line counts each result', () => {
    assert.deepEqual([done.code, done.all], [0, 'SHOOT: 10 stories — 6 ok, 3 error, 1 unstable · overflow 1 · axe 1 · keyboard 1\n']);
    assert.deepEqual(Object.keys(row), readJson(dir, 'out/stories.json').map((one) => one.id).sort());
  });

  test('a clean story is ok with no finding, and has a shot at each width', () => {
    assert.deepEqual(row['base-button--default'], { id: 'base-button--default', component: 'src/ui/Button.tsx#Button', status: 'ok', overflow: [], axe: [], keyboard: { focusable: 1, reached: 1, noFocusStyle: [] }, error: null, baseline: 'none' });
    assert.ok(size(dir, 'base-button--default', 1280) > 100 && size(dir, 'base-button--default', 320) > 100);
  });

  test('a fixed box of 400 px overflows at 320', () => {
    assert.equal(row['checks--wide'].status, 'ok');
    assert.deepEqual(row['checks--wide'].overflow, [{ width: 320, selector: 'html', by: 96 }, { width: 320, selector: '#storybook-root > div:nth-of-type(1)', by: 96 }]);
    assert.deepEqual(row['checks--wide'].axe, []);
  });

  test('a button with no label has an axe row', () => {
    assert.deepEqual(row['checks--no-label'].axe, [{ id: 'button-name', impact: 'critical', nodes: 1 }]);
    assert.deepEqual(row['checks--no-label'].overflow, []);
  });

  test('a button with outline none shows no focus', () => {
    assert.deepEqual(row['checks--no-outline'].keyboard, { focusable: 1, reached: 1, noFocusStyle: ['button'] });
    assert.equal(row['checks--no-outline'].component, 'src/ui/Badge.tsx#Badge');
  });

  test('a story that throws, one that never becomes ready and one that the workshop does not have are errors with no shot', () => {
    assert.deepEqual([row['checks--throws'].status, row['checks--throws'].error], ['error', 'the story broke']);
    assert.deepEqual([row['checks--never'].status, row['checks--never'].error], ['error', 'not ready after 10 s · the data did not come']);
    assert.deepEqual([row['checks--not-there'].status, row['checks--not-there'].component], ['error', null]);
    for (const id of ['checks--throws', 'checks--never', 'checks--not-there']) assert.equal(existsSync(join(dir, `out/shots/${id}@1280.png`)), false, id);
  });

  test('a story that renders only outside the root, as a dialog in a portal does, is ready', () => {
    assert.deepEqual([row['checks--portal'].status, row['checks--portal'].error], ['ok', null]);
    assert.ok(size(dir, 'checks--portal', 1280) > 100);
  });

  test('a story id with letters that are not ASCII has a row with the id and a shot with a safe name', () => {
    assert.deepEqual([row['проверка--кнопка'].status, row['проверка--кнопка'].component, row['проверка--кнопка'].keyboard.reached], ['ok', 'src/ui/Button.tsx#Button', 1]);
    assert.deepEqual(readdirSync(join(dir, 'out/shots')).filter((name) => !/^[a-z0-9_~-]+@\d+\.png$/.test(name)), []);
    assert.equal(readdirSync(join(dir, 'out/shots')).length, 14);
  });

  test('a story with a moving clock is unstable', () => {
    assert.deepEqual([row['checks--clock'].status, row['checks--clock'].component], ['unstable', null]);
  });

  test('accept refuses the error and the unstable story; the stories of one component are accepted', () => {
    const all = stories(dir, 'accept');
    assert.equal(all.code, 1);
    assert.match(all.out, /^ACCEPT: checks--clock is unstable — not accepted$/m);
    assert.match(all.out, /^ACCEPT: checks--never is error — not accepted$/m);
    assert.equal(existsSync(join(dir, 'out/baseline')), false);
    assert.equal(stories(dir, 'accept', '--only', 'Button').out, 'ACCEPT: 4 stories of Button in out/baseline\n');
    const after = Object.fromEntries(readJson(dir, 'out/stories.json').map((one) => [one.id, one.baseline]));
    assert.deepEqual([after['base-button--default'], after['проверка--кнопка'], after['checks--no-outline'], after['checks--throws']], ['same', 'same', 'none', 'none']);
  });
});

describe('a field that shows an error on blur', { skip }, () => {
  let dir;
  const baseline = () => Object.fromEntries(readJson(dir, 'out/stories.json').map((one) => [one.id, one.baseline]));

  before(() => {
    dir = workshop([entry('base-button--default', 'Button'), entry('checks--blur', 'Badge')]);
    assert.equal(stories(dir, 'shoot').out, 'SHOOT: 2 stories — 2 ok, 0 error, 0 unstable · overflow 0 · axe 0 · keyboard 0\n');
    assert.equal(stories(dir, 'accept').code, 0);
  });

  test('the full shoot reaches the field with the Tab key', () => {
    assert.equal(readJson(dir, 'out/stories.json').find((one) => one.id === 'checks--blur').keyboard.reached, 1);
  });

  test('a shoot of another component gives the same shots as the full shoot', () => {
    assert.equal(stories(dir, 'shoot', '--only', 'Button').code, 0);
    assert.deepEqual(baseline(), { 'base-button--default': 'same', 'checks--blur': 'same' });
    assert.equal(stories(dir, 'compare', '--only', 'Button').all, 'COMPARE: 2 stories — 2 same, 0 changed in Button, 0 changed elsewhere\n');
  });
});

describe('compare against the baseline', { skip }, () => {
  let dir;
  const baseline = () => Object.fromEntries(readJson(dir, 'out/stories.json').map((one) => [one.id, one.baseline]));

  before(() => {
    dir = workshop();
    assert.equal(stories(dir, 'shoot').out, 'SHOOT: 4 stories — 4 ok, 0 error, 0 unstable · overflow 0 · axe 0 · keyboard 0\n');
    assert.deepEqual(Object.values(baseline()), ['none', 'none', 'none', 'none']);
    assert.equal(stories(dir, 'accept').code, 0);
    assert.deepEqual(Object.values(baseline()), ['same', 'same', 'same', 'same']);
  });

  test('a second shoot of the same workshop is the same', () => {
    assert.equal(stories(dir, 'shoot').code, 0);
    assert.deepEqual(Object.values(baseline()), ['same', 'same', 'same', 'same']);
    assert.equal(stories(dir, 'compare', '--only', 'Button').all, 'COMPARE: 4 stories — 4 same, 0 changed in Button, 0 changed elsewhere\n');
  });

  test('a changed story of Badge fails for Button and passes for Badge', () => {
    edit(dir, '<span class="badge">New</span>', '<span class="badge">Old</span>');
    assert.equal(stories(dir, 'shoot', '--only', 'Button').code, 0);
    assert.deepEqual(baseline(), { 'base-badge--default': 'changed', 'base-badge--long-label': 'same', 'base-button--default': 'same', 'base-button--disabled': 'same' });
    const other = stories(dir, 'compare', '--only', 'Button');
    assert.equal(other.code, 1);
    assert.match(other.out, /^CHANGED: base-badge--default \(Badge\) [1-9]\d* pixels at 1280\nCHANGED: base-badge--default \(Badge\) [1-9]\d* pixels at 320\nCOMPARE: 4 stories — 3 same, 0 changed in Button, 1 changed elsewhere\n$/);
    const own = stories(dir, 'compare', '--only', 'Badge');
    assert.deepEqual([own.code, own.out], [0, 'COMPARE: 4 stories — 3 same, 1 changed in Badge, 0 changed elsewhere\n']);
  });

  test('shoot --only keeps the earlier measurements of another component', () => {
    edit(dir, '<span class="badge">Old</span>', '<span class="badge">Old</span><div class="wide"></div>');
    assert.equal(stories(dir, 'shoot', '--only', 'Button').code, 0);
    const badge = () => readJson(dir, 'out/stories.json').find((one) => one.id === 'base-badge--default');
    assert.deepEqual(badge().overflow, []);
    assert.equal(stories(dir, 'shoot', '--only', 'Badge').code, 0);
    assert.equal(badge().overflow.length > 0, true);
  });

  test('a removed story of Badge is gone', () => {
    const index = readJson(dir, 'out/workshop/index.json');
    delete index.entries['base-badge--long-label'];
    write(dir, { 'out/workshop/index.json': index });
    assert.equal(stories(dir, 'shoot').code, 0);
    assert.equal(existsSync(join(dir, 'out/shots/base-badge--long-label@1280.png')), false);
    const other = stories(dir, 'compare', '--only', 'Button');
    assert.equal(other.code, 1);
    assert.match(other.out, /^GONE: base-badge--long-label$/m);
    assert.match(other.out, /2 changed elsewhere\n$/);
    assert.equal(stories(dir, 'compare', '--only', 'Badge').code, 0);
    assert.equal(stories(dir, 'compare', '--only', 'Nope').code, 2);
  });

  test('accept --only Badge takes the new shots and removes the story that is gone', () => {
    assert.equal(stories(dir, 'accept', '--only', 'Badge').out, 'ACCEPT: 1 stories of Badge in out/baseline\n');
    assert.deepEqual(baseline(), { 'base-badge--default': 'same', 'base-button--default': 'same', 'base-button--disabled': 'same' });
    assert.equal(stories(dir, 'compare', '--only', '').all, 'COMPARE: 3 stories — 3 same, 0 changed in no component, 0 changed elsewhere\n');
  });
});
