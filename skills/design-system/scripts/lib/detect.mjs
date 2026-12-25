import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { SKIP_DIR } from '../../../delivery-pipeline/scripts/lib/ui/templates.mjs';
import { jsonOrNull } from './io.mjs';

const FRAMEWORKS = [['@angular/core', 'angular', /\.component\.ts$/], ['react', 'react', /\.(tsx|jsx)$/], ['vue', 'vue', /\.vue$/], ['svelte', 'svelte', /\.svelte$/]];
const CSS_IN_JS = /^(styled-components$|@emotion\/|@stitches\/|@vanilla-extract\/|@mui\/system$)/;
const LIBRARIES = [[/^@angular\/material$/, 'material'], [/^primeng$/, 'primeng'], [/^@mui\/material$/, 'mui'], [/^antd$/, 'antd'], [/^@chakra-ui\/react$/, 'chakra'], [/^@radix-ui\//, 'radix']];
const PACKAGE_DEPTH = 3;

export function detect(root) {
  const packages = [];
  const endings = new Map();
  const walk = (dir, depth) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) { if (!SKIP_DIR.has(entry.name)) walk(join(dir, entry.name), depth + 1); continue; }
      if (entry.name === 'package.json' && depth <= PACKAGE_DEPTH) packages.push(join(dir, entry.name));
      for (const [, , pattern] of FRAMEWORKS) if (pattern.test(entry.name)) endings.set(pattern, (endings.get(pattern) ?? 0) + 1);
      const style = entry.name.match(/\.(css|scss|less)$/);
      if (style) endings.set(style[1], (endings.get(style[1]) ?? 0) + 1);
    }
  };
  walk(root, 0);

  const deps = new Map();
  const scripts = [];
  for (const file of packages) {
    const body = jsonOrNull(file) ?? {};
    for (const key of ['dependencies', 'devDependencies', 'peerDependencies']) for (const [name, version] of Object.entries(body[key] ?? {})) if (!deps.has(name)) deps.set(name, String(version));
    scripts.push(...Object.entries(body.scripts ?? {}));
  }
  const names = [...deps.keys()];

  const present = FRAMEWORKS.filter(([dep]) => deps.has(dep)).sort((a, b) => (endings.get(b[2]) ?? 0) - (endings.get(a[2]) ?? 0)).map(([, name]) => name);
  const styling = [];
  if (endings.has('css')) styling.push('css');
  if (endings.has('scss') || deps.has('sass')) styling.push('scss');
  if (endings.has('less') || deps.has('less')) styling.push('less');
  if (deps.has('tailwindcss')) styling.push('tailwind');
  if (names.some((name) => CSS_IN_JS.test(name))) styling.push('css-in-js');

  let library = LIBRARIES.find(([pattern]) => names.some((name) => pattern.test(name)))?.[1] ?? null;
  if (!library && jsonOrNull(join(root, 'components.json'))?.tailwind) library = 'shadcn';

  const storybook = deps.get('storybook') ?? names.filter((name) => name.startsWith('@storybook/')).map((name) => deps.get(name))[0];
  const build = scripts.find(([, command]) => /storybook build|build-storybook/.test(command));
  const workshop = storybook === undefined ? null : { tool: 'storybook', major: Number(storybook.match(/\d+/)?.[0] ?? 0), build: build ? `npm run ${build[0]}` : null };

  return {
    framework: present[0] ?? 'unknown',
    native: deps.has('react-native'),
    also: present.slice(1),
    styling,
    library,
    workshop,
    lint: ['eslint', 'stylelint'].filter((name) => deps.has(name)),
    workspaces: packages.map((file) => relative(root, join(file, '..')) || '.').sort(),
  };
}

export function stackLine(stack) {
  return `STACK: ${stack.framework}${stack.native ? ' native' : ''} · ${stack.styling.join(', ') || 'none'} · library ${stack.library ?? 'none'} · workshop ${stack.workshop ? `storybook ${stack.workshop.major}` : 'none'} · lint ${stack.lint.join(', ') || 'none'}`
    + `${stack.also.length ? ` (also ${stack.also.join(', ')})` : ''}${stack.framework === 'unknown' ? ' stack: unknown' : ''}`;
}
