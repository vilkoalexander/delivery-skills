import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { chunkList, tokenFile, writtenIn } from '../scripts/lib/chunks.mjs';
import { fixture, project, readJson, run, SKILL, write } from './helpers.mjs';

const OUT = '.delivery-skills/design-system';
const SCRIPTS = join(SKILL, 'scripts');
const DS = `node ${SCRIPTS}`;
const MACHINE = 'MACHINE: chunks.json has the path of the plugin on this computer — make it again on a different computer\n';
const chunks = (dir, out = OUT) => run(dir, 'chunks.mjs', ['--out', out]);
const steps = (dir, out, list) => { for (const [name, ...args] of list) { const done = run(dir, name, [...args, '--out', out]); assert.equal(done.code, 0, `${name}: ${done.all}`); } };
const proposed = (dir, out = OUT) => {
  steps(dir, out, [['scorecard.mjs'], ['proposal.mjs', 'draft']]);
  writeFileSync(join(dir, out, 'decisions.json'), JSON.stringify(readJson(dir, join(out, 'to-decide.json')).map((question) => ({ id: question.id, choice: question.choices[0], reason: 'because the code shows it' }))));
  steps(dir, out, [['proposal.mjs', 'build']]);
  return dir;
};
const approved = (dir, out = OUT) => { steps(proposed(dir, out), out, [['state.mjs', 'approve', 'design']]); return dir; };
const ESLINT = { 'package.json': { dependencies: { react: '^19.0.0' }, devDependencies: { eslint: '^9.0.0' } } };

test('the React fixture gives the workshop, one token family and three components, with the exact sentences of Badge', () => {
  const dir = approved(fixture('react'));
  const done = chunks(dir);
  assert.deepEqual([done.code, done.all], [0, `CHUNKS: 5 — workshop 1, tokens 1, base 3, patterns 0\n${MACHINE}`]);
  const made = readJson(dir, `${OUT}/chunks.json`);
  assert.match(made.proposal, /^[0-9a-f]{64}$/);
  assert.deepEqual(made.chunks.map((chunk) => [chunk.id, chunk.kind, chunk.name]), [
    ['workshop', 'workshop', 'install'],
    ['tokens:colour', 'tokens', 'colour'],
    ['component:src/ui/Badge.tsx#Badge', 'component', 'Badge'],
    ['component:src/ui/Button.tsx#Button', 'component', 'Button'],
    ['component:src/ui/Table.tsx#Table', 'component', 'Table'],
  ]);
  const badge = made.chunks[2];
  assert.deepEqual([badge.components, badge.files], [[{ name: 'Badge', file: 'src/ui/Badge.tsx' }], ['src/ui/Badge.tsx']]);
  assert.deepEqual(badge.does, [
    'Remove the product imports from src/ui/Badge.tsx: `@app/api`.',
    'Move the code that needs them to a domain component.',
    'Remove the input `className`.',
    'Correct the scorecard line `tokens-only`: 3 raw values: src/ui/Badge.tsx:10, src/ui/Badge.tsx:10, src/ui/Badge.tsx:10.',
    'Correct the scorecard line `states`: no story for: default, disabled.',
    'Correct the scorecard line `content`: no story named: long, short, empty.',
  ]);
  assert.deepEqual(badge.verify, [
    `\`${DS}/workshop.mjs build --out ${OUT}\` prints \`WORKSHOP: built\`.`,
    `\`${DS}/stories.mjs check --out ${OUT}\` exits 0.`,
    `\`${DS}/stories.mjs shoot --out ${OUT} --only Badge\` and then \`${DS}/stories.mjs compare --out ${OUT} --only Badge\` exit 0. In a wave, the second command is \`${DS}/stories.mjs compare --out ${OUT} --only Badge --wave <the components of the other chunks of the wave>\`.`,
    `\`${DS}/stories.mjs shots --out ${OUT} --only Badge\` lists each picture of Badge: at rest, with the pointer on it, open, and the Docs page. Read each file. The report names each file that was read.`,
    `\`${DS}/workshop.mjs running --out ${OUT}\` exits 0. If it prints \`NOT CHECKED\`, the report says so.`,
    `\`${DS}/scorecard.mjs --out ${OUT}\` gives Badge no line with the status \`fail\` apart from \`baseline\`.`,
    `\`${DS}/stories.mjs accept --out ${OUT} --only Badge\` exits 0.`,
    `After the accept, \`${DS}/scorecard.mjs --out ${OUT}\` gives Badge the status \`stable\`.`,
  ]);
  assert.deepEqual(made.chunks[3].files, ['src/ui/Button.tsx', 'src/ui/button.css', 'src/ui/Button.stories.tsx']);
  assert.deepEqual(made.chunks[3].does.slice(0, 2), ['Give the input `variant` these values only: primary, secondary.', 'Give the input `size` these values only: sm, md.']);
  assert.ok(!made.chunks[3].does.some((line) => line.includes('lint ban')));
  assert.deepEqual(made.chunks[0].does, ['Install Storybook for react.', 'Add a script to package.json that builds the workshop.', 'Do not change a component or a page.']);
  assert.deepEqual(made.chunks[1].does[0], 'Add the meaning token `--text-1` with the value `var(--blue-600)` to src/ui/tokens.css.');
});

