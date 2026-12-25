#!/usr/bin/env node
// usage: proposal.mjs draft|build|check --out <dir>      run in the project
// The stage `design`. draft takes the values and the inventory again and writes
// proposal.draft.json with to-decide.json: each question has a closed set of choices.
// The agent answers in <dir>/decisions.json. build checks the answers and writes
// proposal.json; no line of it is typed by the agent. check fails when a line of
// proposal.json comes from a value or a component that the repository no longer has.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { detect } from './detect.mjs';
import { buildInventory } from './inventory.mjs';
import { gitRoot, layerOrExit, LAYERS } from './layer.mjs';
import { candidates } from './lib/candidates.mjs';
import { lookKeys } from './lib/census.mjs';
import { mainRole, mark, roles, scale } from './lib/scales.mjs';
import { FAMILIES } from './lib/styles.mjs';
import { scan } from './values.mjs';

const KINDS = { near: 'merge', role: 'role', dup: 'duplicate', layer: 'layer', names: 'variant-names' };
const REASON = 12;
// The colours with the most uses whose role the properties do not settle. The rest get no role.
const MAX_ROLE_QUESTIONS = 12;
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));

function sources(root) {
  const layer = layerOrExit(root);
  const stack = detect(root);
  return { layer, stack, values: scan(root, layer), inventory: buildInventory(root, layer, stack) };
}

// A text style is proposed when the code sets it two times or more, or when it has a name already.
export function textStyles(found) {
  const taken = new Set();
  return found.filter((style) => style.count >= 2 || style.names.length).map((style) => {
    const base = style.names[0] ?? `text-${style.size}-${style.weight ?? 'regular'}`.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
    taken.add(name);
    return { name, source: style.names.length ? 'existing' : 'new', size: style.size, lineHeight: style.lineHeight, weight: style.weight, uses: style.count, from: style.where };
  });
}

