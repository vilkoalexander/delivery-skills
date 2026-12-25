import assert from 'node:assert/strict';
import { test } from 'node:test';
import { breakpoints, declarations, objectDeclarations, familyOfVariable, inlineDeclarations, literals, tailwind, variables } from '../scripts/lib/styles.mjs';

test('colours are one form', () => {
  assert.deepEqual(literals('color', '#ABC'), [{ family: 'colour', value: '#aabbcc' }]);
  assert.deepEqual(literals('background', 'rgb(51, 51, 51)'), [{ family: 'colour', value: '#333333' }]);
  assert.deepEqual(literals('border', '1px solid rgba(0,0,0,.5)'), [{ family: 'colour', value: '#00000080' }, { family: 'border-width', value: '1px' }]);
  assert.deepEqual(literals('color', 'rgb(0 0 0 / 50%)'), [{ family: 'colour', value: '#00000080' }]);
  assert.deepEqual(literals('color', 'hsl(0, 100%, 50%)'), [{ family: 'colour', value: '#ff0000' }]);
  assert.deepEqual(literals('color', 'white'), [{ family: 'colour', value: '#ffffff' }]);
  assert.deepEqual(literals('white-space', 'nowrap'), []);
  assert.deepEqual(literals('font-family', 'Arial Black, sans-serif'), [{ family: 'font-family', value: 'arial black, sans-serif' }]);
  assert.equal(familyOfVariable('$font', 'Arial Black, sans-serif'), null);
  assert.equal(familyOfVariable('--on-primary', 'white'), 'colour');
});
test('a token is not a literal', () => {
  for (const v of ['var(--gap-md)', '$gap-md', 'theme(spacing.4)', '0', 'auto', '100%', 'inherit', 'var(--gap, 8px)', '0px']) assert.deepEqual(literals('padding', v), [], v);
  assert.deepEqual(literals('color', 'rgba(var(--rgb), .5)'), []);
  assert.deepEqual(literals('box-shadow', 'var(--shadow-md)'), []);
});
test('a shorthand gives each length', () => assert.deepEqual(literals('margin', '8px 13px').map((l) => l.value), ['8px', '13px']));
test('a length inside calc and a negative length', () => {
  assert.deepEqual(literals('margin', 'calc(100% - 16px)').map((l) => l.value), ['16px']);
  assert.deepEqual(literals('margin-left', '-8px').map((l) => l.value), ['-8px']);
});
test('duration and z-index', () => {
  assert.deepEqual(literals('transition', 'opacity 150ms ease'), [{ family: 'duration', value: '150ms' }]);
  assert.deepEqual(literals('z-index', '1000'), [{ family: 'z-index', value: '1000' }]);
});
test('radius, weight, line height and shadow', () => {
  assert.deepEqual(literals('border-radius', '4px'), [{ family: 'radius', value: '4px' }]);
  assert.deepEqual(literals('border-radius', '50%'), []);
  assert.deepEqual(literals('font-weight', '600'), [{ family: 'font-weight', value: '600' }]);
  assert.deepEqual(literals('font-weight', 'bold'), []);
  assert.deepEqual(literals('line-height', '1.5'), [{ family: 'line-height', value: '1.5' }]);
  assert.deepEqual(literals('box-shadow', '0 1px 2px #000'), [{ family: 'colour', value: '#000000' }, { family: 'shadow', value: '0 1px 2px #000' }]);
  assert.deepEqual(literals('width', '120px'), []);
});
test('declarations: nested SCSS, and nothing from a comment', () => {
  const { rows } = declarations('a.scss', '.a {\n  // color: #111;\n  /* color: #222; */\n  .b { color: #333; }\n}\n');
  assert.deepEqual(rows, [{ prop: 'color', value: '#333', line: 4, block: '0:2', head: '.b' }]);
});
test('declarations: an interpolation and an include with arguments are not values', () => {
  const { rows } = declarations('a.scss', '.a { width: #{$w}px; @include box(4px, #fff); padding: 4px; }');
  assert.deepEqual(rows.map((r) => r.prop), ['width', 'padding']);
  assert.deepEqual(literals('width', '#{$w}px'), []);
});
test('declarations: a map, a variable and a selector with a pseudo class are not rows', () => {
  const { rows, notRead } = declarations('a.scss', '$m: (a: 1px, b: #fff);\n$x: 4px;\na:hover { color: red }\n@media (min-width: 600px) { .b { gap: 4px; } }\n');
  assert.deepEqual(rows.map((r) => [r.prop, r.value, r.line]), [['color', 'red', 3], ['gap', '4px', 4]]);
  assert.equal(notRead, false);
});
test('declarations: a data url with a semicolon stays one value', () => {
  assert.deepEqual(declarations('a.css', '.a { background: url(data:image/png;base64,AA==); color: red; }').rows.map((r) => r.prop), ['background', 'color']);
});
test('declarations: // in plain CSS is not a comment', () => {
  assert.deepEqual(declarations('a.css', '.a { background: url(http://x/y.png); color: red; }').rows.length, 2);
});
test('declarations: a stylesheet with no closing brace is notRead', () => assert.equal(declarations('a.css', '.a { color: red;').notRead, true));
test('declarations: a style block and Angular inline styles, with the line in the file', () => {
  assert.deepEqual(declarations('a.vue', '<template></template>\n<style scoped>\n.a { color: #111; }\n</style>\n').rows.map(({ prop, value, line }) => ({ prop, value, line })), [{ prop: 'color', value: '#111', line: 3 }]);
  assert.deepEqual(declarations('a.component.ts', '@Component({\n  styles: [`\n    :host { gap: 4px; }\n  `],\n})\n').rows.map(({ prop, value, line }) => ({ prop, value, line })), [{ prop: 'gap', value: '4px', line: 3 }]);
  assert.deepEqual(declarations('a.ts', 'const a = { b: 1 };').rows, []);
});
test('inline declarations of a style attribute', () => {
  assert.deepEqual(inlineDeclarations('margin: 13px; color: red'), [{ prop: 'margin', value: '13px' }, { prop: 'color', value: 'red' }]);
});
test('a JSX style object: camel case, a number is px, an expression is not read', () => {
  assert.deepEqual(objectDeclarations("{ padding: 13, color: '#333333', zIndex: 5, marginTop: gap, 'font-size': \"12px\", width: 0 }"), [
    { prop: 'padding', value: '13px' }, { prop: 'color', value: '#333333' }, { prop: 'z-index', value: '5' }, { prop: 'font-size', value: '12px' }, { prop: 'width', value: '0' },
  ]);
});

