import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { project, readJson, run } from './helpers.mjs';

const LAYER = { roots: ['.'], layers: { tokens: ['^tokens/'], base: ['^base/'], pages: ['^pages/'] } };
const scan = (files, layer = LAYER) => {
  const dir = project({ ...(layer ? { '.delivery-skills/design-system.json': layer } : {}), ...files });
  const done = run(dir, 'values.mjs', ['--out', 'out']);
  return { ...done, values: done.code === 0 ? readJson(dir, 'out/values.json') : null };
};

test('a literal in a page is raw; the same literal in the tokens layer is not', () => {
  const { values } = scan({ 'tokens/t.css': ':root { --blue: #00f; }\n.swatch { color: #00f; }', 'pages/a.css': '.a {\n  color: #00f;\n}' });
  assert.deepEqual(values.raw, [{ file: 'pages/a.css', line: 2, prop: 'color', value: '#00f', family: 'colour', layer: 'pages', why: 'literal' }]);
  assert.deepEqual(values.variables.map((v) => [v.name, v.family, v.uses]), [['--blue', 'colour', 0]]);
});

test('a token on a look property in a page is raw with why look; in base it is not', () => {
  const { values } = scan({ 'pages/a.css': '.a { color: var(--text); }', 'base/b.css': '.b { color: var(--text); }' });
  assert.deepEqual(values.raw.map((r) => [r.file, r.why]), [['pages/a.css', 'look']]);
});

test('a literal in base is raw', () => {
  assert.deepEqual(scan({ 'base/b.scss': '.b { padding: 4px; }' }).values.raw.map((r) => [r.file, r.family, r.layer]), [['base/b.scss', 'spacing', 'base']]);
});

test('a layout property with a token in a page is not raw', () => {
  assert.deepEqual(scan({ 'pages/a.css': '.a { gap: var(--gap-md); display: grid; }' }).values.raw, []);
});

test('an inline style and a Tailwind arbitrary value in a template are raw', () => {
  const { values } = scan({ 'pages/a.html': '<div>\n<div style="margin: 13px" class="gap-[7px] flex bg-white">x</div></div>' });
  assert.deepEqual(values.raw.map((r) => [r.prop, r.value, r.line, r.why]), [['margin', '13px', 2, 'literal'], ['class', 'gap-[7px]', 2, 'literal']]);
});

test('in a Tailwind project a look class in a page is raw, and in base it is not', () => {
  const { values } = scan({ 'tailwind.config.js': '', 'pages/a.tsx': 'export const A = () => <div className="bg-white flex gap-4" />;', 'base/b.tsx': 'export const B = () => <div className="bg-white" />;' });
  assert.deepEqual(values.raw.map((r) => [r.file, r.value, r.why]), [['pages/a.tsx', 'bg-white', 'look']]);
  assert.equal(values.tailwind, true);
});

test('uses of a variable are counted over all files', () => {
  const { values } = scan({ 'tokens/t.scss': ':root { --gap-md: 8px; }\n$blue: #00f;', 'base/a.css': '.a { gap: var(--gap-md); }', 'base/b.scss': '.b { margin: var( --gap-md ); color: $blue; }' });
  assert.deepEqual(values.variables.map((v) => [v.name, v.uses]), [['--gap-md', 2], ['$blue', 1]]);
});

test('an alias takes the family of the variable it names', () => {
  const { values } = scan({ 'tokens/t.css': ':root { --gray-900: #111; --text: var(--gray-900); }' });
  assert.deepEqual(values.variables.map((v) => v.family), ['colour', 'colour']);
});

test('the VALUES line counts distinct values and tokens of a family', () => {
  const { out } = scan({ 'tokens/t.css': ':root { --blue: #00f; }', 'pages/a.css': '.a { color: #00F; background: #111; }\n@media (min-width: 600px) { .a { margin: 4px 4px; } }' });
  assert.match(out, /^VALUES: colour 2 values, 1 tokens; spacing 1 values, 0 tokens; breakpoint 1 values, 0 tokens$/m);
  assert.match(out, /^RAW: 4 in 1 files$/m);
});

