import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

const script = join(import.meta.dirname, '../scripts/components.mjs');
const artifacts = join(import.meta.dirname, '../../delivery-pipeline/scripts/artifacts.mjs');
const BUTTON = { use: 'ui-button', replaces: ['button', '[mat-button]'] };
const CHECK = { use: 'ui-checkbox', replaces: ['input[type=checkbox]', 'mat-checkbox'] };
const INPUT = { use: 'ui-input', replaces: ['input', 'textarea'] };

function project(files, components = [BUTTON, CHECK, INPUT]) {
  const dir = mkdtempSync(join(tmpdir(), 'ui-audit-components-'));
  mkdirSync(join(dir, '.delivery-skills'), { recursive: true });
  writeFileSync(join(dir, '.delivery-skills/verify.md'), '# Verify recipe\n\nSurface: web app at http://127.0.0.1:1\n');
  writeFileSync(join(dir, '.delivery-skills/ui-audit.json'), `${JSON.stringify({ instances: [{ name: 'local', url: 'http://127.0.0.1:1', shared: true }], components })}\n`);
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, 'src', name)), { recursive: true });
    writeFileSync(join(dir, 'src', name), body);
  }
  return dir;
}
const run = (dir, args = []) => spawnSync(process.execPath, [script, 'src', ...args], { encoding: 'utf8', cwd: dir });
const raws = (r) => r.stdout.split('\n').filter((l) => l.startsWith('RAW '));

test('a raw element is listed with file, line and the component to use; a base component counts as a use', () => {
  const r = run(project({ 'a.component.html': '<div>\n  <button class="x">Go</button>\n  <ui-button>Ok</ui-button>\n  <button ui-button>Ok</button>\n</div>\n' }));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(raws(r), ['RAW ui-button: a.component.html:2 <button> (button)']);
  assert.match(r.stdout, /^COMPONENTS: ui-button 2 uses, 1 raw; ui-checkbox 0 uses, 0 raw; ui-input 0 uses, 0 raw$/m);
});

test('a matcher with an attribute wins over a bare tag; an attribute matcher needs no tag', () => {
  const r = run(project({ 'b.html': '<input type="checkbox">\n<input type="text">\n<input>\n<a mat-button href="/x">x</a>\n<mat-checkbox [checked]="on"></mat-checkbox>\n<textarea></textarea>\n' }));
  assert.deepEqual(raws(r), [
    'RAW ui-button: b.html:4 <a> ([mat-button])',
    'RAW ui-checkbox: b.html:1 <input> (input[type=checkbox])',
    'RAW ui-checkbox: b.html:5 <mat-checkbox> (mat-checkbox)',
    'RAW ui-input: b.html:2 <input> (input)',
    'RAW ui-input: b.html:3 <input> (input)',
    'RAW ui-input: b.html:6 <textarea> (textarea)',
  ]);
});

test('a tag over several lines with > inside a quoted value is one element, at the line where it opens', () => {
  const r = run(project({ 'c.html': '<p>x</p>\n<button\n  (click)="n > 1 ? a() : b()"\n  ui-button>\n  Go</button>\n<button\n  [disabled]="n > 2">No</button>\n' }));
  assert.deepEqual(raws(r), ['RAW ui-button: c.html:6 <button> (button)']);
});

test('an inline template in a .ts file is scanned; other code in the file is not', () => {
  const body = "const list: Array<button> = [];\n@Component({\n  selector: 'app-x',\n  template: `\n    <button>Go</button>\n  `,\n})\nexport class X {}\n";
  assert.deepEqual(raws(run(project({ 'x.component.ts': body }))), ['RAW ui-button: x.component.ts:5 <button> (button)']);
});

test('the file that defines a base component and the template beside it are not scanned', () => {
  const r = run(project({
    'ui/button.component.ts': "@Component({ selector: 'ui-button, button[ui-button]', templateUrl: './button.component.html' })\nexport class B {}\n",
    'ui/button.component.html': '<button class="inner"><ng-content/></button>\n',
    'page.html': '<button>raw</button>\n',
  }));
  assert.deepEqual(raws(r), ['RAW ui-button: page.html:1 <button> (button)']);
});

test('jsx: a component named as the tag is a use, an arrow function in a prop does not cut the tag', () => {
  const r = run(project({ 'Page.tsx': 'export function Page() {\n  return (<div>\n    <Button onClick={() => go()} kind="primary">Go</Button>\n    <button onClick={() => go()} className="x">Raw</button>\n  </div>);\n}\n' }, [{ use: 'Button', replaces: ['button'] }]));
  assert.deepEqual(raws(r), ['RAW Button: Page.tsx:4 <button> (button)']);
  assert.match(r.stdout, /^COMPONENTS: Button 1 uses, 1 raw$/m);
});

test('tests, stories and node_modules are not scanned', () => {
  const r = run(project({ 'a.spec.ts': 'template: `<button>x</button>`', 'a.stories.tsx': '<button>x</button>', 'node_modules/lib/a.html': '<button>x</button>', 'ok.html': '<p>fine</p>' }));
  assert.deepEqual(raws(r), []);
});

test('--out writes components.json and prints ten RAW lines for a component, then the count of the rest', () => {
  const dir = project({ 'many.html': '<button>x</button>\n'.repeat(13) }, [BUTTON]);
  mkdirSync(join(dir, 'out'));
  const r = run(dir, ['--out', 'out']);
  assert.equal(raws(r).length, 11);
  assert.equal(raws(r)[10], 'RAW ui-button: 3 more in components.json');
  const data = JSON.parse(readFileSync(join(dir, 'out/components.json'), 'utf8'));
  assert.equal(data.components[0].raw.length, 13);
  assert.deepEqual(data.components[0].raw[12], { file: 'many.html', line: 13, tag: 'button', matcher: 'button' });
});