test('the line of a row in a large stylesheet, in under 2 s', () => {
  const body = '.a { color: #111; }\n'.repeat(60000);
  const started = Date.now();
  const { rows } = declarations('a.css', body);
  assert.deepEqual([rows.length, rows[59999].line], [60000, 60000]);
  assert.ok(Date.now() - started < 2000);
});

test('breakpoints are the lengths of a media query', () => {
  assert.deepEqual(breakpoints('a.css', '.a{}\n@media (min-width: 600px) and (max-width: 900px) { .a { gap: 1px } }'), [{ value: '600px', line: 2 }, { value: '900px', line: 2 }]);
});
test('variables of CSS and SCSS', () => {
  assert.deepEqual(variables('t.scss', ':root { --gap-md: 8px; }\n$blue: #00f;\n').map((v) => [v.name, v.kind, v.value]), [['--gap-md', 'css', '8px'], ['$blue', 'scss', '#00f']]);
  assert.deepEqual(variables('t.css', ':root {\n  --a: 1px;\n  --b: var(--a)\n}').map((v) => [v.name, v.line]), [['--a', 2], ['--b', 3]]);
  assert.deepEqual(variables('t.scss', '.a { @include x($pad: 4px); color: var(--a); }'), []);
  assert.deepEqual(variables('t.less', '@blue: #00f;\n@media (x) {}\n').map((v) => [v.name, v.kind]), [['@blue', 'less']]);
});
test('the family of a variable, from the value and then the name', () => {
  assert.equal(familyOfVariable('--blue', '#00f'), 'colour');
  assert.equal(familyOfVariable('--radius-md', '4px'), 'radius');
  assert.equal(familyOfVariable('--gap-md', '8px'), 'spacing');
  assert.equal(familyOfVariable('--shadow-md', '0 1px 2px #000'), 'shadow');
  assert.equal(familyOfVariable('--fast', '150ms'), 'duration');
  assert.equal(familyOfVariable('--font-size-sm', '12px'), 'font-size');
  assert.equal(familyOfVariable('--name', 'Inter'), null);
  // Asking for the family of one variable does not change what the next call reads.
  assert.deepEqual(literals('margin', '4px').map((l) => l.value), ['4px']);
});
test('typeface, letter spacing, border width, opacity and easing are families', () => {
  assert.deepEqual(literals('font-family', "'Inter', Arial ,sans-serif !important"), [{ family: 'font-family', value: 'inter, arial, sans-serif' }]);
  assert.deepEqual(literals('font-family', 'var(--font-body)'), []);
  assert.deepEqual(literals('font-family', 'inherit'), []);
  assert.deepEqual(literals('letter-spacing', '0.02em'), [{ family: 'letter-spacing', value: '0.02em' }]);
  assert.deepEqual(literals('border-bottom-width', '2px'), [{ family: 'border-width', value: '2px' }]);
  assert.deepEqual(literals('border-radius', '2px'), [{ family: 'radius', value: '2px' }]);
  assert.deepEqual(literals('opacity', '50%'), [{ family: 'opacity', value: '0.5' }]);
  assert.deepEqual([literals('opacity', '1'), literals('opacity', '0'), literals('opacity', '.5')], [[], [], [{ family: 'opacity', value: '0.5' }]]);
  assert.deepEqual(literals('transition', 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)'), [{ family: 'easing', value: 'cubic-bezier(0.4,0,0.2,1)' }, { family: 'duration', value: '0.2s' }]);
  assert.deepEqual(literals('transition-timing-function', 'ease-in-out'), []);
  assert.deepEqual([['--font-family-base', "'Inter', sans-serif"], ['$tracking-wide', '0.05em'], ['--border-width-1', '1px'], ['--opacity-disabled', '0.4'], ['--ease-out', 'cubic-bezier(0, 0, 0.2, 1)']].map(([n, v]) => familyOfVariable(n, v)), ['font-family', 'letter-spacing', 'border-width', 'opacity', 'easing']);
  assert.deepEqual(['font-sans', 'tracking-wide', 'opacity-50', 'border', 'border-2', 'border-x-[3px]', 'ease-out'].map((name) => tailwind(name)[0]?.family), ['font-family', 'letter-spacing', 'opacity', 'border-width', 'border-width', 'border-width', 'easing']);
});

test('tailwind: the theme scale is a token, an arbitrary value is raw', () => {
  assert.equal(tailwind('gap-4')[0].raw, false);
  assert.deepEqual(tailwind('gap-[13px]')[0], { family: 'spacing', value: '13px', look: false, raw: true });
  assert.equal(tailwind('bg-blue-600')[0].look, true);
  assert.deepEqual(tailwind('flex'), []);
  assert.deepEqual(tailwind('md:hover:text-[#333]')[0], { family: 'colour', value: '#333', look: true, raw: true });
  assert.equal(tailwind('text-sm')[0].family, 'font-size');
  assert.equal(tailwind('text-red-500')[0].family, 'colour');
  assert.equal(tailwind('rounded-md')[0].family, 'radius');
  for (const none of ['text-center', 'bg-cover', 'w-[13px]', 'items-center', 'border-dashed']) assert.deepEqual(tailwind(none), [], none);
});

test('a variable with a length is not a font family, whatever its name', () => {
  assert.deepEqual([['--font-base', '16px'], ['$font-heading', '2rem'], ['--font-base', "'Inter', sans-serif"]].map(([n, v]) => familyOfVariable(n, v)), ['spacing', 'spacing', 'font-family']);
});
