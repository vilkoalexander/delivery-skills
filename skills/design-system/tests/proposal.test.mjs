import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { commit, fixture, project, readJson, run, SKILL, write } from './helpers.mjs';
import { page } from '../scripts/lib/page.mjs';

const proposal = (dir, command) => run(dir, 'proposal.mjs', [command, '--out', 'out']);
const answer = (id, choice, more = {}) => ({ id, choice, reason: 'because the code shows it', ...more });

// One question of each kind: a near pair, a colour with two roles, two buttons, an unsorted component, unnamed variants.
const FILES = {
  'package.json': { dependencies: { react: '19' } },
  '.delivery-skills/design-system.json': { roots: ['src'], layers: { tokens: ['^src/tokens/'], base: ['^src/ui/'], pages: ['^src/pages/'] } },
  'src/tokens/t.css': ':root { --ink: #333333; }',
  'src/pages/home.css': '.a { color: #333333; background: #333333; }\n.b { color: #343434; }\n.c { color: #343434; gap: 8px; }\n.d { gap: 8px; }',
  'src/ui/IconButton.tsx': 'export function IconButton() { return <i />; }',
  'src/ui/TextButton.tsx': 'export function TextButton() { return <b />; }',
  'src/ui/Stack.tsx': "type P = { gap: '1' | '2' | '3' };\nexport function Stack({ gap }: P) { return <i />; }",
  'src/lib/Old.tsx': 'export function Old() { return <u />; }',
  'src/pages/Home.tsx': 'export function Home() { return <main><IconButton /><TextButton /><Stack /></main>; }',
};
const KINDS = ['merge', 'scale', 'role', 'duplicate', 'layer', 'variant-names'];
const drafted = (more = {}) => {
  const dir = project({ ...FILES, ...more });
  const done = proposal(dir, 'draft');
  assert.equal(done.code, 0, done.err);
  const id = Object.fromEntries(readJson(dir, 'out/to-decide.json').map((q) => [q.kind, q.id]));
  const all = [answer(id.merge, 'merge'), answer(id.role, 'text'), answer(id.duplicate, 'same'), answer(id.layer, 'base'), answer(id['variant-names'], 'rename', { names: ['sm', 'md', 'lg'] })];
  return { dir, done, id, all };
};
const built = (more) => { const made = drafted(more); write(made.dir, { 'out/decisions.json': made.all }); const done = proposal(made.dir, 'build'); assert.equal(done.code, 0, done.err); return { ...made, done }; };

