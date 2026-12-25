import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadLayer } from '../scripts/lib/layer.mjs';
import { findWorkshops, onDeviceWorkshops, packageFileOf, sourceHash } from '../scripts/lib/workshop.mjs';
import { project, readJson, run, write } from './helpers.mjs';

const MAIN = "export default { stories: ['../src/**/*.stories.ts'], framework: { name: '@storybook/react-vite', options: {} } };\n";
const REACT = { 'package.json': { dependencies: { react: '19' }, devDependencies: { storybook: '^10.1.0' } } };
const FAKE = `import { mkdirSync, writeFileSync } from 'node:fs';
const dir = process.argv[process.argv.indexOf('--output-dir') + 1];
mkdirSync(dir, { recursive: true });
const story = (id) => [id, { id, type: 'story', title: 'Button', name: id, importPath: './src/Button.stories.tsx' }];
writeFileSync(dir + '/index.json', JSON.stringify({ v: 5, entries: Object.fromEntries([...['a', 'b', 'c'].map(story), ['d', { id: 'd', type: 'docs' }]]) }));
`;
const BROKEN = "console.log('building');\nconsole.error('Error: first');\nconsole.error('Module not found: ./nope');\nconsole.error('');\nprocess.exit(1);\n";
const shop = (dir, ...args) => run(dir, 'workshop.mjs', args);
const withBuild = (script, body) => {
  const dir = project({ ...REACT, '.storybook/main.ts': MAIN, 'tools/build.mjs': body, '.delivery-skills/design-system.json': { workshop: { build: `node tools/${script}` } }, 'out/proposal.json': '{}' });
  assert.equal(run(dir, 'state.mjs', ['approve', 'design', '--out', 'out']).code, 0);
  return dir;
};

test('no .storybook: none, with the framework of the stack', () => {
  assert.deepEqual([shop(project(REACT), 'status').out, shop(project(REACT), 'status').code], ['WORKSHOP: none — react is supported\n', 0]);
  assert.equal(shop(project({ 'package.json': { dependencies: { '@angular/core': '20' } } }), 'status').out, 'WORKSHOP: none — angular is supported\n');
  assert.equal(shop(project({ 'package.json': { dependencies: { react: '19', 'react-native': '0.81' } } }), 'status').out, 'WORKSHOP: none — the first chunk adds one\n');
  assert.equal(shop(project({ 'package.json': { dependencies: { vue: '3' } } }), 'status').out, 'WORKSHOP: none — vue is not supported\n');
  assert.equal(shop(project({ ...REACT, '.storybook/preview.ts': '' }), 'status').out, 'WORKSHOP: none — react is supported\n');
});

test('one workshop that is not built', () => {
  assert.equal(shop(project({ ...REACT, '.storybook/main.ts': MAIN }), 'status').out, 'WORKSHOP: . storybook 10.1.0 — not built\n');
});

test('two workshops: exit 2 with both names; --dir takes one; an unknown --dir is exit 2', () => {
  const dir = project({ 'apps/web/.storybook/main.ts': MAIN, 'apps/web/package.json': { devDependencies: { '@storybook/react-vite': '~9.0.2' } }, 'libs/ui/.storybook/main.js': MAIN, 'node_modules/x/.storybook/main.js': MAIN });
  for (const args of [['status'], ['build', '--out', 'out']]) {
    const done = shop(dir, ...args);
    assert.deepEqual([done.code, done.err], [2, 'WORKSHOP: 2 workshops, give --dir: apps/web, libs/ui\n']);
  }
  assert.equal(shop(dir, 'status', '--dir', 'apps/web/').out, 'WORKSHOP: apps/web storybook 9.0.2 — not built\n');
  assert.equal(shop(dir, 'status', '--dir', 'libs/ui').out, 'WORKSHOP: libs/ui storybook unknown — not built\n');
  assert.deepEqual([shop(dir, 'status', '--dir', 'libs').code, shop(dir, 'status', '--dir', 'libs').err], [2, 'WORKSHOP: no workshop in libs (found: apps/web, libs/ui)\n']);
});

