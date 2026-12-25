import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { classKeys, classParts, readTheme, themeTokens } from '../scripts/lib/tailwind-theme.mjs';
import { project } from './helpers.mjs';

const CONFIG = `module.exports = {
  content: [],
  theme: {
    screens: { md: '768px' },
    extend: {
      colors: {
        white: '#FFFFFF', // a comment, with a comma
        'text-primary': "#1E1E1E",
        cell: { bg: '#DDFDCB', DEFAULT: '#000' },
        brand: 'var(--brand)',
      },
      width: ({ theme }) => ({ ...theme('spacing'), modal: '392px' }),
      lineHeight: { xs: '12px', tight: 1.2 },
      fontSize: {
        'heading-small': ['24px', { lineHeight: '32px', fontWeight: 400 }],
        'heading-large': [
          '48px',
          { lineHeight: '56px' },
        ],
      },
      spacing: { ...defaults, s: '8px' },
    },
  },
};`;

test('the scales of a theme are tokens; a function and a spread are not read', () => {
  assert.deepEqual(themeTokens('tailwind.config.js', CONFIG).map((t) => [t.name, t.value, t.family, t.line]), [
    ['screens.md', '768px', 'breakpoint', 4],
    ['colors.white', '#FFFFFF', 'colour', 7],
    ['colors.text-primary', '#1E1E1E', 'colour', 8],
    ['colors.cell-bg', '#DDFDCB', 'colour', 9],
    ['colors.cell', '#000', 'colour', 9],
    ['colors.brand', 'var(--brand)', 'colour', 10],
    ['lineHeight.xs', '12px', 'line-height', 13],
    ['lineHeight.tight', '1.2', 'line-height', 13],
    ['fontSize.heading-small', '24px', 'font-size', 15],
    ['fontSize.heading-large', '48px', 'font-size', 16],
    ['spacing.s', '8px', 'spacing', 21],
  ]);
});

test('a key in a comment or in a plugin is not a token; a number is a key; DEFAULT has a name', () => {
  const config = `export default {
  // theme: { colors: { legacy: '#ff00ff' } },
  theme: {
    /* spacing: { old: '99px' } */
    spacing: { 0: '0px', 0.5: '0.125rem', 1.5: '0.375rem' },
    borderRadius: { DEFAULT: '4px', lg: '8px' },
    extend: { colors: { link: 'http://x' } },
  },
  plugins: [plugin(({ addComponents }) => addComponents({ '.btn': { colors: { inPlugin: '#abcabc' } } }))],
} satisfies Config;`;
  assert.deepEqual(themeTokens('tailwind.config.ts', config).map((t) => [t.name, t.value, t.key, t.line]), [
    ['spacing.0', '0px', 'spacing|0', 5], ['spacing.0.5', '0.125rem', 'spacing|0.5', 5], ['spacing.1.5', '0.375rem', 'spacing|1.5', 5],
    ['borderRadius.DEFAULT', '4px', 'radius|', 6], ['borderRadius.lg', '8px', 'radius|lg', 6],
    ['colors.link', 'http://x', 'colour|link', 7],
  ]);
});

test('a file that is not a Tailwind config has no theme tokens', () => {
  assert.deepEqual(themeTokens('src/colors.js', CONFIG), []);
});

test('the token keys of a class', () => {
  assert.deepEqual(classKeys('md:hover:bg-text-primary/50'), ['breakpoint|md', 'breakpoint|hover', 'colour|text-primary']);
  assert.deepEqual(classKeys('text-heading-small'), ['colour|heading-small', 'font-size|heading-small']);
  assert.deepEqual(classKeys('border-t-cell-bg'), ['colour|t-cell-bg', 'colour|cell-bg', 'border-width|cell-bg']);
  assert.deepEqual(classKeys('-mt-s'), ['spacing|s']);
  assert.deepEqual(['font-heading', 'tracking-wide', 'opacity-50', 'border-2', 'border', 'ease-out'].map((name) => classKeys(name)), [['font-weight|heading', 'font-family|heading'], ['letter-spacing|wide'], ['opacity|50'], ['colour|2', 'border-width|2'], ['border-width|'], ['easing|out']]);
  assert.deepEqual(classKeys('p-[13px]'), []);
  assert.deepEqual(classKeys('flex'), []);
  assert.deepEqual(classKeys('md:flex'), ['breakpoint|md']);
  assert.deepEqual(classKeys('rounded'), ['radius|']);
  assert.deepEqual(classParts('hover:bg-brand'), [{ key: 'breakpoint|hover', prefix: '@media' }, { key: 'colour|brand', prefix: 'bg' }]);
});

const read = (files, file = 'tailwind.config.js') => {
  const dir = project(files, { repo: false });
  return { dir, ...readTheme(dir, file, files[file]) };
};
const rows = (tokens) => tokens.map((t) => [t.name, t.value, t.key, t.line]);