test('the draft counts what the two libraries find and asks one question of each kind', () => {
  const { dir, done } = drafted();
  assert.equal(done.out, 'DRAFT: 3 tokens (1 existing, 2 new) · 1 near groups · 1 duplicates · 0 missing · 0 splits · 3 contracts\nTO DECIDE: 5 questions\n');
  const questions = readJson(dir, 'out/to-decide.json');
  assert.deepEqual(questions.map((q) => [q.id.replace(/:[0-9a-f]{6}$/, ''), q.kind, q.choices]), [
    ['near:colour:#333333', 'merge', ['merge', 'keep-both']],
    ['role:colour:#333333', 'role', ['text', 'surface', 'none']],
    ['dup:word:Button', 'duplicate', ['same', 'different']],
    ['layer:src/lib/Old.tsx#Old', 'layer', ['tokens', 'base', 'patterns', 'domain', 'pages']],
    ['names:src/ui/Stack.tsx#Stack:gap', 'variant-names', ['rename', 'keep']],
  ]);
  assert.ok(questions.every((q) => q.evidence.length));
  assert.match(questions[0].question, /#333333 \(2 uses, token --ink\), #343434 \(2 uses\)/);
});

test('the ids are the same on a second draft', () => {
  const { dir } = drafted();
  const first = readFileSync(join(dir, 'out/to-decide.json'), 'utf8');
  proposal(dir, 'draft');
  assert.equal(readFileSync(join(dir, 'out/to-decide.json'), 'utf8'), first);
});

test('build refuses each invalid answer with one line, and removes the proposal of an older build', () => {
  const { dir, id } = built();
  assert.ok(existsSync(join(dir, 'out/proposal.json')));
  write(dir, { 'out/decisions.json': [answer('what', 'merge'), answer('toString', 'merge'), answer(id.merge, 'maybe'), { id: id.role, choice: 'text', reason: 'short' }, answer(id['variant-names'], 'rename', { names: ['sm', 'md'] }), answer(id.duplicate, 'same'), answer(id.duplicate, 'same')] });
  const done = proposal(dir, 'build');
  assert.equal(done.code, 2);
  assert.deepEqual(done.err.trim().split('\n'), [
    'decisions.json: [0]: unknown id "what"',
    'decisions.json: [1]: unknown id "toString"',
    `decisions.json: [2]: ${id.merge}: choice must be one of merge, keep-both`,
    `decisions.json: [3]: ${id.role}: reason must say why, in 12 characters or more`,
    `decisions.json: [4]: ${id['variant-names']}: names must be 3 different names in lower case`,
    `decisions.json: [6]: ${id.duplicate} has two answers`,
    `decisions.json: no answer for ${id.layer}`,
  ]);
  assert.equal(existsSync(join(dir, 'out/proposal.json')), false);
});

test('with each answer the proposal has the merge, the role, the layer, the kept component and the names', () => {
  const { dir, done } = built();
  assert.equal(done.out, 'DECIDED: 5 questions — 1 merges, 0 kept apart\nPROPOSAL: 2 tokens (1 new, 1 with a role) · 1 merges that move 2 uses · 5 components · create 0 · merge 1 · split 0 · 3 contracts\n');
  const made = readJson(dir, 'out/proposal.json');
  assert.deepEqual(made.merges.map((m) => [m.into, m.intoName, m.intoUses, m.values.map((v) => [v.value, v.name, v.source]), m.uses]), [['#333333', '--ink', 2, [['#343434', 'grey-800', 'new']], 2]]);
  const colour = made.scales.find((s) => s.family === 'colour');
  assert.deepEqual(colour.tokens.map((t) => [t.name, t.value, t.uses, t.role]), [['--ink', '#333333', 4, 'text']]);
  assert.deepEqual(colour.meaning, [{ name: 'text-1', role: 'text', token: '--ink', value: '#333333' }]);
  assert.deepEqual(made.scales.find((s) => s.family === 'spacing').tokens.map((t) => [t.name, t.source]), [['spacing-8', 'new']]);
  assert.deepEqual(made.components.find((c) => c.name === 'Old'), { name: 'Old', file: 'src/lib/Old.tsx', layer: 'base', layerBy: 'decided', from: 'src/lib/Old.tsx' });
  assert.deepEqual(made.merged.map((m) => [m.keep, m.others.map((o) => o.name)]), [[{ name: 'IconButton', file: 'src/ui/IconButton.tsx' }, ['TextButton']]]);
  const stack = made.contracts.find((c) => c.component === 'Stack');
  assert.deepEqual([stack.variants, stack.renamed], [{ gap: ['sm', 'md', 'lg'] }, { gap: { 1: 'sm', 2: 'md', 3: 'lg' } }]);
});

test('the same answers give the same file, so an approval holds after a second build', () => {
  const { dir } = built();
  const first = readFileSync(join(dir, 'out/proposal.json'), 'utf8');
  proposal(dir, 'build');
  assert.equal(readFileSync(join(dir, 'out/proposal.json'), 'utf8'), first);
});

test('keep-both makes no merge and keeps both tokens', () => {
  const { dir, id, all } = drafted();
  write(dir, { 'out/decisions.json': [answer(id.merge, 'keep-both'), ...all.slice(1)] });
  assert.match(proposal(dir, 'build').out, /^DECIDED: 5 questions — 0 merges, 1 kept apart\n/);
  const made = readJson(dir, 'out/proposal.json');
  assert.deepEqual([made.merges, made.scales.find((s) => s.family === 'colour').tokens.map((t) => t.value)], [[], ['#333333', '#343434']]);
});

test('a merge that keeps a value with one use gives a token with a name by the rule', () => {
  const dir = project({ 'src/a.css': '.f { color: #333333; }\n.g { color: #343434; }\n.h { gap: 8px; }' });
  proposal(dir, 'draft');
  const [question] = readJson(dir, 'out/to-decide.json');
  write(dir, { 'out/decisions.json': [answer(question.id, 'merge')] });
  assert.equal(proposal(dir, 'build').code, 0);
  assert.deepEqual(readJson(dir, 'out/proposal.json').scales.find((s) => s.family === 'colour').tokens.map((t) => [t.name, t.value, t.uses]), [['grey-800', '#333333', 2]]);
});

test('an answer whose question is gone is dropped, not applied', () => {
  const { dir, id, all } = drafted();
  write(dir, { 'out/decisions.json': all, 'src/pages/home.css': '.a { color: #333333; background: #333333; gap: 8px; }\n.d { gap: 8px; }' });
  proposal(dir, 'draft');
  const done = proposal(dir, 'build');
  assert.equal(done.code, 0, done.err);
  assert.ok(done.out.startsWith(`DROPPED: ${id.merge}\n`));
  assert.deepEqual(readJson(dir, 'out/proposal.json').merges, []);
});

test('an answer is not used for a question whose members changed', () => {
  const changed = (files) => {
    const { dir, id, all } = drafted();
    write(dir, { 'out/decisions.json': all, ...files });
    proposal(dir, 'draft');
    const done = proposal(dir, 'build');
    return { done, id };
  };
  const value = changed({ 'src/pages/new.css': '.x { color: #323232; }\n.y { color: #323232; }' });
  assert.equal(value.done.code, 2);
  assert.match(value.done.err, /^decisions\.json: no answer for near:colour:#3[23]3[23]3[23]:[0-9a-f]{6}$/m);
  const component = changed({ 'src/ui/SubmitButton.tsx': 'export function SubmitButton() { return <em />; }' });
  assert.match(component.done.err, /^decisions\.json: no answer for dup:word:Button:[0-9a-f]{6}$/m);
  const variant = changed({ 'src/ui/Stack.tsx': "type P = { gap: '2' | '3' | '4' };\nexport function Stack({ gap }: P) { return <i />; }" });
  assert.match(variant.done.err, /^decisions\.json: no answer for names:src\/ui\/Stack\.tsx#Stack:gap:[0-9a-f]{6}$/m);
});

test('a role that most uses have is not asked; many colours with no such role give 12 questions', () => {
  const clear = project({ 'src/a.css': '.a { color: #123456; }\n.b { color: #123456; }\n.c { color: #123456; }\n.d { background: #123456; }' });
  assert.match(proposal(clear, 'draft').out, /TO DECIDE: 0 questions/);
  proposal(clear, 'build');
  assert.deepEqual(readJson(clear, 'out/proposal.json').scales.find((s) => s.family === 'colour').meaning.map((m) => m.name), ['text-1']);
  const colours = Array.from({ length: 30 }, (_, i) => `#${(i * 8).toString(16).padStart(2, '0')}00ff`).map((c, i) => `.t${i} { color: ${c}; }\n.s${i} { background: ${c}; }`).join('\n');
  const many = proposal(project({ 'src/a.css': colours }), 'draft');
  assert.match(many.out, /^ROLES NOT ASKED: colour \d+ tokens with fewer uses get no role$/m);
  assert.equal(Number(many.out.match(/TO DECIDE: (\d+)/)[1]) <= 24, true);
});

test('a repository with no tokens and no components gives a draft with no question', () => {
  const dir = project({ 'src/a.css': '.a { color: #123456; }\n.b { color: #123456; }' });
  assert.equal(proposal(dir, 'draft').out, 'DRAFT: 1 tokens (0 existing, 1 new) · 0 near groups · 0 duplicates · 0 missing · 0 splits · 0 contracts\nTO DECIDE: 0 questions\n');
  assert.equal(proposal(dir, 'build').code, 0);
  assert.deepEqual(readJson(dir, 'out/proposal.json').scales.find((s) => s.family === 'colour').tokens.map((t) => t.name), ['blue-800']);
});

test('build with no draft could not run; a wrong command is usage', () => {
  const dir = project(FILES);
  assert.deepEqual([proposal(dir, 'build').code, proposal(dir, 'build').err], [1, 'COULD NOT RUN: no proposal.draft.json — run draft first\n']);
  assert.equal(run(dir, 'proposal.mjs', ['draft']).code, 2);
});

test('check passes for a new proposal and fails when a token, its value, a component or a layer changed', () => {
  const { dir } = built();
  assert.deepEqual([proposal(dir, 'check').code, proposal(dir, 'check').err], [0, '']);
  write(dir, { 'src/tokens/t.css': ':root { --ink: #ff0000; }' });
  assert.equal(proposal(dir, 'check').err, 'proposal.json: colour token --ink (#333333) is not in the repository now — run draft and build again\n');
  write(dir, { 'src/tokens/t.css': ':root { --ink: #333333; }', 'src/ui/Stack.tsx': '', '.delivery-skills/design-system.json': { roots: ['src'], layers: { tokens: ['^src/tokens/'], patterns: ['^src/ui/'], pages: ['^src/pages/'] } } });
  const done = proposal(dir, 'check');
  assert.equal(done.code, 2);
  assert.deepEqual(done.err.trim().split('\n'), [
    'proposal.json: component IconButton (src/ui/IconButton.tsx) is patterns now, not base — run draft and build again',
    'proposal.json: component Stack (src/ui/Stack.tsx) is not in the repository now — run draft and build again',
    'proposal.json: component TextButton (src/ui/TextButton.tsx) is patterns now, not base — run draft and build again',
  ]);
});

test('the draft of the Angular fixture names its split and its contracts', () => {
  const dir = fixture('angular');
  assert.match(proposal(dir, 'draft').out, /· 1 splits · 3 contracts\n/);
});

test('examples/decisions.json has one answer of each kind and each has a reason', () => {
  const rows = JSON.parse(readFileSync(join(SKILL, 'examples/decisions.json'), 'utf8'));
  assert.deepEqual(rows.map((row) => row.id.split(':')[0]), ['near', 'scale', 'role', 'dup', 'layer', 'names']);
  assert.ok(rows.every((row) => row.reason.length >= 12));
  assert.equal(KINDS.length, rows.length);
});

test('text styles that the code sets two times, or that have a name, are in the draft and the proposal', () => {
  const dir = project({ 'src/t.scss': '@mixin title { font-size: 24px; line-height: 32px; font-weight: 600; }\n.a { font-size: 14px; line-height: 20px; }\n.b { font-size: 14px; line-height: 20px; }\n.c { font-size: 48px; line-height: 60px; }' });
  assert.match(proposal(dir, 'draft').out, /^TEXT STYLES: 2 — 1 have a name today$/m);
  assert.equal(proposal(dir, 'build').code, 0);
  const made = readJson(dir, 'out/proposal.json');
  assert.deepEqual(made.textStyles.map((t) => [t.name, t.source, t.size, t.lineHeight, t.weight, t.uses]), [['text-14px-regular', 'new', '14px', '20px', null, 2], ['title', 'existing', '24px', '32px', '600', 0]]);
  assert.equal(made.counts.textStyles, 2);
});

test('each merged value has the parts of a look that its properties set', () => {
  const { dir } = built();
  assert.deepEqual(readJson(dir, 'out/proposal.json').merges.map((m) => m.values.map((v) => v.props)), [[['color']]]);
  const css = '.a { color: #333333; }\n.b { color: #333333; }\n.b2 { color: #333333; }\n.b3 { color: #333333; }\n.c { border: 1px solid #343434; box-shadow: 0 0 2px #343434; }\n.d { fill: #323232; }\n.e { background: #343434; }';
  const mixed = project({ 'src/a.css': css });
  proposal(mixed, 'draft');
  write(mixed, { 'out/decisions.json': readJson(mixed, 'out/to-decide.json').map((q) => answer(q.id, q.choices[0])) });
  assert.equal(proposal(mixed, 'build').code, 0);
  assert.deepEqual(readJson(mixed, 'out/proposal.json').merges[0].values.map((v) => [v.value, v.props]), [['#343434', ['background', 'border-color']], ['#323232', []]]);
});

const SPACED = {
  'src/a.scss': '.a { margin: 15px; padding: 16px; gap: 30px; }\n.b { margin: 15px; padding: 16px; gap: 30px; font-size: 13px; }\n.c { padding: 16px; margin: 8px; font-size: 13px; }\n.d { margin: 8px; font-size: 14px; }\n.e { font-size: 14px; }\n',
};

test('values off the steps give one question for the family, with the places that move', () => {
  const dir = project(SPACED);
  commit(dir);
  assert.equal(run(dir, 'proposal.mjs', ['draft', '--out', 'out']).code, 0);
  const asked = readJson(dir, 'out/to-decide.json').filter((question) => question.kind === 'scale');
  assert.deepEqual(asked.map((question) => question.choices), [['copy', 'designed']]);
  assert.match(asked[0].question, /^1 spacing values in 2 places are off a 4 px grid\. "designed" moves each to the nearest step: 30px → 32px \(2 uses\)\./);
});

test('designed moves each value to its step and makes the step that is not there; copy moves nothing', () => {
  const dir = project(SPACED);
  commit(dir);
  run(dir, 'proposal.mjs', ['draft', '--out', 'out']);
  const questions = readJson(dir, 'out/to-decide.json');
  const answer = (pick) => questions.map((question) => ({ id: question.id, choice: question.kind === 'scale' ? pick : question.kind === 'merge' ? 'keep-both' : question.choices[0], reason: 'the grid of the design system' }));
  write(dir, { 'out/decisions.json': answer('designed') });
  const built = run(dir, 'proposal.mjs', ['build', '--out', 'out']);
  assert.equal(built.code, 0, built.all);
  const proposal = readJson(dir, 'out/proposal.json');
  const move = proposal.merges.find((merge) => merge.rule);
  assert.deepEqual([move.into, move.intoName, move.values.map((line) => line.value), move.uses, move.question], ['32px', 'spacing-32', ['30px'], 2, questions.find((question) => question.kind === 'scale').id]);
  const spacing = proposal.scales.find((one) => one.family === 'spacing').tokens.map((token) => token.value);
  assert.ok(spacing.includes('32px') && !spacing.includes('30px'), spacing.join(' '));
  assert.equal(run(dir, 'proposal.mjs', ['check', '--out', 'out']).code, 0);
  assert.match(page(proposal, answer('designed')), /This move puts the value on a 4 px grid\./);

  write(dir, { 'out/decisions.json': answer('copy') });
  assert.equal(run(dir, 'proposal.mjs', ['build', '--out', 'out']).code, 0);
  assert.deepEqual(readJson(dir, 'out/proposal.json').merges.filter((merge) => merge.rule), []);
});