test('node_modules, dist and a minified one-line file of 300 kB are not read, in under 5 s', () => {
  const started = Date.now();
  const { values, out } = scan({ 'node_modules/x/x.css': '.x { color: #123; }', 'dist/y.css': '.y { color: #456; }', 'base/vendor.css': '.a{color:#789}'.repeat(22000) });
  assert.ok(Date.now() - started < 5000);
  assert.deepEqual(values.notRead, ['base/vendor.css']);
  assert.match(out, /^NOT READ: base\/vendor\.css$/m);
  assert.match(out, /^RAW: 0 in 0 files$/m);
});

test('SCSS that is not plain CSS: no value from a comment, and a broken file is NOT READ', () => {
  const { values, out } = scan({ 'pages/a.scss': '.a {\n  // color: #111;\n  width: #{$w}px;\n  @include box(4px, #fff);\n  padding: 4px;\n}', 'pages/b.scss': '.b { color: #222;' });
  assert.deepEqual(values.raw.filter((r) => r.file === 'pages/a.scss').map((r) => r.value), ['4px']);
  assert.match(out, /^NOT READ: pages\/b\.scss$/m);
  assert.deepEqual(values.raw.filter((r) => r.file === 'pages/b.scss'), []);
  assert.equal(values.families.colour.some((c) => c.value === '#222222'), false);
});

test('a JSX style object is read', () => {
  const { values } = scan({ 'pages/a.tsx': "export const A = () => <div style={{ padding: 13, color: '#333333' }}><button onClick={() => { go(); }}>x</button></div>;" });
  assert.deepEqual(values.raw.map((r) => [r.prop, r.value, r.family]), [['padding', '13px', 'spacing'], ['color', '#333333', 'colour']]);
});

test('a token is a name: a theme that sets it again is not a second token; a variable outside the token files is not a token', () => {
  const { out, values } = scan({ 'tokens/t.css': ':root{--bg:#fff;--fg:#111}\n.dark{--bg:#000;--fg:#eee}', 'pages/a.scss': '$local: #123;\n.a { gap: 1px; }' });
  assert.match(out, /^VALUES: colour 5 values, 2 tokens; /m);
  assert.deepEqual(values.variables.map((v) => [v.name, v.token]), [['$local', false], ['--bg', true], ['--fg', true], ['--bg', true], ['--fg', true]]);
});

test('the definition of $space-10 is not a use of $space-1', () => {
  const { values } = scan({ 'tokens/t.scss': '$space-1: 4px;\n$space-10: 40px;' });
  assert.deepEqual(values.variables.map((v) => [v.name, v.uses]), [['$space-1', 0], ['$space-10', 0]]);
});

test('what .gitignore names is not read', () => {
  const { values } = scan({ '.gitignore': 'generated/\n', 'generated/a.css': '.a { color: #123; }', 'storybook-static/b.css': '.b { color: #456; }', 'pages/c.css': '.c { color: #789; }' });
  assert.deepEqual(values.raw.map((r) => r.file), ['pages/c.css']);
});

test('a token file that .gitignore names is read, because the layer names it', () => {
  const { values } = scan({ '.gitignore': 'tokens/generated.css\n', 'tokens/generated.css': ':root { --blue: #00f; }', 'pages/a.css': '.a { gap: var(--blue); }' });
  assert.deepEqual(values.variables.map((v) => [v.name, v.token, v.uses]), [['--blue', true, 1]]);
});

test('the theme of a Tailwind config holds tokens; a class is a use; an entry that names a variable is not a second token', () => {
  const { out, values } = scan({
    'tailwind.config.js': "module.exports = { theme: { extend: { colors: { 'text-primary': '#1E1E1E', ghost: '#eee', brand: 'var(--brand)' }, spacing: { s: '8px' } } } };",
    'tokens/t.css': ':root { --brand: #00f; }',
    'pages/a.html': '<p class="text-text-primary md:p-s" [ngClass]="{ \'bg-brand/50\': on }">x</p>',
    'pages/a.css': '.a { @apply p-s; }',
  });
  assert.deepEqual(values.variables.map((v) => [v.name, v.token, v.uses]), [
    ['colors.text-primary', true, 1], ['colors.ghost', true, 0], ['colors.brand', false, 1], ['spacing.s', true, 2], ['--brand', true, 2],
  ]);
  assert.match(out, /^VALUES: colour 3 values, 3 tokens; spacing 1 values, 1 tokens/m);
});

