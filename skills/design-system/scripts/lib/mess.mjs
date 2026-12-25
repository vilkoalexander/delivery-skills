// What is wrong with the values of each family, in plain words. Each line is a count from values.json:
// no line is a judgement, and a family with nothing to say gives no line.
import { designed, px, scale } from './scales.mjs';

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const some = (list, n = 4) => list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '');

function colours(one, variables) {
  const lines = [];
  const groups = one.near.length + one.nearNotShown;
  if (groups) lines.push(`${many(groups, 'group')} of colours look the same: ${some(one.near.map((group) => group.values.map((line) => line.value).join(' and ')), 3)}`);
  const unused = variables.filter((variable) => variable.family === 'colour' && variable.token && variable.uses === 0);
  if (unused.length) lines.push(`${many(unused.length, 'named colour is', 'named colours are')} used nowhere: ${some([...new Set(unused.map((variable) => variable.name))])}`);
  return lines;
}

function text(one, styles) {
  const lines = [];
  const heights = new Map();
  for (const style of styles.filter((entry) => entry.size && entry.lineHeight)) heights.set(style.size, (heights.get(style.size) ?? new Set()).add(style.lineHeight));
  const spread = [...heights].filter(([, set]) => set.size >= 3).sort((a, b) => b[1].size - a[1].size);
  if (spread.length) lines.push(`one text size has many line heights: ${some(spread.map(([size, set]) => `${size} has ${set.size}`))}`);
  const tight = styles.filter((style) => px(style.size) !== null && px(style.size) === px(style.lineHeight) && /[a-z]/.test(String(style.lineHeight)));
  if (tight.length) lines.push(`${many(tight.length, 'text style has', 'text styles have')} a line height equal to the text size, so lines touch: ${some([...new Set(tight.map((style) => style.size))])}`);
  return lines;
}

function offSteps(family, one) {
  const offer = designed(family, one, { all: true });
  if (!offer) return [];
  const moved = offer.groups.flatMap((group) => group.values.slice(1)).sort((a, b) => b.uses - a.uses);
  return [`${many(offer.values, 'value is', 'values are')} off ${offer.rule}, in ${many(offer.places, 'place')}: ${some(moved.map((line) => `${line.value} (${line.uses})`), 6)}`];
}

// The second length of a shadow is its vertical offset: below zero the light is from below.
function shadows(one) {
  const all = [...one.tokens, ...one.single].filter((line) => !/^(none|inherit|initial|unset)$/.test(line.value));
  if (all.length < 2) return [];
  const lines = [];
  if (all.length > 4) lines.push(`${all.length} different shadows`);
  const offsets = all.map((line) => (line.value.replace(/rgba?\([^)]*\)|hsla?\([^)]*\)|#[0-9a-f]+/gi, '').match(/-?\d*\.?\d+(px|rem)?/g) ?? []).map((part) => px(part))[1]).filter((y) => y);
  if (offsets.some((y) => y > 0) && offsets.some((y) => y < 0)) lines.push('some shadows fall down and some fall up, so the light has two directions');
  const tints = new Set(all.flatMap((line) => line.value.match(/rgba?\([^)]*\)|hsla?\([^)]*\)|#[0-9a-f]{3,8}/gi) ?? []).map((tint) => tint.replace(/\s+/g, '').toLowerCase()));
  if (tints.size > 2) lines.push(`shadows have ${tints.size} different colours`);
  return lines;
}

function stacking(one) {
  const raw = [...one.tokens, ...one.single].filter((line) => line.source === 'new' && /^-?\d+$/.test(line.value));
  if (!raw.length) return [];
  return [`${many(raw.length, 'stacking number has', 'stacking numbers have')} no name, in ${many(raw.reduce((sum, line) => sum + line.uses, 0), 'place')}: ${some(raw.map((line) => line.value).sort((a, b) => a - b), 8)}`];
}

// values: values.json. Gives [{ family, lines }] for the families that have something to say.
export function mess(values) {
  const of = (family) => scale(family, values.families[family], values.variables);
  const found = [
    ['colour', colours(of('colour'), values.variables)],
    ['font-size', [...offSteps('font-size', of('font-size')), ...text(of('font-size'), values.textStyles ?? [])]],
    ['spacing', offSteps('spacing', of('spacing'))],
    ['shadow', shadows(of('shadow'))],
    ['z-index', stacking(of('z-index'))],
  ];
  return found.filter(([, lines]) => lines.length).map(([family, lines]) => ({ family, lines }));
}
