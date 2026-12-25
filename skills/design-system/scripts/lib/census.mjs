// The difference of two rows of capture.jsonl of ui-audit: the looks of the controls and the
// kinds of geometry finding. The count of controls, their source and the selector of a finding
// are not compared: they change with the records of the instance and with the component that draws a control.
// A merge of the proposal explains a change only of a part of a look that its value was used with.
import { px } from './scales.mjs';
import { literals } from './styles.mjs';

const CONTROL = ['background', 'color', 'border-color', 'radius', 'font-size', 'font-weight', 'height'];
const CONTROL_STYLE = ['background', 'color', 'border-color', 'radius', 'font-size', 'font-weight'];
// The parts of `look` in censusScript of ui-audit, in its order.
const PARTS = {
  heading: ['tag', 'font-size', 'font-weight', 'color'],
  dialog: ['width', 'radius', 'background'],
  link: ['color', 'font-weight', 'underline'],
  table: ['background', 'color', 'font-size', 'font-weight'],
  check: CONTROL,
  field: CONTROL,
  select: CONTROL,
  tab: CONTROL,
  button: CONTROL,
};
const COMPARED_ON_A_SHARED_INSTANCE = {
  heading: ['tag', 'font-size', 'font-weight', 'color'],
  dialog: ['radius', 'background'],
  link: ['color', 'font-weight', 'underline'],
  table: ['background', 'color', 'font-size', 'font-weight'],
  check: CONTROL,
  field: CONTROL,
  select: CONTROL,
  tab: CONTROL_STYLE,
  button: CONTROL_STYLE,
};
// With `sizing` in the census, a size is compared on a shared instance when the stylesheet fixes it on the two sides.
const SIZES = ['width', 'height'];
const FOLLOWS = '*';
const FAMILY = { background: 'colour', color: 'colour', 'border-color': 'colour', radius: 'radius', 'font-size': 'font-size', 'font-weight': 'font-weight' };
// The CSS properties and the class prefixes that set each part of a look that a merge can change.
const LOOK_PROPS = {
  background: /^(background(-color)?|class:!?bg)$/,
  color: /^(color|class:!?text)$/,
  // The census reads the colour of the top border.
  'border-color': /^(border(-(top|block|block-start))?(-color)?|class:!?border(-[ty])?)$/,
  radius: /^(border(-[a-z]+-[a-z]+)?-radius|class:!?rounded(-[a-z]+)?)$/,
  'font-size': /^(font(-size)?|class:!?text)$/,
  'font-weight': /^(font(-weight)?|class:!?font)$/,
};
const WEIGHT = { normal: '400', bold: '700' };
const NOT_CAPTURED = { WALK: () => 'the capture does not walk a state', SKIPPED: () => 'the capture does not write on a shared instance', UNREACHED: (row) => `the baseline did not reach the state: ${row.reason ?? 'no reason'}` };

export const keyOf = (row) => `${row.instance ?? 'none'}/${row.screen}/${row.state}/${row.role}/${row.width}`;

export function looks(row) {
  const found = new Map();
  for (const item of row.census ?? []) found.set(item.type, (found.get(item.type) ?? new Set()).add(item.sig));
  return found;
}

// props: the `props` of a value in values.json. The parts of a look that a merge of the value can change.
export const lookKeys = (family, props) => Object.keys(LOOK_PROPS).filter((key) => FAMILY[key] === family && Object.keys(props ?? {}).some((prop) => LOOK_PROPS[key].test(prop))).sort();

export const noProps = (merges) => merges.some((merge) => merge.values.some((line) => !Array.isArray(line.props)));

const hasSize = (type) => PARTS[type]?.some((key) => SIZES.includes(key));
const hasSizing = (row) => (row.census ?? []).every((item) => !hasSize(item.type) || item.sizing);