test('a layer with no components: exit 1 with what to add', () => {
  const r = run(project({ 'a.html': '<button>x</button>' }, []));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^COMPONENTS: the layer names no components/);
});

const INVENTORY = {
  components: [{ name: 'UiInput', layer: 'base' }, { name: 'UiButton', layer: 'base' }, { name: 'UiCard', layer: 'patterns' }, { name: 'Page', layer: 'pages' }],
  elements: [{ matcher: 'input, textarea', use: 'ui-input', uses: 0, raw: [] }, { matcher: '[mat-button]', use: null, uses: 0, raw: [] }],
};
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, stdio: 'ignore' });
function withInventory(dir) {
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'one');
  mkdirSync(join(dir, '.delivery-skills/design-system'), { recursive: true });
  let roots = null;
  try { roots = JSON.parse(readFileSync(join(dir, '.delivery-skills/design-system.json'), 'utf8')).roots; } catch { /* no layer file */ }
  const madeFrom = { roots: roots ?? ['.'], layer: '.delivery-skills/design-system.json' };
  writeFileSync(join(dir, '.delivery-skills/design-system/inventory.json'), JSON.stringify({ ...INVENTORY, madeFrom }));
  execFileSync(process.execPath, [artifacts, 'put', 'ds-inventory', '.delivery-skills/design-system/inventory.json'], { cwd: dir });
  return dir;
}
const PAGE = { 'a.html': '<input>\n<ui-input></ui-input>\n<button>x</button>\n<a mat-button>y</a>\n' };

test('no components in the layer and a fresh inventory: the components come from the inventory', () => {
  const r = run(withInventory(project(PAGE, [])));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split('\n'), [
    'COMPONENTS: from the design system — 2 base, 1 patterns',
    'COMPONENTS: ui-input 1 uses, 1 raw',
    'RAW ui-input: a.html:1 <input> (input)',
  ]);
});

test('components in the layer win over a fresh inventory, with no line', () => {
  const r = run(withInventory(project(PAGE, [BUTTON])));
  assert.deepEqual(r.stdout.trim().split('\n'), ['COMPONENTS: ui-button 0 uses, 2 raw', 'RAW ui-button: a.html:3 <button> (button)', 'RAW ui-button: a.html:4 <a> ([mat-button])']);
});

test('a stale inventory: the stale line, and the layer is used', () => {
  const dir = withInventory(project(PAGE, []));
  writeFileSync(join(dir, 'src/b.html'), '<input>\n');
  const dirty = run(dir);
  assert.equal(dirty.status, 1);
  assert.equal(dirty.stdout.trim(), 'COMPONENTS: the inventory of the design system is stale — run its scorecard');
  assert.match(dirty.stderr, /^COMPONENTS: the layer names no components/);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'two');
  assert.match(run(dir).stdout, /^COMPONENTS: the inventory of the design system is stale/);
});

test('a stale inventory and components in the layer: the layer wins, with no line', () => {
  const dir = withInventory(project(PAGE, [BUTTON]));
  writeFileSync(join(dir, 'src/b.html'), '<input>\n');
  assert.doesNotMatch(run(dir).stdout, /design system/);
});

const STALE = /^COMPONENTS: the inventory of the design system is stale/;
const FRESH = /^COMPONENTS: from the design system/;

test('a commit in a root of the design system that is not in <app-root> makes the inventory stale', () => {
  const dir = project(PAGE, []);
  mkdirSync(join(dir, 'libs/ui'), { recursive: true });
  mkdirSync(join(dir, 'tools'));
  writeFileSync(join(dir, '.delivery-skills/design-system.json'), JSON.stringify({ roots: ['src', 'libs'] }));
  withInventory(dir);
  writeFileSync(join(dir, 'tools/a.html'), '<input>\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'not in a root');
  assert.match(run(dir).stdout, FRESH);
  writeFileSync(join(dir, 'libs/ui/button.ts'), 'export class UiButton {}\n');
  assert.match(run(dir).stdout, STALE);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'the library got a button');
  assert.match(run(dir).stdout, STALE);
});

test('with no roots the whole repository is asked, and a change of the layer file makes the inventory stale', () => {
  const dir = project(PAGE, []);
  writeFileSync(join(dir, '.delivery-skills/design-system.json'), JSON.stringify({ states: {} }));
  withInventory(dir);
  mkdirSync(join(dir, 'libs'));
  writeFileSync(join(dir, 'libs/a.ts'), '');
  assert.match(run(dir).stdout, STALE);
  const other = withInventory(project(PAGE, []));
  writeFileSync(join(other, '.delivery-skills/design-system.json'), JSON.stringify({ roots: ['src'] }));
  assert.match(run(other).stdout, STALE);
});

test('app-root . : the files of .delivery-skills do not make the inventory stale', () => {
  const dir = withInventory(project(PAGE, []));
  const r = spawnSync(process.execPath, [script, '.'], { encoding: 'utf8', cwd: dir });
  assert.match(r.stdout, FRESH);
});

test('an inventory that does not say what it was made from is stale', () => {
  const dir = withInventory(project(PAGE, []));
  writeFileSync(join(dir, '.delivery-skills/design-system/inventory.json'), JSON.stringify(INVENTORY));
  assert.match(run(dir).stdout, STALE);
});
