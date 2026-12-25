#!/usr/bin/env node
// The project's UI audit layer, .delivery-skills/ui-audit.json: viewports, key patterns,
// instances, accounts and the sign-in flow. Everything project-specific comes from here.
// A layer from before keeps its settings in one json block of .delivery-skills/ui-audit.md.
//
//   node layer.mjs check [--env]   validate; silent when fine, exit 2 with one reason line per problem
//   node layer.mjs json            the layer with defaults applied, as JSON on stdout
//
//   UI_AUDIT_LAYER   path of the file (default: <git root>/.delivery-skills/ui-audit.json)
//
// Accounts name env vars for their credentials; the file never holds a value.
// --env also checks that every named env var is set.
// Exit 1 when .delivery-skills/verify.md is missing: the audit needs the verify recipe first.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEYS = ['viewports', 'i18nKeyPatterns', 'instances', 'seed', 'accounts', 'signIn', 'exceptions', 'brand', 'ignoreHosts', 'palette', 'components', 'design'];
const FILL_VALUES = ['$USER', '$PASSWORD'];
const BOILERPLATE = /^\W*(this is |it is |it's )?(by design|intentional(ly)?|as designed|as intended|looks (better|good|fine)|not a (bug|finding|problem)|false positive|expected( behaviou?r)?|deliberate(ly)?)\W*$/i;
export const MATCHER = /^([A-Za-z][\w-]*)?(\[([\w.:-]+)(=([^\]]*))?\])?$/;

class Invalid extends Error {}

function root() {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return process.cwd();
  }
}