test('the same proposal gives the same bytes, and the example is what the fixture gives', () => {
  const dir = approved(fixture('react'));
  chunks(dir);
  const first = readFileSync(join(dir, OUT, 'chunks.json'), 'utf8');
  chunks(dir);
  assert.equal(readFileSync(join(dir, OUT, 'chunks.json'), 'utf8'), first);
  assert.doesNotMatch(first, /\d{4}-\d{2}-\d{2}T/);
  const example = JSON.parse(readFileSync(join(SKILL, 'examples/chunks.json'), 'utf8'));
  assert.ok(first.includes(SCRIPTS));
  const { proposal, ...rest } = JSON.parse(first.replaceAll(SCRIPTS, '/plugin/skills/design-system/scripts'));
  assert.match(example.proposal, /^[0-9a-f]{64}$/);
  assert.deepEqual({ chunks: example.chunks, notPlanned: example.notPlanned }, rest);
});

test('a project with ESLint gets the lint ban for the element that the component replaces', () => {
  const dir = approved(fixture('react', ESLINT));
  assert.equal(chunks(dir).code, 0);
  const lines = (name) => readJson(dir, `${OUT}/chunks.json`).chunks.find((chunk) => chunk.name === name).does.filter((line) => line.includes('lint ban'));
  assert.deepEqual(lines('Button'), ['Add the lint ban for `button` outside src/ui/Button.tsx. Use recipe B2 of the skill reuse-guardrails.']);
  assert.deepEqual(lines('Table'), []);
});

test('the workshop chunk: none when it builds, repair when it does not, could not run for a stack with no workshop', () => {
  const dir = approved(fixture('react'));
  write(dir, { [`${OUT}/workshop.json`]: { dir: '.storybook', version: '8.0.0', built: true, stories: 3, error: null } });
  assert.equal(chunks(dir).out, `CHUNKS: 4 — workshop 0, tokens 1, base 3, patterns 0\n${MACHINE}`);
  assert.equal(readJson(dir, `${OUT}/chunks.json`).chunks[0].kind, 'tokens');
  write(dir, { [`${OUT}/workshop.json`]: { dir: '.', version: '8.0.0', built: false, stories: 0, error: 'Module not found: ./theme' } });
  assert.equal(chunks(dir).out, `CHUNKS: 5 — workshop 1, tokens 1, base 3, patterns 0\n${MACHINE}`);
  const repair = readJson(dir, `${OUT}/chunks.json`).chunks[0];
  assert.deepEqual([repair.name, repair.files, repair.does], ['repair', ['.storybook/', 'package.json'], ['Run the build of the workshop.', 'Correct this error of the build: Module not found: ./theme', 'Correct each error that the build shows.', 'Do not change a component or a page.']]);

  const inWeb = { [`${OUT}/workshop.json`]: { dir: 'apps/web/site', version: '8.0.0', built: false, stories: 0, error: null }, 'apps/web/site/package.json': { name: 'site' } };
  write(dir, inWeb);
  assert.deepEqual((chunks(dir), readJson(dir, `${OUT}/chunks.json`).chunks[0].files), ['apps/web/site/.storybook/', 'apps/web/site/package.json']);
  write(dir, { 'apps/web/package.json': { scripts: { 'build-storybook': 'storybook build' } } });
  assert.deepEqual((chunks(dir), readJson(dir, `${OUT}/chunks.json`).chunks[0].files), ['apps/web/site/.storybook/', 'apps/web/package.json']);

  const other = approved(project({ 'package.json': { dependencies: { vue: '3' } }, 'src/a.css': '.a { color: #123456; }\n.b { color: #123456; }' }), 'out');
  const stopped = chunks(other, 'out');
  assert.deepEqual([stopped.code, stopped.err], [1, 'COULD NOT RUN: Storybook has no support for the stack vue — the proposal is the result\n']);
});

