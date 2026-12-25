import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project, run } from './helpers.mjs';

const pkg = (dependencies, more = {}) => ({ 'package.json': { dependencies, ...more } });
const line = (files) => run(project(files), 'detect.mjs').out.trim();
const stack = (files) => JSON.parse(run(project(files), 'detect.mjs', ['--json']).out);

test('an Angular workspace with SCSS, Material and Storybook 10', () => {
  assert.equal(line({
    'package.json': { dependencies: { '@angular/core': '^20.0.0', '@angular/material': '^20.0.0' }, devDependencies: { storybook: '^10.1.0', eslint: '^9.0.0', sass: '^1.0.0' }, scripts: { 'build-storybook': 'storybook build' } },
    'src/a.component.scss': '',
  }), 'STACK: angular · scss · library material · workshop storybook 10 · lint eslint');
});

test('no package.json: unknown, exit 0', () => {
  const done = run(project({ 'a.css': '' }), 'detect.mjs');
  assert.equal(done.code, 0);
  assert.equal(done.out.trim(), 'STACK: unknown · css · library none · workshop none · lint none stack: unknown');
});

test('not a git repository: the current directory is the root', () => {
  assert.match(run(project(pkg({ vue: '3' }), { repo: false }), 'detect.mjs').out, /^STACK: vue /);
  assert.match(run(project(pkg({ react: '19', 'react-native': '0.81' }), { repo: false }), 'detect.mjs').out, /^STACK: react native · /);
});

test('each framework from its dependency', () => {
  for (const [dep, name] of [['@angular/core', 'angular'], ['react', 'react'], ['vue', 'vue'], ['svelte', 'svelte']]) assert.equal(stack(pkg({ [dep]: '1' })).framework, name);
});

test('two frameworks: the one with more source files, and the other in the line', () => {
  const files = { ...pkg({ react: '19', '@angular/core': '20' }), 'src/a.tsx': '', 'src/b.tsx': '', 'src/c.component.ts': '' };
  assert.equal(stack(files).framework, 'react');
  assert.match(line(files), /lint none \(also angular\)$/);
});

test('styling: tailwind, css-in-js, less and files', () => {
  assert.deepEqual(stack({ ...pkg({ tailwindcss: '4', '@emotion/react': '11' }), 'a.css': '', 'b.less': '' }).styling, ['css', 'less', 'tailwind', 'css-in-js']);
  assert.deepEqual(stack(pkg({ 'styled-components': '6' })).styling, ['css-in-js']);
});

test('library: by dependency, and shadcn by components.json', () => {
  for (const [dep, name] of [['primeng', 'primeng'], ['@mui/material', 'mui'], ['antd', 'antd'], ['@chakra-ui/react', 'chakra'], ['@radix-ui/react-dialog', 'radix']]) assert.equal(stack(pkg({ [dep]: '1' })).library, name);
  assert.equal(stack({ ...pkg({ react: '19' }), 'components.json': { tailwind: { css: 'a.css' } } }).library, 'shadcn');
});

test('workshop: the major and the build script; none without storybook', () => {
  assert.deepEqual(stack(pkg({ storybook: '~9.2.1' }, { scripts: { sb: 'storybook build -o out', start: 'vite' } })).workshop, { tool: 'storybook', major: 9, build: 'npm run sb' });
  assert.deepEqual(stack(pkg({ '@storybook/angular': '8.6.0' })).workshop, { tool: 'storybook', major: 8, build: null });
  assert.equal(stack(pkg({ react: '19' })).workshop, null);
});

test('a package.json in a workspace is read, one in node_modules or too deep is not', () => {
  const found = stack({ 'package.json': {}, 'apps/web/package.json': { dependencies: { react: '19' }, devDependencies: { stylelint: '16' } }, 'node_modules/x/package.json': { dependencies: { vue: '3' } }, 'a/b/c/d/package.json': { dependencies: { svelte: '5' } } });
  assert.equal(found.framework, 'react');
  assert.deepEqual(found.lint, ['stylelint']);
  assert.deepEqual(found.workspaces, ['.', 'apps/web']);
});

test('a package.json that does not parse is passed over', () => {
  assert.equal(stack({ 'package.json': '{ nope', 'a.css': '' }).framework, 'unknown');
});

test('wrong usage', () => assert.equal(run(project(), 'detect.mjs', ['--nope']).code, 2));