function verifyInstanceUrl(text) {
  for (const [candidate] of text.matchAll(/https?:\/\/[^\s`'")>\]]+/g)) {
    if (/[<>]/.test(candidate)) continue;
    try {
      return new URL(candidate).origin;
    } catch {
      continue;
    }
  }
  return null;
}

function placeholders(value, path, found = []) {
  const isPlaceholder = text => /<[^>]*>/.test(text);
  if (typeof value === 'string') {
    if (isPlaceholder(value)) found.push(path);
  } else if (Array.isArray(value)) {
    value.forEach((item, i) => placeholders(item, `${path}[${i}]`, found));
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      const child = path ? `${path}.${key}` : key;
      if (isPlaceholder(key)) found.push(child);
      if (child === 'i18nKeyPatterns') continue;
      placeholders(item, child, found);
    }
  }
  return found;
}

const jsonBlocks = (path) => (existsSync(path) ? [...readFileSync(path, 'utf8').matchAll(/^```json[ \t]*\n([\s\S]*?)^```[ \t]*$/gm)] : []);

function readLayer(path) {
  if (!existsSync(path)) return {};
  const whole = path.endsWith('.json');
  const blocks = whole ? [] : jsonBlocks(path);
  if (!whole && blocks.length !== 1) throw new Invalid(`${path}: needs one json block, found ${blocks.length}`);
  const what = whole ? 'file' : 'json block';
  let raw;
  try {
    raw = JSON.parse(whole ? readFileSync(path, 'utf8') : blocks[0][1]);
  } catch (error) {
    throw new Invalid(`${path}: ${what} does not parse: ${error.message}`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Invalid(`${path}: ${what} must be an object`);
  return raw;
}

const isText = value => typeof value === 'string' && value.trim() !== '';
const isTextOrNull = value => value === null || isText(value);
const isTextList = value => Array.isArray(value) && value.every(isText);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function resolve(raw, verifyUrl, path) {
  const problems = [];
  const bad = reason => problems.push(`${path}: ${reason}`);

  for (const where of placeholders(raw, '')) bad(`${where}: placeholder not filled in`);

  for (const key of Object.keys(raw)) {
    if (!KEYS.includes(key)) bad(`unknown key "${key}" (known: ${KEYS.join(', ')})`);
  }

  const viewports = raw.viewports ?? [1440, 1024, 390];
  if (!Array.isArray(viewports) || !viewports.every(n => Number.isInteger(n) && n > 0)) {
    bad('viewports must be a list of whole numbers above 0');
  }

  const i18nKeyPatterns = raw.i18nKeyPatterns ?? ['^[A-Z0-9_]+(\\.[A-Z0-9_]+)+$', '[a-z]+\\.[a-z]+\\.[a-z_.]+'];
  if (!isTextList(i18nKeyPatterns)) {
    bad('i18nKeyPatterns must be a list of patterns');
  } else {
    for (const pattern of i18nKeyPatterns) {
      try {
        new RegExp(pattern);
      } catch {
        bad(`i18nKeyPatterns: not a valid JavaScript pattern: ${pattern}`);
      }
    }
  }

  const instances = raw.instances ?? [{ name: 'verify', url: verifyUrl, shared: true }];
  const names = new Set();
  if (!Array.isArray(instances) || instances.length === 0) {
    bad('instances must name at least one instance');
  } else {
    instances.forEach((instance, i) => {
      if (!instance || !isText(instance.name)) return bad(`instances[${i}].name must be text`);
      if (names.has(instance.name)) bad(`duplicate instance name "${instance.name}"`);
      names.add(instance.name);
      if (!isTextOrNull(instance.url)) bad(`instance "${instance.name}": url must be text or null`);
      if (instance.url === null) bad(`instance "${instance.name}": no instance url`);
      if (typeof instance.shared !== 'boolean') bad(`instance "${instance.name}": shared must be true or false`);
    });
  }

  const accounts = raw.accounts ?? [];
  if (!Array.isArray(accounts)) {
    bad('accounts must be a list');
  } else {
    accounts.forEach((account, i) => {
      if (!account || typeof account !== 'object') return bad(`accounts[${i}] must be an object`);
      if ('password' in account) bad(`accounts[${i}]: credentials go in env vars — use passwordEnv, not password`);
      for (const key of ['role', 'instance', 'userEnv', 'passwordEnv']) {
        if (!isText(account[key])) bad(`accounts[${i}].${key} must be text`);
      }
      if (isText(account.role) && !/^[A-Za-z0-9_-]+$/.test(account.role)) bad(`accounts[${i}]: role "${account.role}" must match [A-Za-z0-9_-]+`);
      if (isText(account.instance) && !names.has(account.instance)) bad(`accounts[${i}]: unknown instance "${account.instance}"`);
    });
  }

  const givenSignIn = raw.signIn === undefined ? {} : raw.signIn;
  if (!isObject(givenSignIn)) bad('signIn must be an object');
  const signIn = isObject(givenSignIn) ? { url: null, fill: {}, submit: null, ready: null, ...givenSignIn } : { url: null, fill: {}, submit: null, ready: null };
  signIn.fill ??= {};
  for (const key of ['url', 'submit', 'ready']) {
    if (!isTextOrNull(signIn[key])) bad(`signIn.${key} must be text or null`);
  }
  if (!isObject(signIn.fill)) bad('signIn.fill must be an object');
  else {
    for (const [selector, value] of Object.entries(signIn.fill)) {
      if (!FILL_VALUES.includes(value)) bad(`signIn.fill["${selector}"] must be $USER or $PASSWORD`);
    }
  }

  const given = raw.exceptions ?? [];
  const waivers = [];
  if (!Array.isArray(given)) bad('exceptions must be a list');
  else {
    const reasons = new Set();
    given.forEach((entry, i) => {
      if (isText(entry)) return waivers.push({ match: entry, reason: null });
      if (!isObject(entry) || !isText(entry.match)) return bad(`exceptions[${i}] must be text or {"match", "reason"}`);
      const reason = isText(entry.reason) ? entry.reason.trim() : '';
      if (reason.length < 24) bad(`exceptions[${i}]: the reason must say why, in 24 characters or more`);
      else if (BOILERPLATE.test(reason)) bad(`exceptions[${i}]: "${reason}" is not a reason — say what is true of this element`);
      else if (reasons.has(reason.toLowerCase())) bad(`exceptions[${i}]: the reason repeats another exception`);
      reasons.add(reason.toLowerCase());
      waivers.push({ match: entry.match, reason });
    });
  }
  const exceptions = waivers.map((w) => w.match);

  const ignoreHosts = raw.ignoreHosts ?? [];
  if (!isTextList(ignoreHosts)) bad('ignoreHosts must be a list of text');

  const palette = raw.palette ?? [];
  if (!Array.isArray(palette)) bad('palette must be a list of #rrggbb colours');
  else palette.forEach((colour, i) => /^#[0-9a-fA-F]{6}$/.test(colour) || bad(`palette[${i}] must be #rrggbb`));

  const seed = raw.seed ?? null;
  if (!isTextOrNull(seed)) bad('seed must be text or null');

  const brand = raw.brand ?? null;
  if (!isTextOrNull(brand)) bad('brand must be text or null');

  const components = raw.components ?? [];
  if (!Array.isArray(components)) bad('components must be a list');
  else {
    components.forEach((entry, i) => {
      if (!isObject(entry) || !isText(entry.use)) return bad(`components[${i}].use must be text`);
      if (!isTextList(entry.replaces) || entry.replaces.length === 0) return bad(`components[${i}].replaces must be a list of tag, [attribute] or tag[attribute=value]`);
      for (const matcher of entry.replaces) {
        if (!MATCHER.test(matcher)) bad(`components[${i}].replaces: "${matcher}" is not tag, [attribute] or tag[attribute=value]`);
      }
    });
  }

  const givenDesign = raw.design ?? {};
  if (!isObject(givenDesign)) bad('design must be an object');
  const design = { users: null, references: [], principles: [], ...(isObject(givenDesign) ? givenDesign : {}) };
  for (const key of Object.keys(design)) {
    if (!['users', 'references', 'principles'].includes(key)) bad(`design: unknown key "${key}" (known: users, references, principles)`);
  }
  if (!isTextOrNull(design.users)) bad('design.users must be text or null');
  if (!isTextList(design.references)) bad('design.references must be a list of text');
  if (!isTextList(design.principles)) bad('design.principles must be a list of text');

  return {
    problems,
    layer: { viewports, i18nKeyPatterns, instances, seed, accounts, signIn, exceptions, waivers, brand, ignoreHosts, palette, components, design },
  };
}

function envProblems(layer, path) {
  const problems = [];
  if (!Array.isArray(layer.accounts)) return problems;
  layer.accounts.forEach((account, i) => {
    if (!account || typeof account !== 'object') return;
    for (const [key, name] of Object.entries(account)) {
      if (!key.endsWith('Env') || typeof name !== 'string') continue;
      if (!process.env[name]) problems.push(`${path}: accounts[${i}]: ${name} is not set`);
    }
  });
  return problems;
}

function load() {
  const base = root();
  const verifyPath = join(base, '.delivery-skills/verify.md');
  if (!existsSync(verifyPath)) {
    console.error('UI AUDIT: no verify recipe — run verify-recipe first');
    process.exit(1);
  }
  const settings = join(base, '.delivery-skills/ui-audit.json');
  const prose = join(base, '.delivery-skills/ui-audit.md');
  if (!process.env.UI_AUDIT_LAYER && existsSync(settings) && jsonBlocks(prose).length) throw new Invalid(`${prose}: the settings are in ui-audit.json — remove the json block from this file`);
  const path = process.env.UI_AUDIT_LAYER || (existsSync(settings) || !existsSync(prose) ? settings : prose);
  if (process.env.UI_AUDIT_LAYER && !existsSync(path)) throw new Invalid(`UI_AUDIT_LAYER: no layer file at ${path}`);
  const verifyUrl = verifyInstanceUrl(readFileSync(verifyPath, 'utf8'));
  return { path, ...resolve(readLayer(path), verifyUrl, path) };
}

function main([command, ...args]) {
  const flags = command === 'check' ? ['--env'] : [];
  if (!['check', 'json'].includes(command) || args.some(arg => !flags.includes(arg))) {
    console.error('usage: layer.mjs check [--env] | json');
    process.exit(2);
  }
  if (command === 'check') {
    const { path, problems, layer } = load();
    const all = problems.length ? problems : args.includes('--env') ? envProblems(layer, path) : [];
    if (all.length) {
      for (const problem of all) console.error(problem);
      process.exit(2);
    }
    return;
  }
  if (command === 'json') {
    const { problems, layer } = load();
    if (problems.length) {
      for (const problem of problems) console.error(problem);
      process.exit(2);
    }
    console.log(JSON.stringify(layer, null, 2));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof Invalid)) throw error;
    console.error(error.message);
    process.exit(2);
  }
}