test('a family with a new token and a merge names each token, its file, and the uses that move', () => {
  const dir = project({
    'package.json': { dependencies: { react: '19' } },
    '.delivery-skills/design-system.json': { roots: ['src'], layers: { tokens: ['^src/tokens/'], pages: ['^src/pages/'] } },
    'src/tokens/t.css': ':root { --ink: #333333; }',
    'src/pages/home.css': '.a { color: #333333; }\n.b { color: #343434; }\n.c { color: #343434; gap: 8px; }\n.d { gap: 8px; }',
  });
  steps(dir, 'out', [['scorecard.mjs'], ['proposal.mjs', 'draft']]);
  write(dir, { 'out/decisions.json': readJson(dir, 'out/to-decide.json').map((question) => ({ id: question.id, choice: question.choices[0], reason: 'because the code shows it' })) });
  steps(dir, 'out', [['proposal.mjs', 'build'], ['state.mjs', 'approve', 'design']]);
  assert.equal(chunks(dir, 'out').out, `CHUNKS: 3 — workshop 1, tokens 2, base 0, patterns 0\n${MACHINE}`);
  const [, colour, spacing] = readJson(dir, 'out/chunks.json').chunks;
  assert.deepEqual(colour.files, ['src/tokens/t.css', 'src/pages/home.css']);
  assert.deepEqual(colour.does, [
    'Add the meaning token `--text-1` with the value `var(--ink)` to src/tokens/t.css.',
    'Replace each use of `#343434` with `var(--ink)`, which is `#333333`. It has 2 uses. The first are: src/pages/home.css:2, src/pages/home.css:3.',
    'A merge changes pixels. Change no other value.',
  ]);
  assert.deepEqual(spacing.does, ['Add the token `--spacing-8` with the value `8px` to src/tokens/t.css.']);
  assert.deepEqual(spacing.verify, [
    `\`${DS}/measure.mjs\` prints a \`values\` number that is not higher than before the chunk.`,
    `If out/baseline/index.json exists, \`${DS}/workshop.mjs build --out out\` prints \`WORKSHOP: built\`.`,
    `If out/baseline/index.json exists, \`${DS}/stories.mjs shoot --out out\` and then \`${DS}/stories.mjs compare --out out --only ''\` exit 0.`,
  ]);
});

test('no approval is exit 1; a repository that changed after the approval gives the check line', () => {
  const dir = fixture('react');
  proposed(dir);
  assert.deepEqual([chunks(dir).code, chunks(dir).err], [1, 'STATE: no approval of design\n']);
  steps(dir, OUT, [['state.mjs', 'approve', 'design']]);
  write(dir, { 'src/ui/Badge.tsx': '' });
  const done = chunks(dir);
  assert.deepEqual([done.code, done.err], [2, 'proposal.json: component Badge (src/ui/Badge.tsx) is not in the repository now — run draft and build again\n']);
  assert.equal(run(dir, 'chunks.mjs', []).code, 2);
  assert.equal(run(dir, 'chunks.mjs', ['gate', 'more']).code, 2);
});

test('with no scorecard files the script could not run', () => {
  const dir = project({ 'package.json': { dependencies: { react: '19' } }, 'src/a.css': '.a { color: #123456; }\n.b { color: #123456; }' });
  steps(dir, 'out', [['proposal.mjs', 'draft'], ['proposal.mjs', 'build'], ['state.mjs', 'approve', 'design']]);
  assert.deepEqual([chunks(dir, 'out').code, chunks(dir, 'out').err], [1, 'COULD NOT RUN: no scorecard.json in out — run scorecard.mjs first\n']);
});

const METER = `node ${SCRIPTS}/measure.mjs check {files}`;
const STEP = `GATE: "design-system": ${JSON.stringify(METER)}\nGATE: the step has the path of the plugin on this computer\n`;
const NONE = 'GATE: no workspace of .delivery-skills/delivery.json has this step — the owner adds it before the run\n';
const gate = (dir) => run(dir, 'chunks.mjs', ['gate']);
const UI = { 'apps/web/src/a.css': '.a { gap: 8px; }', 'src/b.tsx': 'export const B = () => null;', 'docs/a.md': 'text', '.delivery-skills/design-system.json': { roots: ['src', 'apps/web/src'] } };
const workspaces = (map) => ({ '.delivery-skills/delivery.json': { workspaces: map } });

test('gate prints the step, and fails when no workspace of delivery.json has it', () => {
  const none = gate(project());
  assert.deepEqual([none.code, none.out, none.err], [1, STEP, NONE]);
  const dir = project({ ...UI, ...workspaces({ 'apps/web': { lint: 'npx eslint {files}', meter: false }, '.': { test: false } }) });
  assert.equal(gate(dir).code, 1);
  write(dir, workspaces({ 'apps/web': { lint: 'npx eslint {files}', meter: { run: METER, files: '\\.(css|tsx)$' } }, '.': { 'design-system': `node "${SCRIPTS}/measure.mjs" check {files}` } }));
  assert.deepEqual([gate(dir).code, gate(dir).all], [0, `${STEP}GATE: held by the step meter of the workspace apps/web\nGATE: held by the step design-system of the workspace .\n`]);
  write(dir, { '.delivery-skills/delivery.json': '{' });
  assert.equal(gate(dir).code, 2);
});

