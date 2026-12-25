import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importsOf, namedImports, resolverFor } from '../scripts/lib/imports.mjs';
import { fixture, project } from './helpers.mjs';

test('a relative import, an alias of tsconfig.base.json, and a package', () => {
  const dir = fixture('angular', { 'libs/ui/icon/index.ts': 'export const a = 1;' });
  const body = "import { A } from '../button/button.component';\nimport { I } from '@ui/icon';\nimport { C } from '@angular/core';\n";
  assert.deepEqual(importsOf('libs/ui/table/table.component.ts', body, resolverFor(dir)), [
    { specifier: '../button/button.component', path: 'libs/ui/button/button.component.ts', line: 1 },
    { specifier: '@ui/icon', path: 'libs/ui/icon/index.ts', line: 2 },
    { specifier: '@angular/core', path: null, line: 3 },
  ]);
});

test('a tsconfig with comments is read; with none, an alias is a package', () => {
  assert.equal(resolverFor(fixture('angular'))('a.ts', '@ui/badge/badge.component'), 'libs/ui/badge/badge.component.ts');
  assert.equal(resolverFor(project({ 'libs/ui/a.ts': '' }))('a.ts', '@ui/a'), null);
});

test('a dynamic import, a require, a side-effect import and a re-export are imports', () => {
  const dir = project({ 'a.ts': '', 'b.tsx': '' });
  const found = importsOf('main.ts', "const a = () => import('./a');\nrequire('./b');\nimport './a';\nexport * from './b';\n", resolverFor(dir));
  assert.deepEqual(found.map((i) => i.path), ['a.ts', 'b.tsx', 'a.ts', 'b.tsx']);
});

const config = (options, more = {}) => JSON.stringify({ ...more, compilerOptions: options });

test('an alias of tsconfig.app.json is read when tsconfig.json has references only', () => {
  const dir = project({ 'tsconfig.json': '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }', 'tsconfig.app.json': config({ baseUrl: '.', paths: { '@/*': ['src/*'] } }), 'src/a/Card.tsx': '' });
  assert.equal(resolverFor(dir)('src/pages/P.tsx', '@/a/Card'), 'src/a/Card.tsx');
});

test('extends gives the paths and the baseUrl of the parent, each from the directory of its file', () => {
  const dir = project({
    'config/tsconfig.paths.json': config({ baseUrl: '..', paths: { '@lib/*': ['libs/*'] } }),
    'tsconfig.spec.json': config({}, { extends: ['./config/tsconfig.paths'] }),
    'tsconfig.lib.json': config({ paths: { '~/*': ['./src/*'] } }),
    'libs/a.ts': '', 'src/b.ts': '',
  });
  const resolver = resolverFor(dir);
  assert.deepEqual([resolver('x.ts', '@lib/a'), resolver('x.ts', '~/b'), resolver('x.ts', 'libs/a')], ['libs/a.ts', 'src/b.ts', 'libs/a.ts']);
});

test('an import that starts at baseUrl is a file; a package stays a package', () => {
  const dir = project({ 'tsconfig.json': config({ baseUrl: 'src' }), 'src/features/Card.tsx': '' });
  assert.deepEqual([resolverFor(dir)('src/pages/P.tsx', 'features/Card'), resolverFor(dir)('src/pages/P.tsx', 'react')], ['src/features/Card.tsx', null]);
});

test('an alias of a tsconfig below the root is read for the files below that directory; the nearest tsconfig wins', () => {
  const dir = project({
    'front/tsconfig.base.json': config({ baseUrl: '.', paths: { '@kit/*': ['libs/kit/src/*'], '@shop/*': ['apps/shop/src/*'] } }),
    'front/apps/desk/tsconfig.json': config({ paths: { '@kit/*': ['apps/desk/src/kit/*'] } }, { extends: '../../tsconfig.base.json' }),
    'front/libs/kit/src/card.ts': '', 'front/libs/kit/src/index.ts': '', 'front/apps/desk/src/kit/card.ts': '', 'front/apps/shop/src/cart.ts': '',
  });
  const resolver = resolverFor(dir);
  assert.deepEqual([
    resolver('front/apps/shop/src/pages/page.ts', '@kit/card'), resolver('front/apps/desk/src/page.ts', '@kit/card'),
    resolver('front/apps/desk/src/page.ts', '@shop/cart'), resolver('other/page.ts', '@kit/card'),
  ], ['front/libs/kit/src/card.ts', 'front/apps/desk/src/kit/card.ts', 'front/apps/shop/src/cart.ts', null]);
});

test('the names that a file imports, each with its file: a default, a list with a new name, a namespace, a type', () => {
  const dir = project({ 'a.ts': '', 'b.ts': '', 'c.ts': '' });
  const body = "import Main, { One, Two as Second } from './a';\nimport * as all from './b';\nimport type { Kind } from './c';\nimport { Core } from 'package';\nimport './a';\n";
  assert.deepEqual([...namedImports('main.ts', body, resolverFor(dir))], [['Main', 'a.ts'], ['One', 'a.ts'], ['Second', 'a.ts'], ['all', 'b.ts'], ['Kind', 'c.ts'], ['Core', null]]);
});