// A size of a look is fixed only when each control with the look has it fixed.
function fixedSizes(row) {
  const found = new Map();
  for (const item of row.census ?? []) found.set(`${item.type} ${item.sig}`, [...(found.get(`${item.type} ${item.sig}`) ?? []), item.sizing]);
  return (type, sig, key) => found.get(`${type} ${sig}`).every((sizing) => sizing?.[key] === 'fixed');
}

// The looks of each type as lists of [key, value], with only the parts that are compared.
// mode: `all`, `table` for a shared instance with no sizing in the census, `sized` for one with it.
function comparedLooks(row, mode) {
  const found = new Map();
  const fixed = fixedSizes(row);
  for (const [type, sigs] of looks(row)) {
    const keys = PARTS[type];
    const compared = mode === 'table' ? COMPARED_ON_A_SHARED_INSTANCE[type] : keys;
    const parts = (sig) => {
      const values = sig.split('|');
      if (!keys || values.length !== keys.length) return [['look', sig]];
      return values.map((value, i) => [keys[i], mode === 'sized' && SIZES.includes(keys[i]) && !fixed(type, sig, keys[i]) ? FOLLOWS : value]).filter(([key]) => compared.includes(key));
    };
    found.set(type, new Map([...sigs].map(parts).map((list) => [list.map(([, value]) => value).join('|'), list])));
  }
  return found;
}

function norm(family, value) {
  const text = String(value).trim().toLowerCase();
  if (family === 'colour') return literals('color', text)[0]?.value ?? text;
  if (family === 'font-weight') return WEIGHT[text] ?? text;
  return px(text) === null ? text : `${Math.round(px(text))}px`;
}

// A part of a look as a value that a merge of the proposal can name; null for a part that is not a token value.
function valueOf(key, part) {
  if (!FAMILY[key] || part === 'none') return null;
  return norm(FAMILY[key], key === 'radius' ? `${part.slice(1)}px` : part);
}

function mergeOf(key, was, now, merges) {
  const [from, to] = [valueOf(key, was), valueOf(key, now)];
  if (!from || !to) return null;
  const same = (value, other) => norm(FAMILY[key], value) === other;
  return merges.find((merge) => merge.family === FAMILY[key] && same(merge.into, to) && merge.values.some((line) => same(line.value, from) && line.props?.includes(key))) ?? null;
}

// A border with no colour of its own has the colour of the text, so the merge of the text colour explains it.
function mergesOf(pairs, merges) {
  const found = pairs.map((pair) => mergeOf(pair.key, pair.was, pair.now, merges));
  const text = pairs.findIndex((pair) => pair.key === 'color');
  const follows = (pair) => pair.key === 'border-color' && text >= 0 && pair.was === pairs[text].was && pair.now === pairs[text].now;
  return pairs.map((pair, i) => found[i] ?? (follows(pair) ? found[text] : null));
}

const pairsOf = (old, parts) => parts.map(([key, now], i) => ({ key, was: old[i][1], now })).filter((pair) => pair.was !== pair.now && ![pair.was, pair.now].includes(FOLLOWS));

// The old look that needs the fewest changes that no merge explains, then the fewest changes.
function nearest(parts, olds, merges) {
  const rank = (old) => {
    const pairs = pairsOf(old, parts);
    return [mergesOf(pairs, merges).filter((merge) => !merge).length, pairs.length, old.map(([, value]) => value).join('|')];
  };
  const order = (a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : 1);
  return olds.filter((old) => old.length === parts.length).map((old) => ({ old, rank: rank(old) })).sort((a, b) => order(a.rank, b.rank))[0]?.old ?? null;
}

