// Reads the tokens of a Tailwind config as text: the keys of `theme` that hold a scale.
// A key whose value is a call, a spread or a require is computed: for it the config is loaded in a child process.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { closing } from './markup.mjs';

const KEYS = { colors: 'colour', spacing: 'spacing', fontSize: 'font-size', fontWeight: 'font-weight', lineHeight: 'line-height', borderRadius: 'radius', boxShadow: 'shadow', zIndex: 'z-index', screens: 'breakpoint', transitionDuration: 'duration', fontFamily: 'font-family', letterSpacing: 'letter-spacing', opacity: 'opacity', borderWidth: 'border-width', transitionTimingFunction: 'easing' };
export const CONFIG_FILE = /(^|\/)tailwind\.config\.(js|ts|mjs|cjs)$/;

const SPACING = /^-?(p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y|top|right|bottom|left|start|end|w|h|min-w|min-h|max-w|max-h|size)$/;
const COLOUR = /^(bg|text|border|border-[xytrblse]|ring|ring-offset|outline|decoration|fill|stroke|from|via|to|divide|shadow|accent|caret|placeholder)$/;

// miss(name, at): an entry that has no literal value. The name is null for a spread.
function entries(text, start, end, prefix, add, miss) {
  let i = start;
  while (i < end) {
    const rest = text.slice(i, end);
    const skip = rest.match(/^(?:\s+|,|\/\/[^\n]*|\/\*[\s\S]*?\*\/)+/);
    if (skip) { i += skip[0].length; continue; }
    const key = rest.match(/^(?:'([^']+)'|"([^"]+)"|([\w$.]+))\s*:\s*/);
    if (key) {
      const name = key[1] ?? key[2] ?? key[3];
      const full = name === 'DEFAULT' ? prefix : prefix ? `${prefix}-${name}` : name;
      const at = i + key[0].length;
      const first = text[at];
      if (first === '{') {
        const close = closing(text, at);
        if (close === -1) return;
        entries(text, at + 1, close, full, add, miss);
        i = close + 1;
        continue;
      }
      const value = text.slice(at, end).match(first === '[' ? /^\[\s*(?:'([^']*)'|"([^"]*)"|(-?[\d.]+))/ : /^(?:'([^']*)'|"([^"]*)"|`([^`$]*)`|(-?[\d.]+)(?=\s*(?:[,}\n]|$)))/);
      if (value) add(full, value[1] ?? value[2] ?? value[3] ?? value[4], i);
      else miss?.(full, i);
      if (first === '[' || first === '(') {
        const close = closing(text, at);
        if (close !== -1) i = close + 1;
      }
    } else miss?.(null, i);
    // To the next entry: a comma at this depth.
    for (; i < end && text[i] !== ','; i++) {
      if ('{(['.includes(text[i])) { const close = closing(text, i); if (close === -1) return; i = close; }
      else if (text[i] === "'" || text[i] === '"' || text[i] === '`') { const stop = text.indexOf(text[i], i + 1); if (stop === -1) return; i = stop; }
    }
  }
}

// The text with each comment made blank, so a key in a comment is not a token and each line keeps its number.
const withoutComments = (body) => body.replace(/('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (all, text) => text ?? all.replace(/[^\n]/g, ' '));

// The tokens of one config: { name: "colors.text-primary", kind: "tailwind", value, family, key: "colour|text-primary", line }.
// Only below `theme`: a `colors` key in a plugin is not a token.
export function themeTokens(file, raw) {
  if (!CONFIG_FILE.test(file)) return [];
  const body = withoutComments(raw);
  const found = [];
  for (const theme of body.matchAll(/\btheme\s*:\s*\{/g)) {
    const start = theme.index + theme[0].length - 1;
    const end = closing(body, start);
    if (end === -1) continue;
    let done = 0;
    const pattern = new RegExp(`\\b(${Object.keys(KEYS).join('|')})\\s*:\\s*\\{`, 'g');
    pattern.lastIndex = start;
    for (let m = pattern.exec(body); m && m.index < end; m = pattern.exec(body)) {
      const open = m.index + m[0].length - 1;
      const close = closing(body, open);
      if (m.index < done || close === -1) continue;
      done = close;
      const family = KEYS[m[1]];
      entries(body, open + 1, close, '', (name, value, at) => found.push({ name: `${m[1]}.${name || 'DEFAULT'}`, kind: 'tailwind', value, family, key: `${family}|${name}`, line: body.slice(0, at).split('\n').length }));
    }
  }
  return found;
}

const lineAt = (text, at) => text.slice(0, at).split('\n').length;

// The entries of one object, not of the objects in it. A key with no value (`{ colors }`) has the value -1.
function members(text, start, end) {
  const found = [];
  for (let i = start; i < end; i++) {
    const rest = text.slice(i, end);
    const skip = rest.match(/^[\s,]+/);
    if (skip) { i += skip[0].length - 1; continue; }
    const key = rest.match(/^(?:'([^']+)'|"([^"]+)"|([\w$]+))\s*:\s*/);
    const short = !key && rest.match(/^([\w$]+)\s*(?:,|$)/);
    if (key) found.push({ name: key[1] ?? key[2] ?? key[3], at: i, value: i + key[0].length });
    else if (short) found.push({ name: short[1], at: i, value: -1 });
    for (; i < end && text[i] !== ','; i++) if ('{(['.includes(text[i]) || text[i] === "'" || text[i] === '"' || text[i] === '`') {
      const close = '{(['.includes(text[i]) ? closing(text, i) : text.indexOf(text[i], i + 1);
      if (close === -1) return found;
      i = close;
    }
  }
  return found;
}

// The scale keys of `theme` and of `theme.extend` that are not a plain literal object: { key, extend, line, lines }.
// lines: the line of each entry that the text reader cannot read.
function computedKeys(body) {
  const found = [];
  const scan = (open, extend) => {
    const close = closing(body, open);
    for (const member of close === -1 ? [] : members(body, open + 1, close)) {
      if (member.name === 'extend' && !extend && body[member.value] === '{') scan(member.value, true);
      if (!KEYS[member.name]) continue;
      const lines = new Map();
      const stop = body[member.value] === '{' ? closing(body, member.value) : -1;
      let plain = stop !== -1;
      if (plain) entries(body, member.value + 1, stop, '', () => {}, (name, at) => { plain = false; if (name !== null) lines.set(name, lineAt(body, at)); });
      if (!plain) found.push({ key: member.name, extend, line: lineAt(body, member.at), lines });
    }
  };
  for (const theme of body.matchAll(/\btheme\s*:\s*\{/g)) scan(theme.index + theme[0].length - 1, false);
  return found;
}

const MARK = '<<design-system-theme>>';
const TYPE_FLAGS = ['--experimental-strip-types', '--experimental-transform-types', '--experimental-require-module'];
const CHILD = `
const [file, mark, keys] = process.argv.slice(1);
const ENDINGS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '/index.ts', '/index.js'];
require('node:module').registerHooks?.({ resolve(specifier, context, next) {
  try { return next(specifier, context); } catch (error) {
    if (!/^\\.{0,2}\\//.test(specifier)) throw error;
    for (const ending of ENDINGS) try { return next(specifier + ending, context); } catch {}
    throw error;
  }
} });
(async () => {
  let config;
  if (/\\.c?js$/.test(file)) try { config = require(file); } catch (error) { if (!['ERR_REQUIRE_ESM', 'ERR_REQUIRE_ASYNC_MODULE'].includes(error?.code)) throw error; }
  config ??= await import(require('node:url').pathToFileURL(file).href);
  for (let i = 0; i < 2 && config && !config.theme && config.default; i++) config = config.default;
  const pick = (theme) => Object.fromEntries(JSON.parse(keys).filter((key) => theme?.[key] !== undefined).map((key) => [key, theme[key]]));
  process.stdout.write(mark + JSON.stringify({ ...pick(config?.theme), extend: pick(config?.theme?.extend) }), () => process.exit(0));
})().catch((error) => process.stderr.write(String(error?.message ?? error).split('\\nRequire stack:')[0] + '\\n', () => process.exit(1)));
`;

const loaded = new Map();

// The evaluated scale keys of one config: { theme } or { error }. First a plain run, then with the type flags that this Node accepts.
function load(path) {
  const timeout = Number(process.env.DESIGN_SYSTEM_CONFIG_TIMEOUT_MS) || 10_000;
  const flags = TYPE_FLAGS.filter((flag) => process.allowedNodeEnvironmentFlags.has(flag));
  let error = '';
  for (const extra of flags.length ? [[], flags] : [[]]) {
    // Loading the config runs the project's own code, as its build does.
    const done = spawnSync(process.execPath, [...extra, '-e', CHILD, path, MARK, JSON.stringify(Object.keys(KEYS))], { cwd: dirname(path), encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    const at = done.stdout?.lastIndexOf(MARK) ?? -1;
    if (done.status === 0 && at !== -1) return { theme: JSON.parse(done.stdout.slice(at + MARK.length)) };
    if (done.error?.code === 'ETIMEDOUT') return { error: `no answer in ${timeout / 1000} s` };
    error = (done.stderr ?? '').trim().split('\n').pop().trim() || done.error?.message || `exit code ${done.status}`;
  }
  return { error };
}

function flat(value, prefix, add) {
  const one = Array.isArray(value) ? value[0] : value;
  if (typeof one === 'string' || typeof one === 'number') add(prefix, String(one));
  else if (one && !Array.isArray(value) && typeof one === 'object') for (const [name, inner] of Object.entries(one)) flat(inner, name === 'DEFAULT' ? prefix : prefix ? `${prefix}-${name}` : name, add);
}

// The tokens of one config, with those of each computed key: { tokens, notRead }.
// notRead: null, or the line that says why the computed keys were not read. The tokens of the text stay.
export function readTheme(root, file, raw) {
  const tokens = themeTokens(file, raw);
  const computed = CONFIG_FILE.test(file) ? computedKeys(withoutComments(raw)) : [];
  if (!computed.length) return { tokens, notRead: null };
  const path = join(root, file);
  if (!loaded.has(path)) loaded.set(path, load(path));
  const { theme, error } = loaded.get(path);
  const keys = [...new Set(computed.map((one) => one.key))];
  if (error) return { tokens, notRead: `${file}: the theme ${keys.length > 1 ? 'keys' : 'key'} ${keys.join(', ')} ${keys.length > 1 ? 'are' : 'is'} computed and the config did not load: ${error}` };
  const names = new Set(tokens.map((token) => token.name));
  for (const one of computed) {
    const family = KEYS[one.key];
    flat((one.extend ? theme.extend : theme)?.[one.key], '', (name, value) => {
      const full = `${one.key}.${name || 'DEFAULT'}`;
      if (names.has(full)) return;
      names.add(full);
      tokens.push({ name: full, kind: 'tailwind', value, family, key: `${family}|${name}`, line: one.lines.get(name) ?? one.line });
    });
  }
  return { tokens, notRead: null };
}

// What of the theme one class can use: "text-primary" is a colour or a font size named "primary".
// Each part is { key, prefix }: the key of the theme token and the class prefix that used it.
export function classParts(className) {
  const variants = className.split(':');
  const name = variants.pop().replace(/^!/, '').replace(/\/[\w.[\]%]+$/, '');
  const parts = variants.filter((part) => /^[\w-]+$/.test(part)).map((part) => ({ key: `breakpoint|${part.replace(/^(max|min)-/, '')}`, prefix: '@media' }));
  for (let cut = name.indexOf('-', 1); cut !== -1; cut = name.indexOf('-', cut + 1)) {
    const prefix = name.slice(0, cut);
    const value = name.slice(cut + 1);
    if (!value || value.startsWith('[')) break;
    const families = [];
    if (SPACING.test(prefix)) families.push('spacing');
    if (COLOUR.test(prefix)) families.push('colour');
    if (prefix === 'text') families.push('font-size');
    if (prefix === 'font') families.push('font-weight', 'font-family');
    if (prefix === 'tracking') families.push('letter-spacing');
    if (prefix === 'opacity') families.push('opacity');
    if (prefix === 'ease') families.push('easing');
    if (/^border(-[xytrblse])?$/.test(prefix) && !/^[xytrblse]-/.test(value)) families.push('border-width');
    if (prefix === 'leading') families.push('line-height');
    if (/^rounded(-[trblse]{1,2})?$/.test(prefix)) families.push('radius');
    if (prefix === 'shadow') families.push('shadow');
    if (prefix === 'z') families.push('z-index');
    if (prefix === 'duration' || prefix === 'delay') families.push('duration');
    for (const family of families) parts.push({ key: `${family}|${value}`, prefix: prefix.replace(/^-/, '') });
  }
  // The class with no value uses the DEFAULT of its scale.
  if (name === 'rounded') parts.push({ key: 'radius|', prefix: 'rounded' });
  if (name === 'shadow') parts.push({ key: 'shadow|', prefix: 'shadow' });
  if (/^border(-[xytrblse])?$/.test(name)) parts.push({ key: 'border-width|', prefix: name });
  return parts;
}

export const classKeys = (className) => classParts(className).map((part) => part.key);