export function draft(root, out) {
  const { layer, stack, values, inventory } = sources(root);
  const sorted = existsSync(join(out, 'judged.json')) ? new Map((json(join(out, 'judged.json')).layers ?? []).map((row) => [row.name, row.layer])) : new Map();
  for (const component of inventory.components) if (!component.layer && sorted.has(component.name)) Object.assign(component, { layer: sorted.get(component.name), layerBy: 'judged' });

  const scales = FAMILIES.map((family) => scale(family, values.families[family], values.variables));
  const found = candidates(inventory, layer);
  const questions = [];
  for (const one of scales) {
    for (const group of one.near) {
      questions.push({ id: group.id, kind: 'merge', question: `Are these ${one.family} values one value: ${group.values.map((line) => `${line.value} (${line.uses} uses${line.source === 'existing' ? `, token ${line.name}` : ''})`).join(', ')}? "merge" moves each use to ${group.keep}, which changes pixels.`, choices: ['merge', 'keep-both'], evidence: group.values.flatMap((line) => line.from) });
    }
    // The role that most uses have needs no question. A question is for a colour with no such role.
    let asked = 0;
    one.rolesNotAsked = 0;
    for (const token of [...one.tokens].sort((a, b) => b.uses - a.uses)) {
      const offered = roles(one.family, token);
      token.role = mainRole(one.family, token) ?? 'none';
      if (token.role !== 'none' || offered.length < 2) continue;
      if (asked++ >= MAX_ROLE_QUESTIONS) { one.rolesNotAsked++; continue; }
      token.roleAsked = `role:${token.id}:${mark(offered)}`;
      questions.push({ id: token.roleAsked, kind: 'role', question: `${token.name} (${token.value}) is used as ${offered.join(' and ')}. Which one role does it have, or none?`, choices: [...offered, 'none'], evidence: token.where });
    }
  }
  for (const group of found.duplicates) questions.push({ id: group.id, kind: 'duplicate', question: `Do these components do the same job: ${group.components.map((component) => component.name).join(', ')}? "same" keeps ${group.keep.name} (${group.keep.file}) and moves the others to it.`, choices: ['same', 'different'], evidence: group.components.map((component) => component.file) });
  for (const component of inventory.components.filter((c) => !c.layer)) questions.push({ id: `layer:${component.file}#${component.name}`, kind: 'layer', question: `Which layer is ${component.name}?`, choices: LAYERS, evidence: [component.file] });
  for (const contract of found.contracts) {
    for (const [input, list] of Object.entries(contract.variants)) {
      if (list.some((name) => /^\d+$/.test(name))) questions.push({ id: `names:${contract.file}#${contract.component}:${input}:${mark(list)}`, contract: contract.id, input, kind: 'variant-names', question: `The values of ${contract.component}.${input} are ${list.join(', ')}. "rename" gives each a name, in the same order.`, choices: ['rename', 'keep'], evidence: [contract.file] });
    }
  }

  const body = {
    stack: stack.framework,
    library: stack.library,
    scales,
    textStyles: textStyles(values.textStyles ?? []),
    components: inventory.components.map(({ name, file, layer: at, layerBy }) => ({ name, file, layer: at, layerBy })),
    ...found,
  };
  const write = (name, data) => writeFileSync(join(out, name), `${JSON.stringify(data, null, 2)}\n`);
  write('proposal.draft.json', body);
  write('to-decide.json', questions);
  const tokens = scales.flatMap((one) => one.tokens);
  return [
    `DRAFT: ${tokens.length} tokens (${tokens.filter((t) => t.source === 'existing').length} existing, ${tokens.filter((t) => t.source === 'new').length} new) · ${scales.reduce((n, one) => n + one.near.length, 0)} near groups · ${found.duplicates.length} duplicates · ${found.missing.length} missing · ${found.splits.length} splits · ${found.contracts.length} contracts`,
    ...(body.textStyles.length ? [`TEXT STYLES: ${body.textStyles.length} — ${body.textStyles.filter((style) => style.source === 'existing').length} have a name today`] : []),
    ...scales.filter((one) => one.nearNotShown).map((one) => `NEAR NOT SHOWN: ${one.family} ${one.nearNotShown} groups with fewer uses`),
    ...scales.filter((one) => one.rolesNotAsked).map((one) => `ROLES NOT ASKED: ${one.family} ${one.rolesNotAsked} tokens with fewer uses get no role`),
    `TO DECIDE: ${questions.length} questions`,
  ];
}