test('gate does not pass on a step that does not meter the UI', () => {
  const refused = (map, reason) => {
    const done = gate(project({ ...UI, ...workspaces(map) }));
    assert.deepEqual([done.code, done.all], [1, `${STEP}GATE: the step meter of the workspace ${Object.keys(map)[0]} does not hold — ${reason}\n${NONE}`]);
  };
  refused({ docs: { meter: { run: `${METER} || true`, files: '\\.md$' } } }, 'the command must be the step and no more');
  refused({ '.': { meter: `${METER}; true` } }, 'the command must be the step and no more');
  refused({ '.': { meter: 'node "${CLAUDE_PLUGIN_ROOT}/skills/design-system/scripts/measure.mjs" check {files}' } }, 'the path is not the meter of this plugin');
  refused({ '.': { meter: `node ${SCRIPTS}/measure.mjs check` } }, 'the command must be the step and no more');
  refused({ docs: { meter: METER } }, 'no file of the layer is in the workspace and matches its files pattern');
  refused({ '.': { meter: { run: METER, files: '\\.md$' } } }, 'no file of the layer is in the workspace and matches its files pattern');
  refused({ '.': { meter: { run: METER, files: '\\.css$' } }, 'apps/web': { lint: false } }, 'no file of the layer is in the workspace and matches its files pattern');
});

const component = (name, layer, used = []) => ({ name, file: `src/${name}.tsx`, layer, files: [`src/${name}.tsx`], imports: { components: used }, stories: null });
const sources = (components, more = {}) => ({
  proposal: { stack: 'react', scales: [], merges: [], components, created: [], merged: [], split: [], contracts: [], ...more },
  inventory: { components },
  scorecard: { components: [] },
  values: { variables: [] },
  layer: { components: [], states: { base: ['default', 'disabled'], patterns: ['default', 'empty'], components: {} } },
  stack: { framework: 'react', lint: ['eslint'], workshop: null },
  workshop: { built: true },
  out: 'out',
  scripts: '/plugin/scripts',
});

test('an --out with a space is one word of the shell in each command', () => {
  const made = chunkList({ ...sources([component('Icon', 'base')]), out: 'my out', scripts: '/opt/plug in/scripts' });
  assert.equal(made.chunks[0].verify[2], "`node '/opt/plug in/scripts/stories.mjs' shoot --out 'my out' --only Icon` and then `node '/opt/plug in/scripts/stories.mjs' compare --out 'my out' --only Icon` exit 0. In a wave, the second command is `node '/opt/plug in/scripts/stories.mjs' compare --out 'my out' --only Icon --wave <the components of the other chunks of the wave>`.");
});

test('a token is written the way its name says: custom property, SCSS, Less, Tailwind theme key, and new', () => {
  const scale = (family, tokens, meaning = []) => ({ family, tokens, meaning });
  const merge = (family, intoName, into, value) => ({ family, intoName, into, values: [{ value, uses: 2, from: ['src/a.scss:1'] }] });
  const made = chunkList({ ...sources([], {
    scales: [
      scale('spacing', [{ name: '$gap', value: '16px', source: 'existing' }, { name: 'spacing-8', value: '8px', source: 'new' }], [{ name: 'gap-1', token: '$gap' }, { name: 'gap-2', token: 'spacing-8' }]),
      scale('colour', [{ name: 'colors.accent', value: '#0055ff', source: 'existing' }, { name: '@ink', value: '#333333', source: 'existing' }, { name: '--paper', value: '#ffffff', source: 'existing' }], [{ name: 'text-1', token: 'colors.accent' }, { name: 'text-2', token: '@ink' }]),
      scale('radius', [{ name: 'radius-4', value: '4px', source: 'new' }]),
    ],
    merges: [merge('spacing', '$gap', '16px', '15px'), merge('colour', 'colors.accent', '#0055ff', '#0054ff'), merge('colour', '@ink', '#333333', '#343434'), merge('colour', '--paper', '#ffffff', '#fefefe'), merge('radius', 'radius-4', '4px', '3px')],
  }), values: { variables: [{ name: '$gap', token: true, file: 'src/t.scss', family: 'spacing' }] } });
  const does = (family) => made.chunks.find((chunk) => chunk.name === family).does.map((line) => line.replace(/ It has .*$/, ''));
  assert.deepEqual(does('spacing'), [
    'Add the token `$spacing-8` with the value `8px` to src/t.scss.',
    'Add the meaning token `$gap-1` with the value `$gap` to src/t.scss.',
    'Add the meaning token `$gap-2` with the value `$spacing-8` to src/t.scss.',
    'Replace each use of `15px` with `$gap`, which is `16px`.',
    'A merge changes pixels. Change no other value.',
  ]);
  assert.deepEqual(does('colour'), [
    'Add the meaning token `$text-1` with the value of the theme key `colors.accent` to src/t.scss.',
    'Add the meaning token `$text-2` with the value `@ink` to src/t.scss.',
    'Replace each use of `#0054ff` with the theme key `colors.accent`, which is `#0055ff`.',
    'Replace each use of `#343434` with `@ink`, which is `#333333`.',
    'Replace each use of `#fefefe` with `var(--paper)`, which is `#ffffff`.',
    'A merge changes pixels. Change no other value.',
  ]);
  assert.deepEqual(does('radius').slice(0, 2), ['Add the token `$radius-4` with the value `4px` to src/t.scss.', 'Replace each use of `3px` with `$radius-4`, which is `4px`.']);
});