test('findWorkshops: the framework of main, and the build command', () => {
  const dir = project({
    'package.json': { scripts: { docs: 'ng run web:build-storybook' }, devDependencies: { storybook: '10.0.0' } },
    'apps/web/.storybook/main.ts': "const config = { addons: ['@storybook/addon-a11y'], framework: '@storybook/angular' };\nexport default config;",
    'libs/ui/.storybook/main.ts': MAIN,
    'libs/ui/package.json': { scripts: { build: 'tsc', sb: 'storybook build -c .storybook' } },
    'libs/app/.storybook/main.js': "module.exports = { framework: getAbsolutePath('@storybook/react-native-web-vite') };",
    'libs/old/.storybook/main.js': 'module.exports = { stories: [] };',
  });
  const found = findWorkshops(dir, loadLayer(dir));
  assert.deepEqual(found.map((w) => [w.dir, w.config, w.framework, w.build, w.cwd]), [
    ['apps/web', 'apps/web/.storybook/main.ts', 'angular', 'npm run docs', '.'],
    ['libs/app', 'libs/app/.storybook/main.js', 'react-native-web', 'npm run docs', '.'],
    ['libs/old', 'libs/old/.storybook/main.js', null, 'npm run docs', '.'],
    ['libs/ui', 'libs/ui/.storybook/main.ts', 'react', 'npm run sb', 'libs/ui'],
  ]);
  assert.deepEqual(findWorkshops(project({ '.storybook/main.ts': MAIN }), loadLayer(dir)).map((w) => [w.build, w.cwd]), [['npx --no-install storybook build', '.']]);
  write(dir, { '.delivery-skills/design-system.json': { workshop: { build: 'make workshop' } } });
  assert.deepEqual(findWorkshops(dir, loadLayer(dir)).map((w) => [w.build, w.cwd]), Array(4).fill(['make workshop', '.']));
});

test('build: the stories of index.json, workshop.json and the artifact', () => {
  const dir = withBuild('build.mjs', FAKE);
  const done = shop(dir, 'build', '--out', 'out');
  assert.deepEqual([done.code, done.all], [0, 'WORKSHOP: built 3 stories in out/workshop\n']);
  assert.deepEqual(readJson(dir, 'out/workshop.json'), { dir: '.', version: '10.1.0', built: true, stories: 3, error: null, sources: sourceHash(dir, loadLayer(dir), join(dir, 'out')) });
  assert.equal(readJson(dir, '.delivery-skills/.artifacts.json')['ds-workshop'].path, 'out/workshop.json');
  assert.equal(shop(dir, 'status', '--out', 'out').out, 'WORKSHOP: built 3 stories in out/workshop\n');
  assert.equal(shop(dir, 'status').out, 'WORKSHOP: . storybook 10.1.0 — not built\n');
});

test('build: a command that exits 1 does not build, with the last line; the old build is gone', () => {
  const dir = withBuild('build.mjs', BROKEN);
  write(dir, { 'out/workshop/index.json': { v: 5, entries: {} } });
  const done = shop(dir, 'build', '--out', 'out');
  assert.deepEqual([done.code, done.all], [1, 'WORKSHOP: does not build — Module not found: ./nope\n']);
  assert.deepEqual(readJson(dir, 'out/workshop.json'), { dir: '.', version: '10.1.0', built: false, stories: null, error: 'Module not found: ./nope', sources: sourceHash(dir, loadLayer(dir), join(dir, 'out')) });
  assert.equal(existsSync(join(dir, 'out/workshop/index.json')), false);
  assert.deepEqual([shop(dir, 'status', '--out', 'out').code, shop(dir, 'status', '--out', 'out').all], [1, 'WORKSHOP: does not build — Module not found: ./nope\n']);
});

test('build: a command that exits 0 and writes no index.json does not build', () => {
  const dir = withBuild('build.mjs', '');
  assert.deepEqual([shop(dir, 'build', '--out', 'out').code, readJson(dir, 'out/workshop.json').error], [1, 'no index.json in out/workshop']);
});

