import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { nearBy } from '../scripts/lib/story.mjs';
import { project, run, write } from './helpers.mjs';

const PAGE = '<!DOCTYPE html><html><head><style>.a{color:#333333;padding:12px}.b{color:#343434;padding:13px}</style></head><body><p class="a">One</p><p class="b">Two </script> end</p><button>Raw</button></body></html>';
const FILES = {
  'src/a.css': '.a { color: #333333; padding: 12px; }\n.a2 { color: #333333; padding: 12px; }\n.b { color: #343434; padding: 13px; }\n.b2 { color: #343434; padding: 0.8125rem; }',
  'cap/capture/capture.jsonl': `${JSON.stringify({ screen: 'home', state: 'default', status: 'ok', snapshot: 'home.html' })}\n${JSON.stringify({ screen: 'old', state: 'default', status: 'ok' })}\n${JSON.stringify({ screen: 'gone', state: 'default', status: 'UNREACHED' })}\n`,
  'cap/capture/home.html': PAGE,
};
const drafted = () => {
  const dir = project(FILES);
  assert.equal(run(dir, 'scorecard.mjs', ['--out', 'out']).code, 0);
  assert.equal(run(dir, 'proposal.mjs', ['draft', '--out', 'out']).code, 0);
  return dir;
};

test('a near value is found by the form that the browser reports, with the answer of the owner', () => {
  const draft = { scales: [
    { family: 'colour', near: [{ id: 'c1', keep: '#333333', values: [{ value: '#333333', uses: 9 }, { value: '#343434', uses: 2 }] }] },
    { family: 'spacing', near: [{ id: 's1', keep: '12px', values: [{ value: '12px', uses: 5 }, { value: '0.8125rem', uses: 1 }, { value: '2em', uses: 1 }] }] },
  ] };
  const near = nearBy(draft, [{ id: 'c1', choice: 'merge', reason: 'one grey for text' }]);
  assert.deepEqual(near.colour, { '#343434': { keep: '#333333', uses: 2, keepUses: 9, choice: 'merge', reason: 'one grey for text' } });
  assert.deepEqual(near.spacing, { '13px': { keep: '12px', uses: 1, keepUses: 5, choice: null, reason: '' } });
});

test('the story holds each screen that has a copy, the steps and the near values, and no screen can end the script', () => {
  const dir = drafted();
  const done = run(dir, 'story.mjs', ['--out', 'out', '--capture', 'cap']);
  assert.equal(done.out, 'STORY: 1 of 1 screens, 4 steps — out/story.html\n');
  const html = readFileSync(join(dir, 'out/story.html'), 'utf8');
  assert.ok(html.includes('<button data-i="0">home · default</button>'));
  assert.equal((html.match(/<\/script>/g) ?? []).length, 3);
  const data = JSON.parse(html.match(/id="data">(.*?)<\/script>/s)[1]);
  assert.deepEqual(Object.keys(data.near.colour), ['#343434']);
  assert.deepEqual(data.steps.map((step) => step.id), data.lessons.map((lesson) => lesson.id).sort((a, b) => data.steps.findIndex((s) => s.id === a) - data.steps.findIndex((s) => s.id === b)));
  assert.equal(JSON.parse(html.match(/id="snap-0">(.*?)<\/script>/s)[1]), PAGE);
  assert.ok(!/https?:\/\//.test(html.replace(/id="snap-0">.*?<\/script>/s, '')));
});

test('with no capture, or a capture with no copy of a screen, the story could not run and names the way out', () => {
  const dir = drafted();
  assert.match(run(dir, 'story.mjs', ['--out', 'out']).err, /^COULD NOT RUN: no capture of ui-audit — run its capture step/);
  write(dir, { 'cap/capture/capture.jsonl': `${JSON.stringify({ screen: 'old', state: 'default', status: 'ok' })}\n` });
  const old = run(dir, 'story.mjs', ['--out', 'out', '--capture', 'cap']);
  assert.deepEqual([old.code, old.err], [1, 'COULD NOT RUN: the capture holds no copy of a screen — it is older than this version; run the capture step of ui-audit again\n']);
  assert.equal(run(dir, 'story.mjs', ['--capture', 'cap']).code, 2);
  assert.equal(run(project({ 'src/a.css': '' }), 'story.mjs', ['--out', 'out', '--capture', 'cap']).err, 'COULD NOT RUN: no proposal.draft.json — run proposal.mjs draft first\n');
});

test('side margins are not gaps, and a component that is not a custom element is not used as a selector', () => {
  const dir = drafted();
  run(dir, 'story.mjs', ['--out', 'out', '--capture', 'cap']);
  const html = readFileSync(join(dir, 'out/story.html'), 'utf8');
  assert.ok(!/'margin-left'|'margin-right'/.test(html));
  assert.ok(html.includes("/-|^\\[|^\\./.test(entry.use)"));
});
