import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { readComponents, Unreadable } from '../scripts/lib/angular.mjs';
import { SKILL } from './helpers.mjs';

const root = join(SKILL, 'tests/fixtures/angular');
const read = (file) => readFileSync(join(root, file), 'utf8');
const one = (file) => readComponents(file, read(file), read)[0];
const inline = (members, template = '') => readComponents('a.component.ts', `@Component({ selector: 'x-a', template: \`${template}\` })\nexport class A {\n${members}\n}\n`)[0];

test('signal inputs and decorator inputs, with the values of a union', () => {
  const button = one('libs/ui/button/button.component.ts');
  assert.deepEqual([button.name, button.selector], ['ButtonComponent', 'ui-button']);
  assert.deepEqual(button.inputs, [
    { name: 'size', type: "'sm' | 'md'", values: ['sm', 'md'] },
    { name: 'variant', type: "'primary' | 'secondary'", values: ['primary', 'secondary'] },
    { name: 'disabled', type: 'boolean', values: null },
  ]);
  assert.deepEqual(button.files, ['libs/ui/button/button.component.ts', 'libs/ui/button/button.component.html', 'libs/ui/button/button.component.scss']);
});

test('an input with no type and no default has type null; a required signal input and a model are read', () => {
  const inputs = inline("@Input() a;\n  b = input.required<string>();\n  c = model<number>(0);\n  @Input({ required: true }) d!: Tone;\n  @Input() set e(value: string) {}").inputs;
  assert.deepEqual(inputs.map((i) => [i.name, i.type]), [['a', null], ['d', 'Tone'], ['e', 'string'], ['b', 'string'], ['c', 'number']]);
});

test('a type alias of the same file gives the values', () => {
  const [component] = readComponents('a.component.ts', "type Tone = 'info' | 'danger';\n@Component({ selector: 'x-a', template: `` })\nexport class A { tone = input<Tone>('info'); }");
  assert.deepEqual(component.inputs[0], { name: 'tone', type: 'Tone', values: ['info', 'danger'] });
});

test('an input that is bound to class on an inner element is a passthrough', () => {
  assert.deepEqual(one('libs/ui/badge/badge.component.ts').passthrough, ['class']);
  assert.deepEqual(one('libs/ui/button/button.component.ts').passthrough, []);
  assert.deepEqual(inline("@Input() color = '';", '<i [style.color]="color"></i>').passthrough, ['color']);
  assert.deepEqual(inline("@Input() color = '';", '<i [class]="\'tone-\' + color"></i>').passthrough, []);
  assert.deepEqual(inline("@Input() class = '';", '<i>x</i>').passthrough, []);
});

test('literal text of a template is counted; an interpolation is not', () => {
  assert.equal(inline('', '<span>Save</span>{{ label }}').literalText, 1);
  assert.equal(inline('', '@if (on) { <b>{{ a }}</b> } @else { <i>-</i> }').literalText, 0);
  assert.equal(one('libs/ui/table/table.component.ts').literalText, 1);
  assert.equal(one('apps/web/src/app/people/people.page.ts').literalText, 4);
});

test('an apostrophe in a comment and a regex with quotes do not hide the component', () => {
  assert.deepEqual(inline("// don't touch\n  size = input('sm');\n  re = /['\"]/;\n  /* it's fine */").inputs.map((i) => i.name), ['size']);
});

test('a comment between the decorator and the class', () => {
  const body = "@Component({ selector: 'x-a', template: `` })\n/* eslint-enable */\n// tslint:disable-next-line\nexport class A\n  implements OnInit\n{\n  @Input() a = 1;\n}";
  assert.deepEqual(readComponents('a.component.ts', body).map((c) => [c.name, c.inputs.length]), [['A', 1]]);
});

test('a decorator that the reader cannot follow is Unreadable', () => {
  assert.throws(() => readComponents('a.component.ts', '@Component({ selector: "x" '), Unreadable);
});

test('a file with no component', () => assert.deepEqual(readComponents('a.ts', 'export const a = 1;'), []));
