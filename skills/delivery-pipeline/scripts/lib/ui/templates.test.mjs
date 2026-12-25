import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { elements, matches, parseMatcher, sourceFiles } from './templates.mjs';

test('elements gives tag, attributes and line of a whole template', () => {
  const found = elements('a.html', '<div>\n  <button class="x" [disabled]="off">Go</button>\n</div>\n');
  assert.deepEqual(found.map((e) => [e.tag, e.line]), [['div', 1], ['button', 2]]);
  assert.equal(found[1].attrs.get('class'), 'x');
  assert.ok(found[1].attrs.has('disabled'));
});

test('elements reads each inline template of a script file, with the line in the file', () => {
  const found = elements('a.component.ts', "const a = 1;\n@Component({ template: `\n<input>` })\n");
  assert.deepEqual(found.map((e) => [e.tag, e.line]), [['input', 3]]);
});

test('a script file with no inline template has no elements', () => {
  assert.deepEqual(elements('a.ts', 'const a = x < 3 && y > 2;'), []);
});

test('a JSX attribute that holds braces does not hide its element', () => {
  const found = elements('a.tsx', "<div style={{ padding: 13 }}><button style={{color:'red'}} onClick={() => { go(); }}>x</button></div>");
  assert.deepEqual(found.map((e) => e.tag), ['div', 'button']);
  assert.equal(found[0].attrs.get('style'), '{ padding: 13 }');
  assert.ok(found[1].attrs.has('onClick'));
});

test('a matcher with an attribute and a value', () => {
  const m = parseMatcher('input[type=checkbox]');
  assert.deepEqual([m.tag, m.attr, m.value], ['input', 'type', 'checkbox']);
  assert.equal(parseMatcher('a b'), null);
  assert.equal(parseMatcher(''), null);
});

test('matches: tag, attribute, and attribute with a value', () => {
  const [box, text] = elements('a.html', '<input type="checkbox"><input mat-input>');
  assert.equal(matches(parseMatcher('input[type=checkbox]'), box), true);
  assert.equal(matches(parseMatcher('input[type=checkbox]'), text), false);
  assert.equal(matches(parseMatcher('[mat-input]'), text), true);
  assert.equal(matches(parseMatcher('button'), text), false);
});

test('sourceFiles skips node_modules, dist and story files', () => {
  const root = mkdtempSync(join(tmpdir(), 'templates-'));
  for (const file of ['src/a.html', 'node_modules/x.html', 'dist/y.html', 'src/a.stories.ts', 'src/a.spec.ts', 'src/a.css']) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), '');
  }
  assert.deepEqual(sourceFiles(root).map((f) => relative(root, f)), ['src/a.html']);
});