export function build(root, out) {
  const problems = [];
  const bad = (message) => { problems.push(`decisions.json: ${message}`); };
  if (!existsSync(join(out, 'proposal.draft.json'))) return { code: 1, lines: [], problems: ['COULD NOT RUN: no proposal.draft.json — run draft first'] };
  if (!existsSync(join(out, 'to-decide.json'))) return { code: 1, lines: [], problems: ['COULD NOT RUN: no to-decide.json — run draft again'] };
  const body = json(join(out, 'proposal.draft.json'));
  const questions = json(join(out, 'to-decide.json'));
  let answers = [];
  if (existsSync(join(out, 'decisions.json'))) {
    try { answers = json(join(out, 'decisions.json')); } catch (error) { bad(`does not parse: ${error.message}`); }
    if (!Array.isArray(answers)) { bad('must be a list'); answers = []; }
  }
  const byId = new Map(questions.map((question) => [question.id, question]));
  const chosen = new Map();
  const refused = new Set();
  const dropped = [];
  answers.forEach((answer, i) => {
    const where = `[${i}]`;
    const question = byId.get(answer?.id);
    if (!question) {
      const id = String(answer?.id);
      if (id.includes(':') && Object.hasOwn(KINDS, id.split(':')[0])) dropped.push(id); else bad(`${where}: unknown id "${answer?.id}"`);
      return;
    }
    if (chosen.has(answer.id)) return bad(`${where}: ${answer.id} has two answers`);
    refused.add(answer.id);
    if (!question.choices.includes(answer.choice)) return bad(`${where}: ${answer.id}: choice must be one of ${question.choices.join(', ')}`);
    if (typeof answer.reason !== 'string' || answer.reason.trim().length < REASON) return bad(`${where}: ${answer.id}: reason must say why, in ${REASON} characters or more`);
    if (question.kind === 'variant-names' && answer.choice === 'rename') {
      const contract = body.contracts.find((entry) => entry.id === question.contract);
      const { input } = question;
      const names = answer.names;
      if (!Array.isArray(names) || names.length !== contract.variants[input].length || new Set(names).size !== names.length || names.some((name) => !/^[a-z][a-z0-9-]*$/.test(name))) return bad(`${where}: ${answer.id}: names must be ${contract.variants[input].length} different names in lower case`);
    }
    refused.delete(answer.id);
    chosen.set(answer.id, answer);
    return undefined;
  });
  for (const question of questions) if (!chosen.has(question.id) && !refused.has(question.id)) bad(`no answer for ${question.id}`);
  if (problems.length) {
    // A proposal of an older build must not stay to be approved.
    rmSync(join(out, 'proposal.json'), { force: true });
    return { code: 2, lines: [], problems };
  }

  const choice = (id) => chosen.get(id)?.choice;
  const merges = [];
  const scales = body.scales.map((one) => {
    const gone = new Map();
    for (const group of one.near.filter((entry) => choice(entry.id) === 'merge')) {
      const others = group.values.filter((line) => line.value !== group.keep);
      for (const line of others) gone.set(line.value, group.keep);
      const kept = group.values.find((line) => line.value === group.keep);
      merges.push({ id: group.id, family: one.family, into: group.keep, intoName: kept.name, intoUses: kept.uses, values: others.map((line) => ({ value: line.value, name: line.name, source: line.source, uses: line.uses, from: line.from, props: lookKeys(one.family, [...one.tokens, ...one.single].find((entry) => entry.value === line.value)?.props) })), uses: others.reduce((sum, line) => sum + line.uses, 0) });
    }
    const tokens = [...one.tokens, ...one.single.filter((line) => [...gone.values()].includes(line.value))].filter((token) => !gone.has(token.value))
      .map((token) => ({ ...token, uses: token.uses + [...one.tokens, ...one.single].filter((other) => gone.get(other.value) === token.value).reduce((sum, other) => sum + other.uses, 0) }));
    const role = (token) => (token.roleAsked ? choice(token.roleAsked) : token.role ?? 'none');
    const counted = {};
    const meaning = [...tokens].sort((a, b) => b.uses - a.uses).filter((token) => role(token) !== 'none')
      .map((token) => { counted[role(token)] = (counted[role(token)] ?? 0) + 1; return { name: `${role(token)}-${counted[role(token)]}`, role: role(token), token: token.name, value: token.value }; });
    return { rolesNotAsked: one.rolesNotAsked ?? 0, family: one.family, tokens: tokens.map(({ roleAsked, ...token }) => ({ ...token, role: role({ ...token, roleAsked }) })), meaning, single: one.single.filter((line) => !gone.has(line.value) && ![...gone.values()].includes(line.value)), nearNotShown: one.nearNotShown };
  });

  const layerOfUnsorted = (component) => choice(`layer:${component.file}#${component.name}`);
  const components = body.components.map((component) => ({ name: component.name, file: component.file, layer: component.layer ?? layerOfUnsorted(component), layerBy: component.layer ? component.layerBy : 'decided', from: component.file }));
  const merged = body.duplicates.filter((group) => choice(group.id) === 'same').map((group) => ({ id: group.id, keep: group.keep, others: group.components.filter((component) => !(component.name === group.keep.name && component.file === group.keep.file)) }));
  const contracts = body.contracts.map((contract) => {
    const renamed = {};
    const variants = Object.fromEntries(Object.entries(contract.variants).map(([input, list]) => {
      const answer = chosen.get(questions.find((question) => question.contract === contract.id && question.input === input)?.id);
      if (answer?.choice !== 'rename') return [input, list];
      renamed[input] = Object.fromEntries(list.map((old, i) => [old, answer.names[i]]));
      return [input, answer.names];
    }));
    return { ...contract, variants, renamed, from: contract.file };
  });
  const tokens = scales.flatMap((one) => one.tokens);
  const counts = {
    tokens: tokens.length,
    newTokens: tokens.filter((token) => token.source === 'new').length,
    meaning: scales.reduce((n, one) => n + one.meaning.length, 0),
    merges: merges.length,
    usesMoved: merges.reduce((n, merge) => n + merge.uses, 0),
    components: components.length,
    created: body.missing.length,
    merged: merged.length,
    split: body.splits.length,
    contracts: contracts.length,
    textStyles: (body.textStyles ?? []).length,
  };
  // No date in the file: the approval is a hash of it, and the same answers must give the same file.
  const proposal = { stack: body.stack, library: body.library, counts, scales, textStyles: body.textStyles ?? [], merges, components, created: body.missing, merged, split: body.splits, contracts };
  writeFileSync(join(out, 'proposal.json'), `${JSON.stringify(proposal, null, 2)}\n`);
  record('ds-proposal', join(out, 'proposal.json'));
  return {
    code: 0,
    problems: [],
    lines: [
      ...dropped.map((id) => `DROPPED: ${id}`),
      `DECIDED: ${questions.length} questions — ${counts.merges} merges, ${questions.filter((question) => question.kind === 'merge').length - counts.merges} kept apart`,
      `PROPOSAL: ${counts.tokens} tokens (${counts.newTokens} new, ${counts.meaning} with a role) · ${counts.merges} merges that move ${counts.usesMoved} uses · ${counts.components} components · create ${counts.created} · merge ${counts.merged} · split ${counts.split} · ${counts.contracts} contracts`,
    ],
  };
}