test('build: a package script gets the output directory after --', () => {
  const dir = project({ 'package.json': { scripts: { 'build-storybook': 'node tools/build.mjs' }, devDependencies: { storybook: '10.1.0' } }, '.storybook/main.ts': MAIN, 'tools/build.mjs': FAKE, 'out/proposal.json': '{}' });
  run(dir, 'state.mjs', ['approve', 'design', '--out', 'out']);
  assert.equal(shop(dir, 'build', '--out', 'out').all, 'WORKSHOP: built 3 stories in out/workshop\n');
});

test('build: needs no approval, and git ignores what it makes; no workshop is exit 1', () => {
  const dir = project({ ...REACT, '.storybook/main.ts': MAIN, 'out/.gitignore': 'x\n' });
  shop(dir, 'build', '--out', 'out');
  shop(dir, 'build', '--out', 'out');
  assert.equal(existsSync(join(dir, 'out/workshop.json')), true);
  assert.equal(readFileSync(join(dir, 'out/.gitignore'), 'utf8'), 'x\nworkshop/\nshots/\n');
  const none = project(REACT);
  assert.deepEqual([shop(none, 'build', '--out', 'out').code, shop(none, 'build', '--out', 'out').out], [1, 'WORKSHOP: none — react is supported\n']);
});

test('wrong usage', () => {
  const dir = project(REACT);
  for (const args of [[], ['nope'], ['build'], ['build', '--out'], ['status', '--dir'], ['status', 'extra'], ['status', '--nope', 'x']]) assert.equal(shop(dir, ...args).code, 2, args.join(' '));
});

test('a workshop in a library of a monorepo takes the build script and the version of the workspace above it', () => {
  const dir = project({ 'package.json': {}, 'web/package.json': { scripts: { 'build-storybook': 'nx run host:build-storybook' }, devDependencies: { storybook: '^8.2.8', '@storybook/angular': '8.6.12' } }, 'web/libs/host/.storybook/main.js': "module.exports = { framework: { name: '@storybook/angular' } };" });
  assert.equal(shop(dir, 'status').out, 'WORKSHOP: web/libs/host storybook 8.2.8 — not built\n');
});

const buildWith = (scripts) => {
  const dir = project({ 'package.json': { scripts }, '.storybook/main.ts': MAIN });
  return findWorkshops(dir, loadLayer(dir))[0].build;
};
const DEFAULT = 'npx --no-install storybook build';

test('a script that only contains the words of a build is not the build script', () => {
  assert.equal(buildWith({ deploy: 'aws s3 sync . s3://site && echo storybook build done' }), DEFAULT);
  assert.equal(buildWith({ 'deploy-build-storybook': 'sh deploy.sh', release: 'npm run build-storybook && sh deploy.sh', clean: 'rm -rf x; storybook build' }), DEFAULT);
  assert.equal(buildWith({ release: 'storybook build && sh deploy.sh' }), DEFAULT);
  assert.equal(buildWith({ docs: 'storybook builder' }), DEFAULT);
});

test('the build script: one of four names, or a command that starts with a build', () => {
  for (const name of ['build-storybook', 'storybook:build', 'storybook-build', 'build:storybook']) assert.equal(buildWith({ deploy: 'storybook build', [name]: 'sh build.sh' }), `npm run ${name}`);
  for (const command of ['storybook build', 'npx storybook build -c .storybook', 'pnpm sb build', 'yarn storybook build', 'ng run web:build-storybook', 'nx run ui:build-storybook', 'nx ui:build-storybook --quiet', 'npx nx build-storybook ui']) assert.equal(buildWith({ a: 'echo storybook build', docs: command }), 'npm run docs', command);
});

