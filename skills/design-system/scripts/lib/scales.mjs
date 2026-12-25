// The proposed scale of one family: the tokens that exist, the values that become tokens,
// and the groups of near values that the owner may merge. Names come from a rule, so the
// same repository gives the same names on each run.
import { createHash } from 'node:crypto';

// A short mark of the members of a question: an answer is for these members and no others.
export const mark = (members) => createHash('sha1').update([...members].sort().join('\n')).digest('hex').slice(0, 6);
const HUES = ['red', 'orange', 'yellow', 'lime', 'green', 'teal', 'cyan', 'blue', 'indigo', 'violet', 'pink', 'rose'];
const LENGTHS = new Set(['spacing', 'radius', 'font-size', 'line-height', 'letter-spacing', 'border-width']);
const NEAR_COLOUR = 0.02;
const MAX_GROUPS = 12;

function rgba(value) {
  const hex = value.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (!hex) return null;
  const n = parseInt(hex[1], 16);
  return { r: (n >> 16) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255, a: hex[2] ? parseInt(hex[2], 16) / 255 : 1 };
}

function oklab({ r, g, b }) {
  const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [R, G, B] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

// Where a colour sits for a reader: greys first, then by hue, each from light to dark.
export function colourPlace(value) {
  const name = colourName(value);
  if (!name) return [99, 0];
  const [hue, step] = name.split('-');
  return [hue === 'grey' ? -1 : HUES.indexOf(hue), Number(step)];
}

function colourName(value) {
  const c = rgba(value);
  if (!c) return null;
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  const light = (max + min) / 2;
  const spread = max - min;
  const saturation = spread === 0 ? 0 : spread / (1 - Math.abs(2 * light - 1));
  let hue = 0;
  if (spread) hue = max === c.r ? ((c.g - c.b) / spread) % 6 : max === c.g ? (c.b - c.r) / spread + 2 : (c.r - c.g) / spread + 4;
  const name = saturation < 0.08 ? 'grey' : HUES[Math.round((((hue * 60) + 360) % 360) / 30) % 12];
  const step = Math.min(950, Math.max(50, Math.round((1 - light) * 10) * 100));
  return `${name}-${step}${c.a < 1 ? `-a${Math.round(c.a * 100)}` : ''}`;
}

// A length in px, or null for a unit with no fixed size. `em` depends on the parent, so it has none.
export function px(value) {
  const m = String(value).match(/^(-?\d*\.?\d+)(px|rem)?$/);
  return m ? Number(m[1]) * (m[2] === 'rem' ? 16 : 1) : null;
}
const unitless = (value) => /^-?\d*\.?\d+$/.test(value);

function near(family, a, b) {
  if (family === 'colour') {
    const [x, y] = [rgba(a), rgba(b)];
    if (!x || !y || Math.abs(x.a - y.a) > 0.001) return false;
    const [p, q] = [oklab(x), oklab(y)];
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < NEAR_COLOUR;
  }
  if (!LENGTHS.has(family)) return false;
  const [x, y] = [px(a), px(b)];
  if (x === null || y === null || unitless(a) !== unitless(b) || Math.sign(x) !== Math.sign(y)) return false;
  const gap = Math.abs(x - y);
  // A number with no unit is a ratio (line-height 1.5): 1 and 2 are not near.
  if (unitless(a)) return gap / Math.max(Math.abs(x), Math.abs(y)) < 0.1;
  // 1 px and 2 px are two widths of a border, not a slip.
  if (family === 'border-width') return gap / Math.max(Math.abs(x), Math.abs(y)) < 0.1;
  return gap <= 1 || (Math.min(Math.abs(x), Math.abs(y)) > 16 && gap / Math.max(Math.abs(x), Math.abs(y)) < 0.1);
}

const order = (family) => (a, b) => {
  const [x, y] = [px(a.value), px(b.value)];
  // A value with no fixed size (100vh, 2em) is after the ones that have one.
  if (family !== 'colour' && (x === null) !== (y === null)) return x === null ? 1 : -1;
  if (family !== 'colour' && x !== null && y !== null && x !== y) return x - y;
  return a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
};

const addProps = (into, from) => { for (const [prop, n] of Object.entries(from ?? {})) into[prop] = (into[prop] ?? 0) + n; return into; };

// values: the entries of values.families[family]. variables: the variables of values.json.
export function scale(family, values = [], variables = []) {
  const literal = new Map(values.map((entry) => [entry.value, entry]));
  const own = variables.filter((variable) => variable.family === family);
  // A use of a variable that is not a token is a use of the value it holds.
  const through = new Map();
  for (const variable of own.filter((v) => !v.token && v.literal)) through.set(variable.literal, { uses: (through.get(variable.literal)?.uses ?? 0) + variable.uses, props: addProps(through.get(variable.literal)?.props ?? {}, variable.props) });
  const uses = (value) => Math.max(0, (literal.get(value)?.count ?? 0) - (literal.get(value)?.defined ?? 0)) + (through.get(value)?.uses ?? 0);
  const propsOf = (value) => addProps(addProps({}, literal.get(value)?.props), through.get(value)?.props);

  // One name is one token: a theme that sets it again gives a second value, not a second token.
  const named = new Map();
  for (const variable of own.filter((v) => v.token)) {
    const value = variable.literal ?? variable.value;
    const known = named.get(variable.name);
    if (known) { if (value !== known.value && !known.themes.includes(value)) known.themes.push(value); continue; }
    named.set(variable.name, { name: variable.name, value, themes: [], uses: variable.uses, props: variable.props ?? {}, at: variable.file ? `${variable.file}:${variable.line}` : null });
  }
  const tokens = [];
  const held = new Map();
  for (const one of named.values()) {
    const token = held.get(one.value);
    if (token) { token.aliases.push(one.name); token.from.push(one.name); token.uses += one.uses; addProps(token.props, one.props); continue; }
    held.set(one.value, { id: `${family}:${one.value}`, value: one.value, name: one.name, aliases: [], ...(one.themes.length ? { themes: one.themes } : {}), source: 'existing', from: [one.name], where: [...(one.at ? [one.at] : []), ...(literal.get(one.value)?.where ?? [])].slice(0, 5), uses: one.uses + uses(one.value), props: addProps(propsOf(one.value), one.props) });
    tokens.push(held.get(one.value));
  }
  const single = [];
  for (const entry of values) {
    if (held.has(entry.value) || uses(entry.value) < 1) continue;
    const line = { id: `${family}:${entry.value}`, value: entry.value, name: null, aliases: [], source: 'new', from: entry.where, where: entry.where, uses: uses(entry.value), props: propsOf(entry.value) };
    if (line.uses >= 2) tokens.push(line); else single.push(line);
  }
  tokens.sort(order(family));
  single.sort(order(family));

  // A single value gets a name too: a merge can keep it. Tokens are named first, so a single never takes the name of a token.
  const taken = new Set(tokens.filter((token) => token.name).map((token) => token.name));
  [...tokens, ...single].filter((line) => !line.name).forEach((line) => {
    const place = (tokens.includes(line) ? tokens.indexOf(line) : tokens.length + single.indexOf(line)) + 1;
    // A length is named by its size, so a new value in the scale does not rename the others.
    const size = LENGTHS.has(family) && /[a-z]/.test(line.value) ? px(line.value) : null;
    const base = family === 'colour' ? colourName(line.value) ?? `colour-${place}`
      : family === 'font-weight' ? `font-weight-${line.value}`
      : family === 'font-family' ? `font-${line.value.split(',')[0].trim().replace(/[^a-z0-9]+/g, '-')}`
      : family === 'opacity' ? `opacity-${Math.round(Number(line.value) * 100)}`
        : size !== null ? `${family}-${size < 0 ? 'n' : ''}${String(Math.abs(size)).replace('.', '_')}`
          : LENGTHS.has(family) ? `${family}-${line.value.replace(/^-/, 'n').replace(/[^a-z0-9]+/gi, '_')}` : `${family}-${place}`;
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
    taken.add(name);
    line.name = name;
  });

  // A group has a centre, the value with the most uses, and the values near the centre. No chain: 12 is not near 16 through 13, 14, 15.
  const all = [...tokens, ...single].sort((a, b) => b.uses - a.uses || order(family)(a, b));
  const grouped = new Set();
  const groups = [];
  for (const centre of all) {
    if (grouped.has(centre)) continue;
    // Two tokens that exist are two steps that someone named: they are never asked about. A group holds one at most, and it is the one that stays.
    let token = centre.source === 'existing' ? centre : null;
    const members = all.filter((other) => {
      if (other === centre || grouped.has(other) || !near(family, centre.value, other.value)) return false;
      if (other.source !== 'existing') return true;
      if (token) return false;
      token = other;
      return true;
    });
    if (!members.length) continue;
    for (const member of [centre, ...members]) grouped.add(member);
    const keep = token ?? centre;
    const lines = [keep, ...[centre, ...members].filter((line) => line !== keep)];
    groups.push({ id: `near:${family}:${keep.value}:${mark(lines.map((line) => line.value))}`, keep: keep.value, values: lines.map((line) => ({ value: line.value, uses: line.uses, name: line.name, source: line.source, from: line.where.slice(0, 3) })) });
  }
  const total = (group) => group.values.reduce((sum, line) => sum + line.uses, 0);
  groups.sort((a, b) => total(b) - total(a));
  return { family, tokens, single, near: groups.slice(0, MAX_GROUPS), nearNotShown: Math.max(0, groups.length - MAX_GROUPS) };
}

// The steps of a designed scale. Spacing is on a 4 px grid, and 1 and 2 px stay. A text size is one of the steps.
const TEXT_STEPS = [12, 14, 16, 18, 20, 24, 30, 36, 48, 60, 72];
export const DESIGNED = { spacing: 'a 4 px grid', 'font-size': `the steps ${TEXT_STEPS.join(', ')} px` };
function stepOf(family, size) {
  if (family === 'spacing') return size <= 2 ? size : Math.max(4, Math.round(size / 4) * 4);
  return TEXT_STEPS.reduce((best, step) => (Math.abs(step - size) <= Math.abs(best - size) ? step : best));
}

// The choice beside a copy of today: each value that is off the steps moves to the nearest step.
// A value in a near group is left to that question; `all` counts it too, for a report.
// one: what scale() gives. null when no value moves.
export function designed(family, one, { all = false } = {}) {
  if (!DESIGNED[family]) return null;
  const sized = (line) => (unitless(line.value) && px(line.value) !== 0 ? null : px(line.value));
  const asked = new Set(one.near.flatMap((group) => group.values.map((line) => line.value)));
  const goes = new Set(one.near.flatMap((group) => group.values.filter((line) => line.value !== group.keep).map((line) => line.value)));
  const lines = [...one.tokens, ...one.single];
  const taken = new Set(lines.map((line) => line.name));
  const groups = new Map();
  const added = [];
  for (const line of lines) {
    const size = sized(line);
    if (size === null || (!all && asked.has(line.value)) || !Number.isFinite(size)) continue;
    const target = Math.sign(size) * stepOf(family, Math.abs(size));
    if (target === size) continue;
    let keep = lines.find((other) => sized(other) === target && (all || !goes.has(other.value))) ?? added.find((other) => px(other.value) === target);
    if (!keep) {
      if (lines.some((other) => sized(other) === target)) continue;
      const base = `${family}-${target < 0 ? 'n' : ''}${Math.abs(target)}`;
      let name = base;
      for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
      taken.add(name);
      keep = { id: `${family}:${target}px`, value: `${target}px`, name, aliases: [], source: 'new', designed: true, from: [], where: [], uses: 0, props: {} };
      added.push(keep);
    }
    if (!groups.has(keep.value)) groups.set(keep.value, { keep: keep.value, values: [keep] });
    groups.get(keep.value).values.push(line);
  }
  if (!groups.size) return null;
  const short = (line) => ({ value: line.value, uses: line.uses, name: line.name, source: line.source, from: line.where.slice(0, 3) });
  const list = [...groups.values()].map((group) => ({ keep: group.keep, values: group.values.map(short) }));
  const moved = list.flatMap((group) => group.values.slice(1));
  return { id: `scale:${family}:${mark(moved.map((line) => line.value))}`, rule: DESIGNED[family], groups: list, added, values: moved.length, places: moved.reduce((sum, line) => sum + line.uses, 0) };
}

// How many uses of a token each role has. Only a colour has roles in this version.
export function roleCounts(family, token) {
  const counts = {};
  if (family !== 'colour') return counts;
  for (const [prop, n] of Object.entries(token.props ?? {})) {
    const role = /^(color|class:!?text|fill|stroke)$/.test(prop) ? 'text' : /^(background(-color|-image)?|class:!?bg)$/.test(prop) ? 'surface' : /^(border|outline|class:!?(border|ring|outline|divide))/.test(prop) ? 'border' : null;
    if (role) counts[role] = (counts[role] ?? 0) + n;
  }
  return counts;
}

const ROLE_ORDER = ['text', 'surface', 'border'];
// A keyword that is no colour of its own has no role.
const NO_ROLE = /^(transparent|currentcolor|inherit|initial|unset|none)$/i;
export const roles = (family, token) => (NO_ROLE.test(String(token.value)) ? [] : ROLE_ORDER.filter((role) => roleCounts(family, token)[role]));

// The role that 70 % of the uses or more have, so no one has to be asked.
export function mainRole(family, token) {
  if (NO_ROLE.test(String(token.value))) return null;
  const counts = roleCounts(family, token);
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return ROLE_ORDER.find((role) => counts[role] / total >= 0.7) ?? null;
}