test('base comes before patterns, a used component before its user, and a cycle is one chunk with its members', () => {
  const made = chunkList(sources([component('List', 'patterns', ['Row']), component('Row', 'patterns', ['List', 'Icon']), component('Zed', 'base', ['Icon']), component('Icon', 'base'), component('Page', 'pages', ['List'])]));
  assert.deepEqual(made.chunks.map((chunk) => chunk.name), ['Icon', 'Zed', 'List + Row']);
  assert.deepEqual(made.lines, ['CHUNKS: 3 — workshop 0, tokens 0, base 2, patterns 1', MACHINE.trim(), 'CYCLE: List, Row — one chunk']);
  const cycle = made.chunks[2];
  assert.deepEqual(cycle.does, ['List, Row use each other. Build them in this one chunk.', 'List: Write a story for each state: default, empty.', 'Row: Write a story for each state: default, empty.']);
  assert.match(cycle.verify[2], /shoot --out out --only List,Row` and then .* compare --out out --only List,Row` exit 0\. In a wave, the second command is `node \/plugin\/scripts\/stories\.mjs compare --out out --only List,Row --wave <the components of the other chunks of the wave>`\.$/);
  assert.equal(cycle.verify[7], 'After the accept, `node /plugin/scripts/scorecard.mjs --out out` gives List and Row the status `stable`.');
});

test('a merged component has no chunk: the one that stays replaces it, and comes before each user of both', () => {
  const kept = component('IconButton', 'base');
  const gone = component('TextButton', 'base');
  const made = chunkList(sources([component('Bar', 'base', ['TextButton']), kept, gone], {
    merged: [{ id: 'dup:word:Button:abc123', keep: { name: kept.name, file: kept.file }, others: [{ name: gone.name, file: gone.file, usedBy: 1 }] }],
    contracts: [{ component: 'IconButton', file: kept.file, variants: { gap: ['sm', 'md'] }, renamed: { gap: { 1: 'sm', 2: 'md' } }, states: ['default'], drop: [], untyped: ['icon'] }],
    created: [{ id: 'missing:input', matcher: 'input', uses: 7, files: ['src/a.tsx'] }],
  }));
  assert.deepEqual(made.chunks.map((chunk) => chunk.name), ['IconButton', 'Bar']);
  assert.deepEqual(made.chunks[0].files, ['src/IconButton.tsx', 'src/TextButton.tsx']);
  assert.deepEqual(made.chunks[0].does, [
    'Replace each use of `TextButton` (src/TextButton.tsx) with `IconButton`. Write a codemod for it and run it.',
    'Delete `TextButton` and its files.',
    'Give the input `gap` these values only: sm, md.',
    'Rename the values of the input `gap`: 1 to sm, 2 to md. Write a codemod for each use and run it.',
    'Give a type to the input `icon`.',
    'Write a story for each state: default.',
  ]);
  assert.deepEqual(made.notPlanned, [{ matcher: 'input', uses: 7, files: ['src/a.tsx'] }]);
  assert.equal(made.lines.at(-1), 'NOT PLANNED: a component for input (7 uses) — the proposal gives it no name and no file');
});

