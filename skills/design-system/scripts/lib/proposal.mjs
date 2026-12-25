import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { record } from '../../../delivery-pipeline/scripts/artifacts.mjs';
import { candidates } from './candidates.mjs';
import { lookKeys } from './census.mjs';
import { detect } from './detect.mjs';
import { buildInventory } from './inventory.mjs';
import { layerOrExit, LAYERS } from './layer.mjs';
import { designed, mainRole, mark, roles, scale } from './scales.mjs';
import { FAMILIES } from './styles.mjs';
import { scan } from './values.mjs';
import { readJson } from '../../../delivery-pipeline/scripts/lib/cli.mjs';

const KINDS = { near: 'merge', scale: 'scale', role: 'role', dup: 'duplicate', layer: 'layer', names: 'variant-names' };
const REASON = 12;
// The colours with the most uses whose role the properties do not settle. The rest get no role.
const MAX_ROLE_QUESTIONS = 12;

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
  const sorted = existsSync(join(out, 'judged.json')) ? new Map((readJson(join(out, 'judged.json')).layers ?? []).map((row) => [row.name, row.layer])) : new Map();
  for (const component of inventory.components) if (!component.layer && sorted.has(component.name)) Object.assign(component, { layer: sorted.get(component.name), layerBy: 'judged' });

  const scales = FAMILIES.map((family) => scale(family, values.families[family], values.variables));
  const found = candidates(inventory, layer);
  const questions = [];
  for (const one of scales) {
    for (const group of one.near) {
      questions.push({ id: group.id, kind: 'merge', question: `Are these ${one.family} values one value: ${group.values.map((line) => `${line.value} (${line.uses} uses${line.source === 'existing' ? `, token ${line.name}` : ''})`).join(', ')}? "merge" moves each use to ${group.keep}, which changes pixels.`, choices: ['merge', 'keep-both'], evidence: group.values.flatMap((line) => line.from) });
    }
    const offer = designed(one.family, one);
    if (offer) {
      one.designed = offer;
      const moves = offer.groups.flatMap((group) => group.values.slice(1).map((line) => `${line.value} → ${group.keep} (${line.uses} uses)`));
      questions.push({ id: offer.id, kind: 'scale', question: `${offer.values} ${one.family} values in ${offer.places} places are off ${offer.rule}. "designed" moves each to the nearest step: ${moves.join(', ')}. "copy" keeps the values of today. Which one?`, choices: ['copy', 'designed'], evidence: offer.groups.flatMap((group) => group.values.slice(1).flatMap((line) => line.from)).slice(0, 12) });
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
  const body = readJson(join(out, 'proposal.draft.json'));
  const questions = readJson(join(out, 'to-decide.json'));
  let answers = [];
  if (existsSync(join(out, 'decisions.json'))) {
    try { answers = JSON.parse(readFileSync(join(out, 'decisions.json'), 'utf8')); } catch (error) { bad(`does not parse: ${error.message}`); }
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
  const moved = new Map();
  const scales = body.scales.map((one) => {
    const gone = new Map();
    const scaled = one.designed && choice(one.designed.id) === 'designed' ? one.designed : null;
    const lines = [...one.tokens, ...one.single, ...(scaled?.added ?? [])];
    const merge = (group, more) => {
      const others = group.values.filter((line) => line.value !== group.keep);
      for (const line of others) { gone.set(line.value, group.keep); moved.set(`${one.family}:${line.value}`, group.keep); }
      const kept = group.values.find((line) => line.value === group.keep);
      merges.push({ id: group.id, ...more, family: one.family, into: group.keep, intoName: kept.name, intoUses: kept.uses, values: others.map((line) => ({ value: line.value, name: line.name, source: line.source, uses: line.uses, from: line.from, props: lookKeys(one.family, lines.find((entry) => entry.value === line.value)?.props) })), uses: others.reduce((sum, line) => sum + line.uses, 0) });
    };
    for (const group of one.near.filter((entry) => choice(entry.id) === 'merge')) merge(group);
    // One answer makes all the moves of a designed scale, so each of them names its question.
    for (const group of scaled?.groups ?? []) merge({ ...group, id: `${scaled.id}:${group.keep}` }, { question: scaled.id, rule: scaled.rule });
    const tokens = [...one.tokens, ...one.single.filter((line) => [...gone.values()].includes(line.value)), ...(scaled?.added ?? [])].filter((token) => !gone.has(token.value))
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
    designed: merges.filter((merge) => merge.question).length,
    usesMoved: merges.reduce((n, merge) => n + merge.uses, 0),
    components: components.length,
    created: body.missing.length,
    merged: merged.length,
    split: body.splits.length,
    contracts: contracts.length,
    textStyles: (body.textStyles ?? []).length,
  };
  // No date in the file: the approval is a hash of it, and the same answers must give the same file.
  // A text style follows its size, its line height and its weight when a merge moves one of them.
  const now = (family, value) => moved.get(`${family}:${value}`) ?? value;
  const textStyles = (body.textStyles ?? []).map((style) => ({ ...style, size: now('font-size', style.size), lineHeight: now('line-height', style.lineHeight), weight: now('font-weight', style.weight) }));
  // What the human may still choose: a designed scale that was offered, taken or not.
  const offers = body.scales.filter((one) => one.designed).map((one) => ({ id: one.designed.id, family: one.family, rule: one.designed.rule, values: one.designed.values, places: one.designed.places, chosen: choice(one.designed.id) }));
  const proposal = { stack: body.stack, library: body.library, counts, scales, textStyles, offers, merges, components, created: body.missing, merged, split: body.splits, contracts };
  writeFileSync(join(out, 'proposal.json'), `${JSON.stringify(proposal, null, 2)}\n`);
  record('ds-proposal', join(out, 'proposal.json'));
  return {
    code: 0,
    problems: [],
    lines: [
      ...dropped.map((id) => `DROPPED: ${id}`),
      `DECIDED: ${questions.length} questions — ${counts.merges - counts.designed} merges, ${questions.filter((question) => question.kind === 'merge').length - counts.merges + counts.designed} kept apart${counts.designed ? `, ${counts.designed} moves to a designed scale` : ''}`,
      `PROPOSAL: ${counts.tokens} tokens (${counts.newTokens} new, ${counts.meaning} with a role) · ${counts.merges} merges that move ${counts.usesMoved} uses · ${counts.components} components · create ${counts.created} · merge ${counts.merged} · split ${counts.split} · ${counts.contracts} contracts`,
    ],
  };
}

export function check(root, out) {
  if (!existsSync(join(out, 'proposal.json'))) return ['COULD NOT RUN: no proposal.json — run build first'];
  const proposal = readJson(join(out, 'proposal.json'));
  const { values, inventory } = sources(root);
  const defined = (name, value) => values.variables.some((variable) => variable.name === name && (variable.literal ?? variable.value) === value);
  const names = new Set(values.variables.map((variable) => variable.name));
  const layers = new Map(inventory.components.map((component) => [`${component.file}#${component.name}`, component.layer]));
  const has = (family, value) => values.families[family]?.some((entry) => entry.value === value);
  const here = new Set(inventory.components.map((component) => `${component.file}#${component.name}`));
  const problems = [];
  for (const one of proposal.scales) {
    for (const token of one.tokens) {
      if (token.designed) continue;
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