// A merge explains a new look only from an old look that is gone: a look that stays is not the "was" of another control.
function lookChanges(before, after, merges, shared) {
  const mode = !shared ? 'all' : hasSizing(before) && hasSizing(after) ? 'sized' : 'table';
  const [old, now] = [comparedLooks(before, mode), comparedLooks(after, mode)];
  const changes = new Map();
  const add = (change) => changes.set(JSON.stringify(change), change);
  for (const type of old.keys()) if (!now.has(type)) add({ type: 'gone', was: type, now: null });
  for (const [type, sigs] of now) {
    const known = old.get(type);
    const gone = known ? [...known].filter(([sig]) => !sigs.has(sig)).map(([, parts]) => parts) : [];
    for (const sig of [...sigs.keys()].filter((one) => !known?.has(one)).sort()) {
      const from = nearest(sigs.get(sig), gone, merges);
      const shown = from ?? (known ? nearest(sigs.get(sig), [...known.values()], []) : null);
      if (!shown) add({ type, was: null, now: sig });
      else {
        const pairs = pairsOf(shown, sigs.get(sig));
        const by = mergesOf(pairs, from ? merges : []);
        pairs.forEach((pair, i) => add({ type, was: pair.was, now: pair.now, ...(by[i] ? { explainedBy: by[i].id } : {}) }));
      }
    }
  }
  return [...changes.values()];
}

// A control under 32 px is the same control on each record, so its size is a part of the kind.
const kindOf = (finding) => (finding.rule === 'small-hit-area' ? `${finding.rule} ${finding.measured}` : `${finding.rule} ${finding.threshold}`);

const heightOf = (finding) => finding.sentence?.match(/x([\d.]+)px/)?.[1];
// The kind of a finding on a shared instance; null for a finding that follows the text or the records.
const SHARED_KIND = {
  'row-crowding': kindOf,
  'copy-flush-under-list': kindOf,
  // The other threshold is a count of the lines of the note.
  'note-in-row-weight': (finding) => (finding.threshold === 0.15 ? kindOf(finding) : null),
  // The width of a control follows its label, so only a height that is too small is a kind.
  'small-hit-area': (finding) => (heightOf(finding) === undefined ? kindOf(finding) : Number(heightOf(finding)) < finding.threshold - 0.05 ? `${finding.rule} height ${heightOf(finding)}` : null),
};

function geometryChanges(before, after, shared) {
  const kind = (finding) => (shared ? SHARED_KIND[finding.rule]?.(finding) ?? null : kindOf(finding));
  const compared = (list) => (list ?? []).filter((finding) => kind(finding) !== null);
  const known = new Set(compared(before.geometry).map(kind));
  const first = new Map();
  for (const finding of compared(after.geometry)) if (!known.has(kind(finding)) && !first.has(kind(finding))) first.set(kind(finding), finding);
  return [...first.values()].map((finding) => ({ type: 'geometry', was: null, now: `${finding.rule} at ${finding.selector}: ${finding.sentence}` }));
}

export function lineOf(change) {
  if (change.type === 'gone') return `the type ${change.was} is gone — if the list is empty now, capture again with records`;
  if (change.type === 'census') return 'the capture has no census of the state';
  return `${change.type}: ${change.was ?? 'none'} → ${change.now}${change.explainedBy ? ` (merge ${change.explainedBy})` : ''}`;
}

export function difference(before, after, merges = [], { shared = false } = {}) {
  const none = (status, reason) => ({ status, reason, changes: [] });
  if (!before) return none('not-compared', 'the baseline has no row of the state');
  if (before.status !== 'ok') return none('not-compared', (NOT_CAPTURED[before.status] ?? NOT_CAPTURED.UNREACHED)(before));
  if (!after) return none('unreached', 'this capture has no row of the state');
  if (after.status !== 'ok') return none('unreached', after.status === 'UNREACHED' ? after.reason ?? 'no reason' : `the state is ${after.status} now`);
  if (!Array.isArray(before.census)) return none('not-compared', 'the baseline has no census of the state');
  if (!Array.isArray(after.census)) return { status: 'changed', changes: [{ type: 'census', was: null, now: null }] };
  const changes = [...lookChanges(before, after, merges, shared), ...geometryChanges(before, after, shared)];
  return { status: !changes.length ? 'same' : changes.every((change) => change.explainedBy) ? 'explained' : 'changed', changes };
}