test('after: the workshop and the tokens are before each component, and a component is after each one that it uses', () => {
  const scale = { family: 'radius', tokens: [{ name: 'radius-4', value: '4px', source: 'new' }], meaning: [] };
  const made = chunkList({ ...sources([component('List', 'patterns', ['Row']), component('Row', 'patterns', ['List', 'Icon']), component('Zed', 'base', ['Icon']), component('Icon', 'base'), component('Tag', 'base')], { scales: [scale] }), workshop: null });
  const [list, icon, zed, tag] = ['component:src/List.tsx#List', 'component:src/Icon.tsx#Icon', 'component:src/Zed.tsx#Zed', 'component:src/Tag.tsx#Tag'];
  assert.deepEqual(made.chunks.map((chunk) => [chunk.id, chunk.after, chunk.alone]), [
    ['workshop', undefined, true],
    ['tokens:radius', ['workshop'], true],
    [icon, ['workshop', 'tokens:radius'], undefined],
    [tag, ['workshop', 'tokens:radius'], undefined],
    [zed, ['workshop', 'tokens:radius', icon], undefined],
    [list, ['workshop', 'tokens:radius', icon], undefined],
  ]);
  const bare = chunkList(sources([component('Icon', 'base'), component('Zed', 'base', ['Icon'])]));
  assert.deepEqual(bare.chunks.map((chunk) => [chunk.after, chunk.alone]), [[undefined, undefined], [[icon], undefined]]);
});

test('alone: a chunk with a codemod or a lint ban, and a component that the inventory does not have', () => {
  const kept = component('IconButton', 'base');
  const gone = component('TextButton', 'base');
  const merged = chunkList(sources([component('Bar', 'base', ['TextButton']), kept, gone], { merged: [{ id: 'dup', keep: { name: kept.name, file: kept.file }, others: [{ name: gone.name, file: gone.file, usedBy: 1 }] }] }));
  assert.deepEqual(merged.chunks.map((chunk) => [chunk.name, chunk.after, chunk.alone]), [['IconButton', undefined, true], ['Bar', ['component:src/IconButton.tsx#IconButton'], undefined]]);
  assert.ok(!merged.chunks[0].verify[2].includes('--wave'));
  assert.ok(merged.chunks[1].verify[2].includes('--wave'));
  const contract = (more) => [{ component: 'Icon', file: 'src/Icon.tsx', variants: {}, renamed: {}, states: ['default'], drop: [], untyped: [], ...more }];
  const aloneWith = (more, extra = {}) => chunkList({ ...sources([component('Icon', 'base')], { contracts: contract(more) }), ...extra }).chunks[0].alone;
  assert.deepEqual([aloneWith({ renamed: { gap: { 1: 'sm' } } }), aloneWith({ drop: ['className'], untyped: ['icon'], variants: { gap: ['sm'] } })], [true, undefined]);
  const base = sources([component('Icon', 'base')]);
  assert.equal(chunkList({ ...base, layer: { ...base.layer, components: [{ use: 'Icon', replaces: ['i'] }] } }).chunks[0].alone, true);
  assert.equal(chunkList({ ...base, inventory: { components: [] } }).chunks[0].alone, true);
});

test('waves of chunked-delivery take the example: the workshop and the tokens are alone and first, and two components are in one wave', () => {
  const waves = join(SKILL, '../chunked-delivery/scripts/waves.mjs');
  const done = spawnSync(process.execPath, [waves, join(SKILL, 'examples/chunks.json')], { encoding: 'utf8' });
  assert.deepEqual([done.status, done.stdout], [0, [
    'wave 1: 1   (ended: chunk 2 is marked alone)',
    'wave 2: 2   (ended: chunk 2 is marked alone)',
    'wave 3: 3 4   (ended: chunk 5 waits for chunk 4: after)',
    'wave 4: 5',
    '',
  ].join('\n')]);
  const example = JSON.parse(readFileSync(join(SKILL, 'examples/chunks.json'), 'utf8'));
  assert.deepEqual(example.chunks.slice(0, 2).map((chunk) => chunk.kind), ['workshop', 'tokens']);
  const areas = spawnSync(process.execPath, [waves, join(SKILL, 'examples/areas.json')], { encoding: 'utf8' });
  assert.deepEqual([areas.status, areas.stdout.split('\n')[2]], [0, 'wave 3: 3 4']);
});

test('150 components that use each other in a chain give 150 chunks in under 5 seconds', () => {
  const all = Array.from({ length: 150 }, (_, i) => component(`C${i}`, i % 2 ? 'patterns' : 'base', i < 149 ? [`C${i + 1}`] : []));
  const started = Date.now();
  const made = chunkList(sources(all));
  assert.ok(Date.now() - started < 5000);
  assert.equal(made.chunks.length, 150);
  assert.deepEqual([made.chunks[0].name, made.chunks.at(-1).name], ['C149', 'C0']);
});

