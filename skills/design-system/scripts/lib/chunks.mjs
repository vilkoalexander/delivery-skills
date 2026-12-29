import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { layerOrExit } from './layer.mjs';
import { keyOf, order } from './order.mjs';
import { check } from './proposal.mjs';
import { CONFIG_FILE } from './tailwind-theme.mjs';
import { projectFiles } from './values.mjs';
import { chooseWorkshop, DEVICE_DIR, findWorkshops, NATIVE_WEB, onDeviceWorkshops, packageFileOf } from './workshop.mjs';
import { parseJson } from '../../../delivery-pipeline/scripts/lib/cli.mjs';

const SCORED = ['base', 'patterns'];
export const SUPPORTED = ['angular', 'react'];
// Recipe B2 of reuse-guardrails is an ESLint rule on JS and TSX. A template of Angular has no such rule.
const LINT_BAN = { framework: 'react', linter: 'eslint' };
export const NEEDS = ['scorecard.json', 'inventory.json', 'values.json'];
const LAYER_FILE = '.delivery-skills/design-system.json';
// The section of a Tailwind theme that holds each family.
const THEME = { colour: 'colors', spacing: 'spacing', 'font-size': 'fontSize', 'font-weight': 'fontWeight', 'line-height': 'lineHeight', radius: 'borderRadius', shadow: 'boxShadow', 'z-index': 'zIndex', breakpoint: 'screens', duration: 'transitionDuration', easing: 'transitionTimingFunction', 'font-family': 'fontFamily', 'letter-spacing': 'letterSpacing', opacity: 'opacity', 'border-width': 'borderWidth' };
const NATIVE_PACKAGES = ['storybook', NATIVE_WEB, 'vite', 'react-native-web', 'react-dom'];
// A verifier and the static gate run a command in a shell that has no CLAUDE_PLUGIN_ROOT.
const SCRIPTS = join(import.meta.dirname, '..');
const METER = join(SCRIPTS, 'measure.mjs');
export const MACHINE = 'has the path of the plugin on this computer';
// A scorecard line that a sentence from the contract covers already.
const COVERED = { 'no-product': 'split', 'no-passthrough': 'drop', 'typed-inputs': 'untyped' };