export function check(root, out) {
  if (!existsSync(join(out, 'proposal.json'))) return ['COULD NOT RUN: no proposal.json — run build first'];
  const proposal = json(join(out, 'proposal.json'));
  const { values, inventory } = sources(root);
  const defined = (name, value) => values.variables.some((variable) => variable.name === name && (variable.literal ?? variable.value) === value);
  const names = new Set(values.variables.map((variable) => variable.name));
  const layers = new Map(inventory.components.map((component) => [`${component.file}#${component.name}`, component.layer]));
  const has = (family, value) => values.families[family]?.some((entry) => entry.value === value);
  const here = new Set(inventory.components.map((component) => `${component.file}#${component.name}`));
  const problems = [];
  for (const one of proposal.scales) {
    for (const token of one.tokens) {
      if (token.source === 'existing' ? !token.from.every((name) => names.has(name)) || !defined(token.from[0], token.value) : !has(one.family, token.value)) problems.push(`proposal.json: ${one.family} token ${token.name} (${token.value}) is not in the repository now`);
    }
  }
  for (const merge of proposal.merges) for (const line of merge.values) if (!has(merge.family, line.value)) problems.push(`proposal.json: merge ${merge.id}: ${line.value} is not in the repository now`);
  for (const component of proposal.components) {
    const now = layers.get(`${component.file}#${component.name}`);
    if (!here.has(`${component.file}#${component.name}`)) problems.push(`proposal.json: component ${component.name} (${component.file}) is not in the repository now`);
    else if (now && now !== component.layer) problems.push(`proposal.json: component ${component.name} (${component.file}) is ${now} now, not ${component.layer}`);
  }
  return problems.map((line) => `${line} — run draft and build again`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  const stop = (message, code = 2) => { console.error(message); process.exit(code); };
  if (!['draft', 'build', 'check'].includes(command) || args.length !== 2 || args[0] !== '--out') stop('usage: proposal.mjs draft|build|check --out <dir>');
  const out = args[1];
  const root = gitRoot();
  mkdirSync(out, { recursive: true });
  if (command === 'draft') for (const line of draft(root, out)) console.log(line);
  if (command === 'build') {
    const done = build(root, out);
    for (const line of done.problems) console.error(line);
    for (const line of done.lines) console.log(line);
    process.exit(done.code);
  }
  if (command === 'check') {
    const problems = check(root, out);
    for (const line of problems) console.error(line);
    process.exit(problems.length ? (problems[0].startsWith('COULD NOT RUN') ? 1 : 2) : 0);
  }
}