test('a script name that the shell can read as a command is not run', () => {
  const dir = project({ ...REACT, '.storybook/main.ts': MAIN, 'tools/build.mjs': FAKE });
  write(dir, { 'package.json': { ...REACT['package.json'], scripts: { 'sb$(touch HACKED)': 'storybook build', 'a b': 'storybook build' } } });
  assert.equal(findWorkshops(dir, loadLayer(dir))[0].build, DEFAULT);
  shop(dir, 'build', '--out', 'out');
  assert.equal(existsSync(join(dir, 'HACKED')), false);
});

test('sourceHash changes with the content and the path of a project file, not with the output directory', () => {
  const dir = project({ ...REACT, 'src/a.css': '.a { color: red; }' });
  const hash = () => sourceHash(dir, loadLayer(dir), join(dir, 'out'));
  const first = hash();
  assert.match(first, /^[0-9a-f]{64}$/);
  write(dir, { 'out/workshop/main.css': '.x {}', 'README.md': 'x' });
  assert.equal(hash(), first);
  write(dir, { 'src/a.css': '.a { color: blue; }' });
  const second = hash();
  assert.notEqual(second, first);
  write(dir, { 'src/b.css': '' });
  assert.notEqual(hash(), second);
});

const NATIVE = { 'package.json': { dependencies: { react: '19', 'react-native': '0.81' }, devDependencies: { storybook: '^11.1.0' } } };
const ON_DEVICE = "export default { stories: ['../src/**/*.stories.tsx'], framework: '@storybook/react-native' };\n";
const ON_WEB = "export default { stories: ['../src/**/*.stories.tsx'], framework: '@storybook/react-native-web-vite' };\n";
const DEVICE_LINE = 'WORKSHOP: . is an on-device workshop — the checks need the web one beside it\n';

test('React Native: an on-device workshop is not the web one, and the web one beside it is the workshop', () => {
  const device = project({ ...NATIVE, '.rnstorybook/main.ts': ON_DEVICE });
  assert.deepEqual([shop(device, 'status').code, shop(device, 'status').out], [0, DEVICE_LINE]);
  assert.deepEqual([shop(device, 'build', '--out', 'out').code, shop(device, 'build', '--out', 'out').out], [1, DEVICE_LINE]);
  assert.deepEqual(onDeviceWorkshops(device), [{ dir: '.', config: '.rnstorybook' }]);
  const old = project({ ...NATIVE, '.storybook/main.ts': "export default { stories: [] };\n", '.storybook/storybook.requires.ts': '' });
  assert.equal(shop(old, 'status').out, DEVICE_LINE);
  assert.deepEqual(onDeviceWorkshops(old), [{ dir: '.', config: '.storybook' }]);
  assert.equal(shop(project({ ...NATIVE, 'app/.storybook/main.ts': ON_DEVICE }), 'status').out, DEVICE_LINE.replace('. is', 'app is'));
  write(device, { '.storybook/main.ts': ON_WEB });
  assert.equal(shop(device, 'status').out, 'WORKSHOP: . storybook 11.1.0 — not built\n');
  assert.deepEqual(findWorkshops(device, loadLayer(device)).map((w) => [w.dir, w.framework]), [['.', 'react-native-web']]);
});

test('packageFileOf: the package with the build script, then the nearest package, then the root', () => {
  const dir = project({ 'web/package.json': { scripts: { 'build-storybook': 'nx run host:build-storybook' } }, 'web/libs/host/package.json': {}, 'web/libs/host/.storybook/main.js': MAIN, 'apps/a/package.json': {} });
  assert.deepEqual(['web/libs/host', 'apps/a/src', 'tools'].map((at) => packageFileOf(dir, at)), ['web/package.json', 'apps/a/package.json', 'package.json']);
});

test('build: a file that the build makes is in the hash, so the scorecard does not call the workshop old', () => {
  const dir = withBuild('build.mjs', `${FAKE}writeFileSync('made.css', ':root { --a: 1px; }');\n`);
  shop(dir, 'build', '--out', 'out');
  assert.equal(existsSync(join(dir, 'made.css')), true);
  assert.equal(readJson(dir, 'out/workshop.json').sources, sourceHash(dir, loadLayer(dir), join(dir, 'out')));
});