export const code = (text) => `\`${text}\``;
export const shell = (text) => (/^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`);
const GATE_STEP = `node ${shell(METER)} check {files}`;
const isExisting = (name) => /^(--|[$@])|\./.test(name);
export const use = (name) => (name.startsWith('--') ? code(`var(${name})`) : /^[$@]/.test(name) ? code(name) : `the theme key ${code(name)}`);
const isTheme = (family, file) => CONFIG_FILE.test(file ?? '') && THEME[family] !== undefined;
// A new name in the form of the file that gets it: a theme key, a SCSS or Less variable, or a custom property.
const formed = (family, file) => (name) => (isTheme(family, file) ? `${THEME[family]}.${name}` : `${/\.s[ac]ss$/.test(file ?? '') ? '$' : /\.less$/.test(file ?? '') ? '@' : '--'}${name}`);
// The name of a token of one scale as the style code has it. file: the token file of the family; with none, a new token is a custom property.
export function writtenIn(scale, file) {
  const isNew = new Map(scale.tokens.map((token) => [token.name, token.source === 'new']));
  const form = formed(scale.family, file);
  return (name) => (isNew.get(name) ?? !isExisting(name) ? form(name) : name);
}
export const runner = (out, scripts = SCRIPTS) => (script, command = '', withOut = true) => `node ${shell(join(scripts, script))}${command ? ` ${command}` : ''}${withOut ? ` --out ${shell(out)}` : ''}`;
const fileOf = (place) => place.replace(/:\d+$/, '');
const unique = (list) => [...new Set(list)];
const within = (dir, file) => (dir === '.' ? file : join(dir, file));
const mostUsed = (list) => [...list.reduce((counts, item) => counts.set(item, (counts.get(item) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;

function nativeWorkshop({ packageFile, onDevice = [], verify }) {
  const base = dirname(packageFile);
  const config = within(base, '.storybook');
  const inPlace = onDevice.some((entry) => entry.config === config);
  const beside = onDevice.filter((entry) => entry.config !== config && entry.dir === base);
  return {
    id: 'workshop', kind: 'workshop', name: 'install', files: [`${config}/`, ...(inPlace ? [`${within(base, DEVICE_DIR)}/`] : []), packageFile], alone: true,
    does: [
      ...(inPlace ? [`Move the on-device workshop from ${config} to ${within(base, DEVICE_DIR)}. Correct each path to it in the Metro config and in the app.`] : []),
      `Add each of these packages that ${packageFile} does not have to its ${code('devDependencies')}: ${NATIVE_PACKAGES.map(code).join(', ')}.`,
      `Use versions that the peer dependencies of ${code(NATIVE_WEB)} permit.`,
      `Make ${config}/main.ts. It sets ${code('framework')} to ${code(NATIVE_WEB)} and ${code('stories')} to the pattern of the story files.`,
      `Make ${config}/preview.ts. Its default export has an empty ${code('parameters')} object.`,
      `Add the script ${code('build-storybook')} with the command ${code('storybook build')} to ${packageFile}.`,
      ...beside.map((entry) => `Do not change the on-device workshop in ${entry.config}.`),
      'Do not change a component or a page.',
    ],
    verify,
  };
}

// dir: the directory of the workshop of workshop.json or of the repository; with no workshop it is not given.
function workshopChunk({ proposal, stack, workshop, dir = workshop?.dir, packageFile = 'package.json', onDevice, run }) {
  if (workshop?.built === true) return null;
  const verify = [`${code(run('workshop.mjs', 'build'))} prints ${code('WORKSHOP: built')}.`];
  if (dir === undefined && stack.native) return nativeWorkshop({ packageFile, onDevice, verify });
  if (dir !== undefined || stack.workshop) {
    return {
      id: 'workshop', kind: 'workshop', name: 'repair', files: [`${within(dir ?? '.', '.storybook')}/`, packageFile], alone: true,
      does: ['Run the build of the workshop.', ...(workshop?.error ? [`Correct this error of the build: ${workshop.error}`] : []), 'Correct each error that the build shows.', 'Do not change a component or a page.'],
      verify,
    };
  }
  return {
    id: 'workshop', kind: 'workshop', name: 'install', files: ['.storybook/', 'package.json'], alone: true,
    does: [`Install Storybook for ${proposal.stack}.`, 'Add a script to package.json that builds the workshop.', 'Do not change a component or a page.'],
    verify,
  };
}

// The token file that holds the most tokens of the family; with none in the family, of all families; or null.
export function tokenFile(values, family) {
  const defined = values.variables.filter((variable) => variable.token && variable.file);
  return mostUsed(defined.filter((variable) => variable.family === family).map((variable) => variable.file)) ?? mostUsed(defined.map((variable) => variable.file));
}

function tokenChunks({ proposal, values, out, run, first }) {
  const known = new Set(values.variables.map((variable) => variable.name));
  return proposal.scales.flatMap((one) => {
    const file = tokenFile(values, one.family);
    const added = one.tokens.filter((token) => token.source === 'new');
    const written = writtenIn(one, file);
    const form = formed(one.family, file);
    const what = isTheme(one.family, file) ? 'theme key' : 'token';
    const meaning = one.meaning.filter((token) => !known.has(`--${token.name}`) && !known.has(form(token.name)));
    const merges = proposal.merges.filter((merge) => merge.family === one.family);
    if (!added.length && !meaning.length && !merges.length) return [];
    const to = file ?? 'the token file';
    const baseline = `If ${join(out, 'baseline/index.json')} exists, `;
    return [{
      id: `tokens:${one.family}`, kind: 'tokens', name: one.family,
      files: unique([file ?? LAYER_FILE, ...merges.flatMap((merge) => merge.values.flatMap((line) => line.from.map(fileOf)))]),
      ...(first.length ? { after: first } : {}),
      // Its comparison is of each story, and a merge changes files that the chunk does not name.
      alone: true,
      does: [
        ...(file ? [] : [`Make a token file. A pattern of ${code('tokens')} in ${LAYER_FILE} must match it.`]),
        ...added.map((token) => `Add the ${what} ${code(form(token.name))} with the value ${code(token.value)} to ${to}.`),
        ...meaning.map((token) => `Add the meaning ${what} ${code(form(token.name))} with the value ${use(written(token.token)).replace(/^the /, 'of the ')} to ${to}.`),
        ...merges.flatMap((merge) => merge.values.map((line) => `Replace each use of ${code(line.value)} with ${use(written(merge.intoName))}, which is ${code(merge.into)}. It has ${line.uses} uses. The first are: ${line.from.join(', ')}.`)),
        ...(merges.length ? ['A merge changes pixels. Change no other value.'] : []),
      ],
      verify: [
        `${code(run('measure.mjs', '', false))} prints a ${code('values')} number that is not higher than before the chunk.`,
        `${baseline}${code(run('workshop.mjs', 'build'))} prints ${code('WORKSHOP: built')}.`,
        merges.length
          ? `${baseline}${code(run('stories.mjs', 'shoot'))} and then ${code(`${run('stories.mjs', 'compare')} --only ''`)} print a ${code('CHANGED')} line only for a story that shows ${merges.flatMap((merge) => merge.values.map((line) => code(line.value))).join(' or ')}. Look at each one. Then ${code(`${run('stories.mjs', 'accept')} --only <the components of those stories>`)} exits 0.`
          : `${baseline}${code(run('stories.mjs', 'shoot'))} and then ${code(`${run('stories.mjs', 'compare')} --only ''`)} exit 0.`,
      ],
    }];
  });
}

function componentDoes(component, { proposal, scorecard, layer, stack, many }) {
  const same = (row, name = row.name) => row.file === component.file && name === component.name;
  const contract = proposal.contracts.find((row) => same(row, row.component));
  const split = proposal.split.find((row) => same(row, row.component));
  const merged = proposal.merged.filter((group) => same(group.keep));
  const scored = scorecard.components.find((row) => same(row));
  const covered = { split, drop: contract?.drop.length, untyped: contract?.untyped.length };
  const states = contract?.states ?? layer.states.components[component.name] ?? layer.states[component.layer] ?? [];
  const ban = stack.framework === LINT_BAN.framework && stack.lint.includes(LINT_BAN.linter) ? layer.components.filter((entry) => entry.use === component.name).flatMap((entry) => entry.replaces) : [];
  const lines = [
    ...merged.flatMap((group) => group.others.flatMap((other) => [
      `Replace each use of ${code(other.name)} (${other.file}) with ${code(component.name)}. Write a codemod for it and run it.`,
      `Delete ${code(other.name)} and its files.`,
    ])),
    ...(split ? [`Remove the product imports from ${component.file}: ${split.imports.map(code).join(', ')}.`, 'Move the code that needs them to a domain component.'] : []),
    ...Object.entries(contract?.variants ?? {}).map(([input, list]) => `Give the input ${code(input)} these values only: ${list.join(', ')}.`),
    ...Object.entries(contract?.renamed ?? {}).map(([input, names]) => `Rename the values of the input ${code(input)}: ${Object.entries(names).map(([old, now]) => `${old} to ${now}`).join(', ')}. Write a codemod for each use and run it.`),
    ...(contract?.drop ?? []).map((input) => `Remove the input ${code(input)}.`),
    ...(contract?.untyped ?? []).map((input) => `Give a type to the input ${code(input)}.`),
    ...(!scored && states.length ? [`Write a story for each state: ${states.join(', ')}.`] : []),
    ...(scored?.lines ?? []).filter((line) => line.status === 'fail' && !covered[COVERED[line.id]]).map((line) => `Correct the scorecard line ${code(line.id)}${line.detail ? `: ${line.detail}` : ''}.`),
    ...(ban.length ? [`Add the lint ban for ${ban.map(code).join(', ')} outside ${component.file}. Use recipe B2 of the skill reuse-guardrails.`] : []),
  ];
  return { lines: many ? lines.map((line) => `${component.name}: ${line}`) : lines, wide: merged.length > 0 || Object.keys(contract?.renamed ?? {}).length > 0 || ban.length > 0 };
}

// first: the ids of the workshop chunk and of the token chunks.
function componentChunks({ proposal, inventory, scorecard, layer, stack, run, first }) {
  const moved = new Map(proposal.merged.flatMap((group) => group.others.map((other) => [keyOf(other), keyOf(group.keep)])));
  const scored = proposal.components.filter((component) => SCORED.includes(component.layer) && !moved.has(keyOf(component)))
    .sort((a, b) => SCORED.indexOf(a.layer) - SCORED.indexOf(b.layer) || (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0));
  const known = new Map(inventory.components.map((component) => [keyOf(component), component]));
  const byName = new Map();
  for (const component of proposal.components.filter((row) => SCORED.includes(row.layer))) byName.set(component.name, [...(byName.get(component.name) ?? []), moved.get(keyOf(component)) ?? keyOf(component)]);
  const uses = new Map(scored.map((component) => [keyOf(component), (known.get(keyOf(component))?.imports.components ?? []).flatMap((name) => byName.get(name) ?? [])]));
  const layerOf = new Map(scored.map((component) => [keyOf(component), component.layer]));
  const others = (component) => proposal.merged.filter((group) => keyOf(group.keep) === keyOf(component)).flatMap((group) => group.others);

  const groups = order(scored, uses);
  const idOf = new Map(groups.flatMap((group) => group.map((member) => [keyOf(member), `component:${keyOf(group[0])}`])));
  return groups.map((group) => {
    const members = group.map((member) => ({ ...member, layer: layerOf.get(keyOf(member)) }));
    const names = members.map((member) => member.name);
    const only = `--only ${names.join(',')}`;
    const all = names.join(' and ');
    const tasks = members.map((member) => componentDoes(member, { proposal, scorecard, layer, stack, many: members.length > 1 }));
    // A codemod and a lint ban change files that the chunk does not name. With no inventory row, the components that it uses are not known.
    const alone = tasks.some((task) => task.wide) || members.some((member) => !known.has(keyOf(member)));
    const compare = `${run('stories.mjs', 'compare')} ${only}`;
    const after = unique([...first, ...group.flatMap((member) => member.after.map((key) => idOf.get(key)))]);
    return {
      id: `component:${keyOf(members[0])}`, kind: 'component', name: names.join(' + '),
      layer: SCORED[Math.max(...members.map((member) => SCORED.indexOf(member.layer)))],
      components: members.map(({ name, file }) => ({ name, file })),
      files: unique(members.flatMap((member) => [
        ...(known.get(keyOf(member))?.files ?? [member.file]),
        ...(known.get(keyOf(member))?.stories ? [known.get(keyOf(member)).stories.file] : []),
        ...others(member).flatMap((other) => known.get(keyOf(other))?.files ?? [other.file]),
      ])),
      ...(after.length ? { after } : {}),
      ...(alone ? { alone } : {}),
      does: [
        ...(members.length > 1 ? [`${names.join(', ')} use each other. Build them in this one chunk.`] : []),
        ...tasks.flatMap((task) => task.lines),
      ],
      verify: [
        `${code(run('workshop.mjs', 'build'))} prints ${code('WORKSHOP: built')}.`,
        `${code(run('stories.mjs', 'check'))} exits 0.`,
        `${code(`${run('stories.mjs', 'shoot')} ${only}`)} and then ${code(compare)} exit 0.${alone ? '' : ` In a wave, the second command is ${code(`${compare} --wave <the components of the other chunks of the wave>`)}.`}`,
        `${code(`${run('stories.mjs', 'shots')} ${only}`)} lists each picture of ${all}: at rest, with the pointer on it, open, and the Docs page. Read each file. The report names each file that was read.`,
        `${code(run('workshop.mjs', 'running'))} exits 0. If it prints ${code('NOT CHECKED')}, the report says so.`,
        `${code(run('scorecard.mjs'))} gives ${all} no line with the status ${code('fail')} apart from ${code('baseline')}.`,
        `${code(`${run('stories.mjs', 'accept')} ${only}`)} exits 0.`,
        `After the accept, ${code(run('scorecard.mjs'))} gives ${all} the status ${code('stable')}.`,
      ],
    };
  });
}

// sources: {proposal, inventory, scorecard, values, layer, stack, workshop, dir, packageFile, onDevice, out}; workshop is workshop.json or null.
export function chunkList(sources) {
  const run = runner(sources.out, sources.scripts ?? SCRIPTS);
  const all = { ...sources, run };
  const first = workshopChunk(all);
  const before = first ? [first.id] : [];
  const tokens = tokenChunks({ ...all, first: before });
  const components = componentChunks({ ...all, first: [...before, ...tokens.map((chunk) => chunk.id)] });
  const count = (layer) => components.filter((chunk) => chunk.layer === layer).length;
  const notPlanned = sources.proposal.created.map(({ matcher, uses, files }) => ({ matcher, uses, files }));
  return {
    chunks: [...(first ? [first] : []), ...tokens, ...components.map(({ layer, ...chunk }) => chunk)],
    notPlanned,
    lines: [
      `CHUNKS: ${(first ? 1 : 0) + tokens.length + components.length} — workshop ${first ? 1 : 0}, tokens ${tokens.length}, base ${count('base')}, patterns ${count('patterns')}`,
      `MACHINE: chunks.json ${MACHINE} — make it again on a different computer`,
      ...components.filter((chunk) => chunk.components.length > 1).map((chunk) => `CYCLE: ${chunk.components.map((member) => member.name).join(', ')} — one chunk`),
      ...notPlanned.map((row) => `NOT PLANNED: a component for ${row.matcher} (${row.uses} uses) — the proposal gives it no name and no file`),
    ],
  };
}

const commandOf = (step) => String((step && typeof step === 'object' ? step.run : step) ?? '');
const same = (a, b) => { try { return realpathSync(a) === realpathSync(b); } catch { return false; } };
const matches = (pattern, file) => { try { return new RegExp(pattern).test(file); } catch { return false; } };

const dependsOn = (root, dir, name) => { try { const body = parseJson(join(root, dir, 'package.json')); return [body.dependencies, body.devDependencies, body.peerDependencies].some((deps) => deps?.[name] !== undefined); } catch { return false; } };

// Where the workshop is, or where the first chunk makes it: { dir, packageFile, onDevice }, or { error }.
export function placeOf(root, layer, stack, workshop, named) {
  const all = workshop && !named ? [] : findWorkshops(root, layer);
  const { workshop: found, error } = all.length ? chooseWorkshop(root, all, named) : {};
  if (error) return { error };
  const dir = found?.dir ?? workshop?.dir;
  if (dir !== undefined) return { dir, packageFile: packageFileOf(root, dir) };
  if (!stack.native) return { packageFile: 'package.json' };
  const onDevice = onDeviceWorkshops(root);
  // In a monorepo the root package can name react-native too: the workshop goes to the package that holds the code of the layer.
  const native = stack.workspaces.filter((at) => dependsOn(root, at, 'react-native'));
  const holds = (at) => at !== '.' && (layer.roots ?? []).some((one) => one === at || one.startsWith(`${at}/`));
  const home = onDevice[0]?.dir ?? native.filter(holds).sort((a, b) => b.length - a.length)[0] ?? native[0] ?? '.';
  return { packageFile: onDevice.length ? packageFileOf(root, home) : within(home, 'package.json'), onDevice };
}

// Why the step does not hold the meter, or null. owned: the files of the layer that belong to the workspace.
function notHeld(root, dir, step, owned) {
  const path = /^\s*node\s+(?:"([^"]+)"|'([^']+)'|([^\s"'|&;<>()]+))\s+check\s+\{files\}\s*$/.exec(commandOf(step))?.slice(1).find(Boolean);
  if (!path) return 'the command must be the step and no more';
  if (!same(resolve(root, dir, path), METER)) return 'the path is not the meter of this plugin';
  if (!owned.some((file) => typeof step === 'string' || matches(step.files, file))) return 'no file of the layer is in the workspace and matches its files pattern';
  return null;
}

export function gate(root, stop) {
  const path = process.env.DELIVERY_CONFIG || join(root, '.delivery-skills/delivery.json');
  const name = relative(root, path) || path;
  let config = {};
  if (existsSync(path)) {
    try { config = parseJson(path); } catch (error) { stop(error.message, 2); }
  }
  console.log(`GATE: "design-system": ${JSON.stringify(GATE_STEP)}`);
  console.log(`GATE: the step ${MACHINE}`);
  const steps = Object.entries(config?.workspaces ?? {}).flatMap(([dir, list]) => Object.entries(list ?? {}).filter(([, step]) => /measure\.mjs/.test(commandOf(step))).map(([step, body]) => ({ dir, step, body })));
  const files = steps.length ? projectFiles(root, layerOrExit(root)) : [];
  // A changed path belongs to the longest workspace directory that contains it.
  const dirs = Object.keys(config?.workspaces ?? {}).map((dir) => [dir, dir.replace(/^\.\/|\/$/g, '') || '.']).sort((a, b) => b[1].length - a[1].length);
  const ownerOf = (file) => dirs.find(([, dir]) => dir === '.' || file.startsWith(`${dir}/`))?.[0];
  let held = 0;
  for (const { dir, step, body } of steps) {
    const reason = notHeld(root, dir, body, files.filter((file) => ownerOf(file) === dir));
    console.log(reason ? `GATE: the step ${step} of the workspace ${dir} does not hold — ${reason}` : `GATE: held by the step ${step} of the workspace ${dir}`);
    if (!reason) held += 1;
  }
  if (!held) stop(`GATE: no workspace of ${name} has this step — the owner adds it before the run`, 1);
}