test('each value keeps the properties that hold it; a definition is not a property', () => {
  const { values } = scan({ 'tokens/t.css': ':root { --ink: #111; }', 'pages/a.css': '.a { color: #111; }\n.b { color: #111; background: #111; }', 'pages/a.html': '<p class="p-[13px]">x</p>' });
  const ink = values.families.colour.find((c) => c.value === '#111111');
  assert.deepEqual([ink.count, ink.defined, ink.props], [4, 1, { color: 2, background: 1 }]);
  assert.deepEqual(values.families.spacing.find((c) => c.value === '13px').props, { 'class:p': 1 });
  assert.equal(values.variables[0].literal, '#111111');
});

test('the value of an arbitrary class and the same literal in a style are one value', () => {
  const { values } = scan({ 'pages/a.html': '<p class="bg-[#FAFAFA] p-[13px]">x</p>', 'pages/a.css': '.a { color: #fafafa; }' });
  assert.deepEqual(values.families.colour.map((c) => [c.value, c.count]), [['#fafafa', 2]]);
});

test('a variable keeps the properties that use it; a theme token keeps its class prefixes', () => {
  const { values } = scan({
    'tailwind.config.js': "module.exports = { theme: { screens: { md: '768px' }, borderRadius: { DEFAULT: '4px' }, extend: { colors: { ink: '#111', base: '#eee', brand: 'var(--brand)' }, fontSize: { base: '16px' }, spacing: { sidebar: '240px' } } } };",
    'tokens/t.css': ':root { --ink: #111; --brand: #00f; }',
    'pages/a.css': '.a { color: var(--ink); }\n.b { color: var(--ink); border: 1px solid var(--ink); }',
    'pages/a.html': '<left-sidebar class="md:flex rounded text-base text-ink bg-brand"></left-sidebar>',
  });
  const by = Object.fromEntries(values.variables.map((v) => [v.name, [v.uses, v.props]]));
  assert.deepEqual(by['--ink'], [3, { color: 2, border: 1 }]);
  assert.deepEqual(by['colors.ink'], [1, { 'class:text': 1 }]);
  assert.deepEqual(by['--brand'], [2, { 'class:bg': 1 }]);
  assert.deepEqual(by['screens.md'], [1, { 'class:@media': 1 }]);
  assert.deepEqual(by['borderRadius.DEFAULT'], [1, { 'class:rounded': 1 }]);
  assert.deepEqual(by['fontSize.base'], [1, { 'class:text': 1 }]);
  assert.deepEqual(by['colors.base'], [0, {}]);
  assert.deepEqual(by['spacing.sidebar'], [0, {}]);
});

test('no layer file: the defaults apply and each file has layer null', () => {
  const { code, values, out } = scan({ 'src/a.css': '.a { color: #111; }' }, null);
  assert.equal(code, 0);
  assert.deepEqual(values.raw.map((r) => r.layer), [null]);
  assert.match(out, /^VALUES: colour 1 values, 0 tokens$/m);
});

test('a project with no style at all', () => {
  assert.match(scan({ 'README.md': 'x' }, null).out, /^VALUES: none\nRAW: 0 in 0 files\n$/);
});

test('a bad layer file stops with its reason, exit 2', () => {
  const done = scan({}, { layer: 1 });
  assert.equal(done.code, 2);
  assert.match(done.err, /unknown key "layer"/);
});

