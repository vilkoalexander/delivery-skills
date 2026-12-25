import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { readComponents } from '../scripts/lib/react.mjs';
import { SKILL } from './helpers.mjs';

const one = (file) => readComponents(file, readFileSync(join(SKILL, 'tests/fixtures/react', file), 'utf8'))[0];

test('props of an interface, with the values of a union', () => {
  const button = one('src/ui/Button.tsx');
  assert.deepEqual([button.name, button.selector], ['Button', null]);
  assert.deepEqual(button.inputs.slice(0, 3), [
    { name: 'variant', type: "'primary' | 'secondary'", values: ['primary', 'secondary'] },
    { name: 'size', type: "'sm' | 'md'", values: ['sm', 'md'] },
    { name: 'disabled', type: 'boolean', values: null },
  ]);
  assert.deepEqual(button.files, ['src/ui/Button.tsx', 'src/ui/button.css']);
});

test('an arrow component with a type alias for its props', () => {
  assert.deepEqual(one('src/ui/Table.tsx').inputs.map((i) => i.name), ['filterLabel', 'children']);
});

test('props with no type have type null', () => {
  const [component] = readComponents('A.jsx', 'export function A({ a, b }) { return <i>{a}</i>; }');
  assert.deepEqual(component.inputs, [{ name: 'a', type: null, values: null }, { name: 'b', type: null, values: null }]);
});

test('className that goes to an element is a passthrough', () => {
  assert.deepEqual(one('src/ui/Badge.tsx').passthrough, ['className']);
  assert.deepEqual(one('src/ui/Button.tsx').passthrough, []);
});

test('literal text is counted; an expression is not', () => {
  const [component] = readComponents('A.tsx', 'export function A({ label }: { label: string }) { return <p><span>Save</span>{label}</p>; }');
  assert.equal(component.literalText, 1);
  assert.equal(one('src/ui/Button.tsx').literalText, 0);
  assert.equal(one('src/pages/People.tsx').literalText, 4);
});

test('each usual shape of a component is found', () => {
  const body = [
    "const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, ...props }, ref) => (<button ref={ref} className={cn('b', className)} {...props} />));",
    'function Card() { return <div />; }',
    'export const List = <T,>(props: ListProps<T>) => <ul />;',
    'export default async function Home() { return <main />; }',
    'const Hidden = () => <i />;',
    'export { Button };',
    'export default Card;',
  ].join('\n');
  assert.deepEqual(readComponents('a.tsx', body).map((c) => c.name), ['Button', 'Card', 'List', 'Home']);
});

test('a union over several lines keeps each member', () => {
  const [component] = readComponents('A.tsx', "interface P {\n  variant?:\n    | 'primary'\n    | 'secondary';\n  size: 'sm' | 'md';\n}\nexport function A({ variant }: P) { return <i />; }");
  assert.deepEqual(component.inputs.map((i) => [i.name, i.values]), [['variant', ['primary', 'secondary']], ['size', ['sm', 'md']]]);
});

test('an inline props type, an intersection, and a type from another file', () => {
  const inline = readComponents('A.tsx', "export const A = ({ label, tone }: { label: string; tone: 'a' | 'b' }) => <span>{label}</span>;")[0];
  assert.deepEqual(inline.inputs, [{ name: 'label', type: 'string', values: null }, { name: 'tone', type: "'a' | 'b'", values: ['a', 'b'] }]);
  const both = readComponents('A.tsx', "type P = React.HTMLAttributes<HTMLDivElement> & {\n  tone: 'a' | 'b';\n};\nexport function A({ tone }: P) { return <i />; }")[0];
  assert.deepEqual(both.inputs, [{ name: 'tone', type: "'a' | 'b'", values: ['a', 'b'] }]);
  const far = readComponents('A.tsx', "import type { P } from './p';\nexport function A({ variant }: P) { return <i />; }")[0];
  assert.deepEqual(far.inputs, [{ name: 'variant', type: 'P', values: null, unresolved: true }]);
});

test('a wrapped type and an intersection: the spelled members are read, the other names are typed elsewhere', () => {
  const [omit] = readComponents('A.tsx', "export function A({ className, ...props }: Omit<React.ComponentProps<typeof Root>, 'asChild'>) { return <i />; }");
  assert.deepEqual(omit.inputs, [{ name: 'className', type: "Omit<React.ComponentProps<typeof Root>, 'asChild'>", values: null, unresolved: true }]);
  const [both] = readComponents('A.tsx', "export function A({ tone, className }: React.ComponentProps<typeof Item> & {\n  tone?: 'a' | 'b';\n}) { return <i />; }");
  assert.deepEqual(both.inputs, [{ name: 'tone', type: "'a' | 'b'", values: ['a', 'b'] }, { name: 'className', type: 'React.ComponentProps<typeof Item>', values: null, unresolved: true }]);
});

test('a member whose type is a name from another file is typed elsewhere', () => {
  const [component] = readComponents('A.tsx', "import type { Tone } from './tone';\ntype P = { tone?: Tone; label: string };\nexport function A({ tone }: P) { return <i />; }");
  assert.deepEqual(component.inputs, [{ name: 'tone', type: 'Tone', values: null, unresolved: true }, { name: 'label', type: 'string', values: null }]);
});

test('keyof typeof a constant of the file gives its keys', () => {
  const [component] = readComponents('A.tsx', "const TONES = {\n  info: { bg: 'a', fg: 'b' },\n  'on-dark': { bg: 'c' },\n};\ntype Tone = keyof typeof TONES;\ntype P = { tone?: Tone };\nexport function A({ tone }: P) { return <i />; }");
  assert.deepEqual(component.inputs, [{ name: 'tone', type: 'Tone', values: ['info', 'on-dark'] }]);
});

test('code is not literal text: a list, a helper after the component, a second return', () => {
  const count = (body) => readComponents('A.tsx', body)[0].literalText;
  assert.equal(count('export function A({ items }: P) { return <ul>{items.map((i) => <li key={i}>{i}</li>)}</ul>; }'), 0);
  assert.equal(count("export function A() { return <p />; }\nfunction helper() { return 'some words here'; }\nconst other = 'more words';"), 0);
  assert.equal(count('export function A({ on }: P) {\n  if (on) return <b />;\n  const label = make();\n  return <i>Saved</i>;\n}'), 1);
});

test('an apostrophe in JSX text does not hide the component', () => {
  assert.equal(readComponents('A.tsx', "export function A() {\n  return <p>Don't stop</p>;\n}\nexport function B() { return <i />; }").length, 2);
});

test('a lower-case export, a function with no JSX and a .ts file are not components', () => {
  assert.deepEqual(readComponents('a.tsx', 'export const routes = [];\nexport function Make() { return 1; }'), []);
  assert.deepEqual(readComponents('a.ts', 'export function A() { return <i/>; }'), []);
});