test('a new token has the form of the file of its family: theme key, SCSS, Less, custom property', () => {
  const scale = (family, name, value) => ({ family, tokens: [{ name, value, source: 'new' }], meaning: [{ name: `${family}-1`, token: name }] });
  const merge = (family, intoName, into, value) => ({ family, intoName, into, values: [{ value, uses: 2, from: ['src/a.css:1'] }] });
  const variable = (name, family, file) => ({ name, token: true, file, family });
  const values = { variables: [
    variable('colors.ink', 'colour', 'web/tailwind.config.js'), variable('colors.paper', 'colour', 'web/tailwind.config.js'), variable('colors.sky', 'colour', 'web/tailwind.config.js'), variable('--old', 'colour', 'src/t.css'),
    variable('$gap', 'spacing', 'src/t.scss'), variable('@r', 'radius', 'src/t.less'), variable('--z', 'z-index', 'src/t.css'),
    { name: '--page', token: false, file: 'src/page.css', family: 'shadow' },
  ] };
  const made = chunkList({ ...sources([], {
    scales: [scale('colour', 'blue-700', '#135775'), scale('spacing', 'spacing-8', '8px'), scale('radius', 'radius-4', '4px'), scale('z-index', 'z-10', '10'), scale('shadow', 'shadow-1', 'none')],
    merges: [merge('colour', 'blue-700', '#135775', '#135776'), merge('spacing', 'spacing-8', '8px', '7px')],
  }), values });
  const chunk = (family) => made.chunks.find((one) => one.name === family);
  assert.deepEqual(chunk('colour').does.slice(0, 3).map((line) => line.replace(/ It has .*$/, '')), [
    'Add the theme key `colors.blue-700` with the value `#135775` to web/tailwind.config.js.',
    'Add the meaning theme key `colors.colour-1` with the value of the theme key `colors.blue-700` to web/tailwind.config.js.',
    'Replace each use of `#135776` with the theme key `colors.blue-700`, which is `#135775`.',
  ]);
  assert.equal(chunk('colour').files[0], 'web/tailwind.config.js');
  assert.deepEqual(chunk('spacing').does.slice(0, 3).map((line) => line.replace(/ It has .*$/, '')), [
    'Add the token `$spacing-8` with the value `8px` to src/t.scss.',
    'Add the meaning token `$spacing-1` with the value `$spacing-8` to src/t.scss.',
    'Replace each use of `7px` with `$spacing-8`, which is `8px`.',
  ]);
  assert.deepEqual(chunk('radius').does, ['Add the token `@radius-4` with the value `4px` to src/t.less.', 'Add the meaning token `@radius-1` with the value `@radius-4` to src/t.less.']);
  assert.deepEqual(chunk('z-index').does, ['Add the token `--z-10` with the value `10` to src/t.css.', 'Add the meaning token `--z-index-1` with the value `var(--z-10)` to src/t.css.']);
  assert.equal(chunk('shadow').does[0], 'Add the theme key `boxShadow.shadow-1` with the value `none` to web/tailwind.config.js.');
  assert.equal(tokenFile(values, 'colour'), 'web/tailwind.config.js');
  assert.equal(tokenFile({ variables: [] }, 'colour'), null);
  const one = { family: 'easing', tokens: [{ name: 'ease-1', value: 'linear', source: 'new' }, { name: '--kept', value: 'ease', source: 'existing' }] };
  assert.deepEqual(['tailwind.config.ts', 'a.scss', 'a.less', 'a.css', undefined].map((file) => writtenIn(one, file)('ease-1')), ['transitionTimingFunction.ease-1', '$ease-1', '@ease-1', '--ease-1', '--ease-1']);
  assert.equal(writtenIn(one, 'a.scss')('--kept'), '--kept');
});

const HOST = "module.exports = { framework: { name: '@storybook/react-vite' } };";
const first = (dir) => readJson(dir, `${OUT}/chunks.json`).chunks[0];

test('with no workshop.json the workshop chunk names the directory and the package file of the workshop that is in the repository', () => {
  const dir = approved(fixture('react', { 'web/package.json': { scripts: { 'build-storybook': 'nx run host:build-storybook' }, devDependencies: { storybook: '^8.2.8' } }, 'web/libs/host/.storybook/main.js': HOST }));
  assert.equal(chunks(dir).code, 0);
  assert.deepEqual([first(dir).name, first(dir).files], ['repair', ['web/libs/host/.storybook/', 'web/package.json']]);
});