test('a text style is a font size that a rule, a mixin or a class list sets with a line height or a weight', () => {
  const { values } = scan({
    'src/type.scss': '@mixin heading-small { font-size: 24px; line-height: 32px; font-weight: 600; }\n.a { @include heading-small; }\n.b { @include heading-small; }\n.c { font-size: 14px; line-height: 20px; }\n.d { font-size: 14px; line-height: 20px; .in { font-size: 12px; } }\n.e { font-size: 13px; }',
    'src/Page.tsx': 'export function Page() { return <p className="text-sm leading-5 font-medium">x</p>; }',
    'tailwind.config.js': 'module.exports = { theme: {} };',
  }, null);
  const styles = values.textStyles.map((s) => [s.size, s.lineHeight, s.weight, s.count, s.names]);
  assert.deepEqual(styles, [['14px', '20px', null, 2, []], ['24px', '32px', '600', 2, ['heading-small']], ['sm', '5', 'medium', 1, []]]);
});

test('a font file is not a use of the font; a hairline border is counted and is not raw', () => {
  const { values } = scan({ 'base/fonts.scss': "@font-face { font-family: 'Inter'; font-weight: 400; src: url(a.woff2); }\n.a { font-family: 'Inter', sans-serif; border: 1px solid var(--line); }\n.b { border: 3px solid var(--line); }" });
  assert.deepEqual(values.families['font-family'].map((entry) => [entry.value, entry.count]), [['inter, sans-serif', 1]]);
  assert.deepEqual(values.families['border-width'].map((entry) => entry.value).sort(), ['1px', '3px']);
  assert.deepEqual(values.raw.map((row) => [row.family, row.value]), [['font-family', "'Inter', sans-serif"], ['border-width', '3px solid var(--line)']]);
});

test('an easing token and the curve it holds are one value; a mixin in two files is counted one time, with a module name too', () => {
  const { values } = scan({
    'tokens/t.css': ':root { --ease-out: cubic-bezier(0.4, 0, 0.2, 1); }',
    'pages/a.scss': "@mixin title { font-size: 24px; line-height: 32px; }\n.a { @include title; transition: all 0.2s cubic-bezier(0.4,0,0.2,1); }\n.b { @include type.title; }",
    'pages/b.scss': '@mixin title { font-size: 24px; line-height: 32px; }',
  });
  assert.equal(values.variables.find((variable) => variable.name === '--ease-out').literal, 'cubic-bezier(0.4,0,0.2,1)');
  assert.deepEqual(values.textStyles.map((style) => [style.names, style.count]), [[['title'], 2]]);
});

test('a root of the layer can be one file', () => {
  const dir = project({ 'theme.css': ':root { --ink: #111111; }', 'src/a.css': '.a { color: #222222; }', 'layer.json': { roots: ['src', 'theme.css'], layers: { tokens: ['^theme\\.css$'], pages: ['^src/'] } } });
  const out = run(dir, 'values.mjs', ['--out', 'out'], { DESIGN_SYSTEM_LAYER: join(dir, 'layer.json') });
  assert.equal(out.code, 0, out.err);
  assert.deepEqual(readJson(dir, 'out/values.json').variables.map((variable) => variable.name), ['--ink']);
});

test('a computed key of a Tailwind theme gives tokens; a config that does not load is a NOT READ line', () => {
  const page = { 'pages/a.tsx': 'export const A = () => <div className="bg-ink flex" />;' };
  const good = scan({ ...page, 'roles.js': "module.exports = () => ({ ink: '#111111', paper: 'var(--paper)' });", 'tailwind.config.js': "module.exports = { theme: { colors: require('./roles')() } };" });
  assert.deepEqual(good.values.variables.map((v) => [v.name, v.value, v.uses, v.line]), [['colors.ink', '#111111', 1, 1], ['colors.paper', 'var(--paper)', 0, 1]]);
  assert.deepEqual(good.values.notRead, []);
  const bad = scan({ ...page, 'tailwind.config.js': "module.exports = { theme: { spacing: { row: '44px' }, colors: require('./roles')() } };" });
  assert.deepEqual(bad.values.variables.map((v) => v.name), ['spacing.row']);
  assert.match(bad.out, /^NOT READ: tailwind\.config\.js: the theme key colors is computed and the config did not load: Cannot find module '\.\/roles'$/m);
});