test('a key with a call is computed: its tokens come from the loaded config, with the line of the key', () => {
  const { tokens, notRead } = read({
    'tokens/roles.js': "module.exports = { roles: (mode) => ({ ink: { DEFAULT: `hsl(var(--ink-${mode}))`, soft: 'rgb(var(--ink-soft) / <alpha-value>)' }, paper: 'var(--paper)', lime: '#aabb00' }) };",
    'tailwind.config.js': `const { roles } = require('./tokens/roles');
module.exports = {
  theme: {
    colors: { white: '#FFFFFF' },
    extend: {
      spacing: { row: '44px' },
      colors: roles('day'),
    },
  },
};`,
  });
  assert.equal(notRead, null);
  assert.deepEqual(rows(tokens), [
    ['colors.white', '#FFFFFF', 'colour|white', 4],
    ['spacing.row', '44px', 'spacing|row', 6],
    ['colors.ink', 'hsl(var(--ink-day))', 'colour|ink', 7],
    ['colors.ink-soft', 'rgb(var(--ink-soft) / <alpha-value>)', 'colour|ink-soft', 7],
    ['colors.paper', 'var(--paper)', 'colour|paper', 7],
    ['colors.lime', '#aabb00', 'colour|lime', 7],
  ]);
});

test('an entry that is an identifier or a spread has the line of its key when the text has the key', () => {
  const { tokens } = read({
    'tailwind.config.js': `const base = { gap: '8px' };
const wide = '32px';
module.exports = {
  theme: {
    spacing: {
      ...base,
      row: '44px',
      wide,
      tall: wide,
    },
  },
};`,
  });
  assert.deepEqual(rows(tokens), [['spacing.row', '44px', 'spacing|row', 7], ['spacing.gap', '8px', 'spacing|gap', 5], ['spacing.wide', '32px', 'spacing|wide', 5], ['spacing.tall', '32px', 'spacing|tall', 9]]);
});

test('a config that requires a TypeScript file is loaded', (t) => {
  if (!process.features.typescript && !process.allowedNodeEnvironmentFlags.has('--experimental-strip-types')) return t.skip('this Node cannot load a TypeScript file');
  const { tokens, notRead } = read({
    'tokens/sizes.ts': "export const sizes: Record<string, string> = { card: '12px' };",
    'tailwind.config.js': "const { sizes } = require('./tokens/sizes');\nmodule.exports = { theme: { extend: { borderRadius: sizes } } };",
  });
  assert.equal(notRead, null);
  assert.deepEqual(rows(tokens), [['borderRadius.card', '12px', 'radius|card', 2]]);
});

test('an ESM config in TypeScript is loaded with import', (t) => {
  if (!process.features.typescript && !process.allowedNodeEnvironmentFlags.has('--experimental-strip-types')) return t.skip('this Node cannot load a TypeScript file');
  const { tokens, notRead } = read({
    'layers.mjs': 'export const layers = { modal: 40 };',
    'tailwind.config.ts': "import { layers } from './layers.mjs';\nconst config: { theme: object } = { theme: { zIndex: layers } };\nexport default config;",
  }, 'tailwind.config.ts');
  assert.equal(notRead, null);
  assert.deepEqual(rows(tokens), [['zIndex.modal', '40', 'z-index|modal', 2]]);
});

test('a config that does not load is partly read: the keys of the text stay', () => {
  const { tokens, notRead } = read({
    'tailwind.config.js': "const { roles } = require('./not-there');\nmodule.exports = { theme: { spacing: { row: '44px' }, colors: roles() } };",
  });
  assert.deepEqual(rows(tokens), [['spacing.row', '44px', 'spacing|row', 2]]);
  assert.match(notRead, /^tailwind\.config\.js: the theme key colors is computed and the config did not load: Cannot find module '\.\/not-there'$/);
});

test('a config that never returns is stopped at the timeout', () => {
  process.env.DESIGN_SYSTEM_CONFIG_TIMEOUT_MS = '300';
  try {
    const { tokens, notRead } = read({ 'tailwind.config.js': "const roles = () => { for (;;); };\nmodule.exports = { theme: { spacing: { row: '44px' }, colors: roles() } };" });
    assert.deepEqual(rows(tokens), [['spacing.row', '44px', 'spacing|row', 2]]);
    assert.equal(notRead, 'tailwind.config.js: the theme key colors is computed and the config did not load: no answer in 0.3 s');
  } finally {
    delete process.env.DESIGN_SYSTEM_CONFIG_TIMEOUT_MS;
  }
});

test('a config with literal keys only is not loaded', () => {
  const { dir, tokens, notRead } = read({
    'tailwind.config.js': "require('node:fs').writeFileSync(__dirname + '/loaded', '');\nmodule.exports = { content: [call()], theme: { colors: { ink: '#111111' }, fontSize: { lead: ['20px', { lineHeight: '28px' }] }, extend: { width: ({ theme }) => theme('spacing') } }, plugins: [make()] };",
  });
  assert.equal(notRead, null);
  assert.deepEqual(rows(tokens), [['colors.ink', '#111111', 'colour|ink', 2], ['fontSize.lead', '20px', 'font-size|lead', 2]]);
  assert.equal(existsSync(join(dir, 'loaded')), false);
});