test('two workshops and none chosen: exit 2 with the names; --dir or workshop.json takes one', () => {
  const dir = approved(fixture('react', { 'web/package.json': { scripts: { 'build-storybook': 'storybook build' } }, 'web/libs/host/.storybook/main.js': HOST, 'web/libs/ui/.storybook/main.js': HOST, 'web/libs/ui/package.json': {} }));
  const done = chunks(dir);
  assert.deepEqual([done.code, done.err], [2, 'WORKSHOP: 2 workshops, give --dir: web/libs/host, web/libs/ui\n']);
  assert.equal(run(dir, 'chunks.mjs', ['--out', OUT, '--dir', 'web/libs/ui']).code, 0);
  assert.deepEqual(first(dir).files, ['web/libs/ui/.storybook/', 'web/package.json']);
  const wrong = run(dir, 'chunks.mjs', ['--dir', 'web', '--out', OUT]);
  assert.deepEqual([wrong.code, wrong.err], [2, 'WORKSHOP: no workshop in web (found: web/libs/host, web/libs/ui)\n']);
  write(dir, { [`${OUT}/workshop.json`]: { dir: 'web/libs/host', version: '8.0.0', built: false, stories: null, error: null } });
  assert.deepEqual((chunks(dir), first(dir).files), ['web/libs/host/.storybook/', 'web/package.json']);
});

const NATIVE = { dependencies: { react: '19', 'react-native': '0.81' } };
const CSS = { 'src/a.css': '.a { color: #123456; }\n.b { color: #123456; }' };
const ADD = (at) => [
  `Add each of these packages that ${at}package.json does not have to its \`devDependencies\`: \`storybook\`, \`@storybook/react-native-web-vite\`, \`vite\`, \`react-native-web\`, \`react-dom\`.`,
  'Use versions that the peer dependencies of `@storybook/react-native-web-vite` permit.',
  `Make ${at}.storybook/main.ts. It sets \`framework\` to \`@storybook/react-native-web-vite\` and \`stories\` to the pattern of the story files.`,
  `Make ${at}.storybook/preview.ts. Its default export has an empty \`parameters\` object.`,
  `Add the script \`build-storybook\` with the command \`storybook build\` to ${at}package.json.`,
];

test('React Native with no web workshop: the first chunk adds one, with the packages, the two config files and the script', () => {
  const dir = approved(project({ 'package.json': {}, 'apps/mobile/package.json': NATIVE, 'apps/mobile/.rnstorybook/main.ts': '', ...CSS }), 'out');
  assert.equal(chunks(dir, 'out').code, 0);
  const chunk = readJson(dir, 'out/chunks.json').chunks[0];
  assert.deepEqual([chunk.id, chunk.name, chunk.files], ['workshop', 'install', ['apps/mobile/.storybook/', 'apps/mobile/package.json']]);
  assert.deepEqual(chunk.does, [...ADD('apps/mobile/'), 'Do not change the on-device workshop in apps/mobile/.rnstorybook.', 'Do not change a component or a page.']);
  assert.deepEqual(chunk.verify, [`\`${DS}/workshop.mjs build --out out\` prints \`WORKSHOP: built\`.`]);

  const old = approved(project({ 'package.json': NATIVE, '.storybook/main.ts': '', '.storybook/storybook.requires.ts': '', ...CSS }), 'out');
  chunks(old, 'out');
  const moved = readJson(old, 'out/chunks.json').chunks[0];
  assert.deepEqual(moved.files, ['.storybook/', '.rnstorybook/', 'package.json']);
  assert.deepEqual(moved.does, ['Move the on-device workshop from .storybook to .rnstorybook. Correct each path to it in the Metro config and in the app.', ...ADD(''), 'Do not change a component or a page.']);

  const web = approved(project({ 'package.json': { ...NATIVE, scripts: { 'build-storybook': 'storybook build' } }, '.storybook/main.ts': "export default { framework: '@storybook/react-native-web-vite' };", ...CSS }), 'out');
  chunks(web, 'out');
  assert.deepEqual(readJson(web, 'out/chunks.json').chunks[0].does, ['Run the build of the workshop.', 'Correct each error that the build shows.', 'Do not change a component or a page.']);
});

test('react native in a monorepo: the workshop goes to the package that holds the code of the layer', () => {
  const dir = approved(project({ 'package.json': NATIVE, 'apps/mobile/package.json': NATIVE, 'apps/mobile/src/ui/Button.tsx': 'export function Button() { return null; }', '.delivery-skills/design-system.json': { roots: ['apps/mobile/src'] }, ...CSS }), 'out');
  assert.equal(chunks(dir, 'out').code, 0, chunks(dir, 'out').all);
  assert.deepEqual(readJson(dir, 'out/chunks.json').chunks[0].files, ['apps/mobile/.storybook/', 'apps/mobile/package.json']);
});
