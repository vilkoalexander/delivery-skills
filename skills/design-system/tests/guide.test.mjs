import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fixture, project, run, SKILL } from './helpers.mjs';

const lessons = JSON.parse(readFileSync(join(SKILL, 'guide/lessons.json'), 'utf8'));

test('each part of the guide has a stage, a reason, what the skill does and what the owner decides', () => {
  assert.ok(lessons.length >= 8);
  for (const lesson of lessons) {
    assert.ok(['evaluate', 'design', 'build', 'migrate'].includes(lesson.stage), lesson.id);
    for (const key of ['title', 'why', 'how', 'decide']) assert.ok(lesson[key]?.length > 10, `${lesson.id}.${key}`);
    if (['scale', 'one-value', 'type', 'usage'].includes(lesson.id)) assert.ok(lesson.screen.length > 10, `${lesson.id}.screen`);
  }
  assert.equal(new Set(lessons.map((lesson) => lesson.id)).size, lessons.length);
});

test('the guide has a picture from the repository for each part, and no script', () => {
  const dir = fixture('angular');
  assert.equal(run(dir, 'scorecard.mjs', ['--out', 'out']).code, 0);
  const done = run(dir, 'guide.mjs', ['--out', 'out']);
  assert.equal(done.out, `GUIDE: ${lessons.length} parts — out/guide.html\n`);
  const html = readFileSync(join(dir, 'out/guide.html'), 'utf8');
  for (const lesson of lessons) assert.ok(html.includes(`<section id="${lesson.id}">`), lesson.id);
  assert.equal((html.match(/class="picture"/g) ?? []).length, lessons.length);
  assert.ok(!html.includes('No picture.'));
  assert.ok(!/<script|https?:\/\//.test(html));
});

test('a repository with nothing to show gives a guide that says so, not an empty picture', () => {
  const dir = project({ 'src/a.css': '.a { color: #123456; }' });
  run(dir, 'scorecard.mjs', ['--out', 'out']);
  assert.equal(run(dir, 'guide.mjs', ['--out', 'out']).code, 0);
  assert.match(readFileSync(join(dir, 'out/guide.html'), 'utf8'), /no two colours that are near each other/);
});

test('with no scorecard the guide could not run', () => {
  const dir = project({ 'src/a.css': '' });
  const done = run(dir, 'guide.mjs', ['--out', 'out']);
  assert.deepEqual([done.code, done.err, existsSync(join(dir, 'out/guide.html'))], [1, 'COULD NOT RUN: no values.json — run scorecard.mjs first\n', false]);
  assert.equal(run(dir, 'guide.mjs', []).code, 2);
});
