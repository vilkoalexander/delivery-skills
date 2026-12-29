#!/usr/bin/env node
// The project's UI audit layer, .delivery-skills/ui-audit.json: viewports, key patterns,
// instances, accounts and the sign-in flow. Everything project-specific comes from here.
// A layer from before keeps its settings in one json block of .delivery-skills/ui-audit.md.
//
//   node layer.mjs check [--env]   validate; silent when fine, exit 2 with one reason line per problem
//   node layer.mjs json            the layer with defaults applied, as JSON on stdout
//
//   --app <name>     the layer of another app of the project, .delivery-skills/ui-audit.<name>.json
//   UI_AUDIT_LAYER   path of the file (default: <git root>/.delivery-skills/ui-audit.json)
//
// Accounts name env vars for their credentials; the file never holds a value.
// --env also checks that every named env var is set.
// Exit 1 when .delivery-skills/verify.md is missing: the audit needs the verify recipe first.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitRoot } from '../../delivery-pipeline/scripts/lib/cli.mjs';
import { checkExceptions } from '../../delivery-pipeline/scripts/lib/ui/exceptions.mjs';
import { isObject, isText, isTextList, placeholders } from '../../delivery-pipeline/scripts/lib/ui/shape.mjs';
import { MATCHER } from '../../delivery-pipeline/scripts/lib/ui/templates.mjs';
import { appOf, filesOf } from './lib/app.mjs';

const KEYS = ['viewports', 'i18nKeyPatterns', 'instances', 'seed', 'accounts', 'signIn', 'exceptions', 'brand', 'ignoreHosts', 'palette', 'components', 'design'];
const FILL_VALUES = ['$USER', '$PASSWORD'];
const STEP_KINDS = ['wait', 'fill', 'click', 'press'];
const STEP_KEYS = [...STEP_KINDS, 'value', 'command', 'optional'];
export { MATCHER };

class Invalid extends Error {}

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

const isTextOrNull = value => value === null || isText(value);

// The reason why a value is not a command, or null. The password never goes on a command line.
function commandProblem(value) {
  if (!isTextList(value) || value.length === 0) return 'must be a command as a list of words, not one shell text';
  return value.some(word => word.includes('$PASSWORD')) ? 'must not hold $PASSWORD' : null;
}

function stepProblem(step) {
  if (!isObject(step)) return 'must be an object';
  const unknown = Object.keys(step).find(key => !STEP_KEYS.includes(key));
  if (unknown) return `unknown key "${unknown}" (known: ${STEP_KEYS.join(', ')})`;
  const kinds = STEP_KINDS.filter(key => key in step);
  if (kinds.length !== 1 || !isText(step[kinds[0]])) return `needs one of ${STEP_KINDS.join(', ')}, as text`;
  const [kind] = kinds;
  if (kind !== 'fill' && ('value' in step || 'command' in step)) return 'value and command go with fill only';
  if (kind === 'fill' && ('value' in step) === ('command' in step)) return 'fill needs value or command, not the two';
  if ('value' in step && typeof step.value !== 'string') return 'value must be text';
  if ('command' in step && commandProblem(step.command)) return `command ${commandProblem(step.command)}`;
  if ('optional' in step && (typeof step.optional !== 'boolean' || kind === 'press')) return 'optional must be true or false, on a step with a selector';
  return null;
}

function resolve(raw, verifyUrl, path) {
  const problems = [];
  const bad = reason => problems.push(`${path}: ${reason}`);

  for (const where of placeholders(raw, { skip: (key) => key === 'i18nKeyPatterns' })) bad(`${where}: placeholder not filled in`);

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
  const signIn = { url: null, fill: {}, submit: null, ready: null, before: null, steps: [], ...(isObject(givenSignIn) ? givenSignIn : {}) };
  signIn.fill ??= {};
  signIn.steps ??= [];
  if (signIn.before !== null && commandProblem(signIn.before)) bad(`signIn.before ${commandProblem(signIn.before)}`);
  if (!Array.isArray(signIn.steps)) bad('signIn.steps must be a list');
  else signIn.steps.forEach((step, i) => stepProblem(step) && bad(`signIn.steps[${i}]: ${stepProblem(step)}`));
  for (const key of ['url', 'submit', 'ready']) {
    if (!isTextOrNull(signIn[key])) bad(`signIn.${key} must be text or null`);
  }
  if (!isObject(signIn.fill)) bad('signIn.fill must be an object');
  else {
    for (const [selector, value] of Object.entries(signIn.fill)) {
      if (!FILL_VALUES.includes(value)) bad(`signIn.fill["${selector}"] must be $USER or $PASSWORD`);
    }
  }

  const waivers = checkExceptions(raw.exceptions ?? [], bad, { allowText: true });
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

function load(app) {
  const base = gitRoot();
  const verifyPath = join(base, '.delivery-skills/verify.md');
  if (!existsSync(verifyPath)) {
    console.error('UI AUDIT: no verify recipe — run verify-recipe first');
    process.exit(1);
  }
  const { layer: settings, prose } = filesOf(app, base);
  if (!process.env.UI_AUDIT_LAYER && app && !existsSync(settings)) throw new Invalid(`--app ${app}: no layer file at ${settings}`);
  if (!process.env.UI_AUDIT_LAYER && existsSync(settings) && jsonBlocks(prose).length) throw new Invalid(`${prose}: the settings are in ui-audit.json — remove the json block from this file`);
  const path = process.env.UI_AUDIT_LAYER || (existsSync(settings) || !existsSync(prose) ? settings : prose);
  if (process.env.UI_AUDIT_LAYER && !existsSync(path)) throw new Invalid(`UI_AUDIT_LAYER: no layer file at ${path}`);
  const verifyUrl = verifyInstanceUrl(readFileSync(verifyPath, 'utf8'));
  return { path, ...resolve(readLayer(path), verifyUrl, path) };
}

function main(words) {
  const { app, rest: [command, ...args] } = appOf(words);
  const flags = command === 'check' ? ['--env'] : [];
  if (!['check', 'json'].includes(command) || args.some(arg => !flags.includes(arg))) {
    console.error('usage: layer.mjs check [--env] | json   [--app <name>]');
    process.exit(2);
  }
  if (command === 'check') {
    const { path, problems, layer } = load(app);
    const all = problems.length ? problems : args.includes('--env') ? envProblems(layer, path) : [];
    if (all.length) {
      for (const problem of all) console.error(problem);
      process.exit(2);
    }
    return;
  }
  if (command === 'json') {
    const { problems, layer } = load(app);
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
