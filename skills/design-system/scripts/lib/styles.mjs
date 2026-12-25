// Reads style text with patterns, no parser: the declarations of a stylesheet, the literal
// values of one declaration with their family, the variables a file defines, and what a
// Tailwind class sets. A stylesheet whose braces do not close is reported, never guessed.
export const FAMILIES = ['colour', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'spacing', 'radius', 'border-width', 'shadow', 'opacity', 'z-index', 'breakpoint', 'duration', 'easing'];
// The look of an element, as opposed to its place on the page.
export const LOOK_PROPS = /^(color|background(-.*)?|font(-.*)?|border(-.*)?|outline(-.*)?|box-shadow|text-shadow|fill|stroke|text-decoration(-.*)?)$/;
const NAMES_COLOUR = /^(color|background(-color)?|border(-(top|right|bottom|left|inline|block)(-(start|end))?)?(-color)?|outline(-color)?|fill|stroke|text-decoration(-color)?|box-shadow|text-shadow|caret-color|accent-color)$/;
export const STYLE_FILE = /\.(css|scss|less)$/;

const UNIT = 'px|rem|em|vh|vw|vmin|vmax|ch|pt|ex';
const LENGTH = new RegExp(`(?<![\\w$@.#-])(-?(?:\\d+\\.?\\d*|\\.\\d+))(${UNIT})(?![\\w-])`, 'g');
const TIME = /(?<![\w$@.#-])(\d+\.?\d*|\.\d+)(ms|s)(?![\w-])/g;
// Not global: `test` on a global pattern moves its start, and matchAll copies that start.
const HAS_LENGTH = new RegExp(LENGTH.source);
const HAS_TIME = new RegExp(TIME.source);
const NAMED = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', gray: '#808080', grey: '#808080', silver: '#c0c0c0', navy: '#000080', teal: '#008080', maroon: '#800000', olive: '#808000', lime: '#00ff00', aqua: '#00ffff', cyan: '#00ffff', magenta: '#ff00ff', brown: '#a52a2a', gold: '#ffd700', lightgray: '#d3d3d3', lightgrey: '#d3d3d3', darkgray: '#a9a9a9', darkgrey: '#a9a9a9', whitesmoke: '#f5f5f5' };

// The start of each line of the last text asked about: a large stylesheet asks once for each row.
let indexed = { text: null, starts: [] };
function lineAt(text, index) {
  if (indexed.text !== text) {
    const starts = [0];
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
    indexed = { text, starts };
  }
  let low = 0;
  let high = indexed.starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (indexed.starts[middle] <= index) low = middle; else high = middle - 1;
  }
  return low + 1;
}

// Comments become spaces, so each index and each line stays where it was.
function withoutComments(body, lineComments) {
  let out = '';
  for (let i = 0; i < body.length;) {
    const c = body[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < body.length && body[j] !== c && body[j] !== '\n') j += body[j] === '\\' ? 2 : 1;
      out += body.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && body[i + 1] === '*') {
      const end = body.indexOf('*/', i + 2);
      const stop = end === -1 ? body.length : end + 2;
      out += body.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (lineComments && c === '/' && body[i + 1] === '/' && body[i - 1] !== ':' && body[i - 1] !== '(') {
      const end = body.indexOf('\n', i);
      const stop = end === -1 ? body.length : end;
      out += ' '.repeat(stop - i);
      i = stop;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

// inline: the text of a style attribute, where a declaration is not inside braces.
function walk(text, inline) {
  const found = [];
  let depth = 0;
  let paren = 0;
  let start = -1;
  let broken = false;
  // The rule that holds a declaration, so that declarations of one rule can be read together.
  const open = [];
  let rules = 0;
  const emit = (end) => {
    const declaration = (depth > 0 || inline) && text.slice(start, end).match(/^(-?[a-zA-Z][\w-]*)\s*:\s*([\s\S]+)$/);
    if (declaration) found.push({ prop: declaration[1].toLowerCase(), value: declaration[2].trim().replace(/\s+/g, ' '), index: start, block: open.at(-1)?.id ?? 0, head: open.at(-1)?.head ?? '' });
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") {
      if (start < 0) start = i;
      i++;
      while (i < text.length && text[i] !== c && text[i] !== '\n') i += text[i] === '\\' ? 2 : 1;
    } else if (c === '#' && text[i + 1] === '{') {
      if (start < 0) start = i;
      const end = text.indexOf('}', i);
      i = end === -1 ? text.length : end;
    } else if (c === '(') {
      if (start < 0) start = i;
      paren++;
    } else if (c === ')') {
      paren = Math.max(0, paren - 1);
    } else if (paren > 0) {
      continue;
    } else if (c === '{') {
      open.push({ id: ++rules, head: start < 0 ? '' : text.slice(start, i).trim().replace(/\s+/g, ' ') });
      depth++;
      start = -1;
    } else if (c === ';' || c === '}') {
      if (start >= 0) emit(i);
      start = -1;
      if (c === '}') open.pop();
      if (c === '}' && --depth < 0) { broken = true; depth = 0; }
    } else if (start < 0 && !/\s/.test(c)) {
      start = i;
    }
  }
  if (start >= 0 && inline) emit(text.length);
  return { found, broken: broken || depth !== 0 || paren !== 0 };
}

// Style text inside a file that is not a stylesheet: <style> blocks and Angular `styles`.
function blocks(body) {
  return [...body.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g), ...body.matchAll(/\bstyles\s*:\s*\[?\s*`([\s\S]*?)`/g)]
    .map((m) => [m.index + m[0].indexOf(m[1]), m[1]]);
}

const parts = (file, body) => (STYLE_FILE.test(file) ? [[0, body]] : blocks(body));

export function declarations(file, body) {
  const rows = [];
  let notRead = false;
  for (const [offset, part] of parts(file, body)) {
    const { found, broken } = walk(withoutComments(part, !file.endsWith('.css')), false);
    notRead ||= broken;
    for (const { prop, value, index, block, head } of found) rows.push({ prop, value, line: lineAt(body, offset + index), block: `${offset}:${block}`, head });
  }
  return { rows, notRead };
}

export const inlineDeclarations = (text) => walk(text, true).found.map(({ prop, value }) => ({ prop, value }));

const UNITLESS = /^(z-index|font-weight|line-height|opacity|flex(-grow|-shrink)?|order)$/;

// The declarations of a JSX style object: `{ padding: 13, color: '#333' }`. A value that is not a number or a quoted text is not read.
export function objectDeclarations(text) {
  const found = [];
  for (const m of text.replace(/^\s*\{|\}\s*$/g, '').matchAll(/(?:^|,)\s*['"]?([A-Za-z-]+)['"]?\s*:\s*(?:(-?\d*\.?\d+)|'([^']*)'|"([^"]*)"|`([^`$]*)`)\s*(?=,|$)/g)) {
    const prop = m[1].replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    found.push({ prop, value: m[2] === undefined ? m[3] ?? m[4] ?? m[5] : UNITLESS.test(prop) || Number(m[2]) === 0 ? m[2] : `${m[2]}px` });
  }
  return found;
}

export function breakpoints(file, body) {
  const found = [];
  for (const [offset, part] of parts(file, body)) {
    for (const media of withoutComments(part, !file.endsWith('.css')).matchAll(/@media[^{;]*/g)) {
      for (const length of media[0].matchAll(LENGTH)) found.push({ value: length[0], line: lineAt(body, offset + media.index) });
    }
  }
  return found;
}

export function variables(file, body) {
  const found = [];
  const kinds = [['css', /(?<=^|[;{}])\s*(--[\w-]+)\s*:\s*([^;{}]+?)\s*(?=;|\}|$)/g], ['scss', /(?<=^|[;{}])\s*(\$[\w-]+)\s*:\s*([^;{}]+?)\s*(?:!default\s*)?;/g]];
  if (file.endsWith('.less')) kinds.push(['less', /(?<=^|[;{}])\s*(@[\w-]+)\s*:\s*([^;{}]+?)\s*;/g]);
  for (const [offset, part] of parts(file, body)) {
    const text = withoutComments(part, !file.endsWith('.css'));
    for (const [kind, pattern] of kinds) {
      for (const m of text.matchAll(pattern)) found.push({ name: m[1], kind, value: m[2], line: lineAt(body, offset + m.index + m[0].indexOf(m[1])), at: offset + m.index });
    }
  }
  return found.sort((a, b) => a.at - b.at).map(({ at, ...rest }) => rest);
}

export const hasToken = (value) => /var\(\s*--|\$[\w-]+|\btheme\(|(?<![\w-])@[a-zA-Z][\w-]*/.test(value);

// What is left is what the author typed as a value: no token, no text, no interpolation.
function typed(value) {
  let text = value.replace(/"[^"]*"|'[^']*'/g, ' ').replace(/#\{[^}]*\}[\w%]*/g, ' ');
  for (let before = ''; before !== text;) {
    before = text;
    text = text.replace(/(?<![\w-])(var|theme|url|env|map-get|map\.get)\([^()]*\)/g, ' ');
  }
  return text.replace(/[$@][\w-]+/g, ' ');
}

const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const channel = (text, scale) => (text.endsWith('%') ? (parseFloat(text) / 100) * scale : parseFloat(text));

function functionColour(name, inside) {
  const args = inside.trim().split(/[\s,/]+/).filter(Boolean);
  if (args.length < 3 || args.some((a) => Number.isNaN(parseFloat(a)))) return null;
  let rgb;
  if (name.startsWith('rgb')) rgb = args.slice(0, 3).map((a) => channel(a, 255));
  else {
    const h = ((parseFloat(args[0]) % 360) + 360) % 360;
    const s = parseFloat(args[1]) / 100;
    const l = parseFloat(args[2]) / 100;
    const f = (n) => { const k = (n + h / 30) % 12; return (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255; };
    rgb = [f(0), f(8), f(4)];
  }
  const alpha = args[3] === undefined ? 1 : channel(args[3], 1);
  return `#${rgb.map(hex2).join('')}${alpha < 1 ? hex2(alpha * 255) : ''}`;
}

// Each colour as #rrggbb or #rrggbbaa in lower case.
function colours(prop, text) {
  const found = [];
  for (const m of text.matchAll(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g)) {
    const digits = m[1].toLowerCase();
    found.push(`#${digits.length <= 4 ? [...digits].map((d) => d + d).join('') : digits}`);
  }
  for (const m of text.matchAll(/\b(rgba?|hsla?)\(([^()]*)\)/g)) {
    const colour = functionColour(m[1], m[2]);
    if (colour) found.push(colour);
  }
  // A colour name is a colour only where a colour can be: `Arial Black` is a font.
  if (prop === '' ? NAMED[text.trim().toLowerCase()] : NAMES_COLOUR.test(prop)) {
    for (const word of text.replace(/\b(rgba?|hsla?)\([^()]*\)/g, ' ').toLowerCase().split(/[\s,/()]+/)) if (NAMED[word]) found.push(NAMED[word]);
  }
  return found;
}

export function familyOf(prop) {
  if (['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'opacity', 'z-index'].includes(prop)) return prop;
  if (/^(border|outline)(-(top|right|bottom|left|inline|block)(-(start|end))?)?(-width)?$/.test(prop)) return 'border-width';
  if (/^(transition|animation)-timing-function$/.test(prop)) return 'easing';
  if (/^(margin|padding|inset)(-.*)?$|^(gap|row-gap|column-gap|top|right|bottom|left)$/.test(prop)) return 'spacing';
  if (/^border(-(top|bottom|start|end)-(left|right|start|end))?-radius$/.test(prop)) return 'radius';
  if (prop === 'box-shadow' || prop === 'text-shadow') return 'shadow';
  if (/^(transition|animation)(-.*)?$/.test(prop)) return 'duration';
  return null;
}

// A curve that someone typed. The keywords (ease, linear) are names already.
const curves = (text) => [...text.matchAll(/\b(cubic-bezier|steps)\(([^()]*)\)/g)].map((m) => `${m[1]}(${m[2].replace(/\s+/g, '')})`);
// The stack of a font-family as one value: no quotes, lower case.
const stack = (value) => value.replace(/\s*!important\s*$/, '').split(',').map((name) => name.trim().replace(/^['"]|['"]$/g, '').toLowerCase()).filter(Boolean).join(', ');

const nonZero = (list) => list.filter((m) => parseFloat(m[1]) !== 0).map((m) => m[0]);

function ofFamily(family, text) {
  const whole = text.trim();
  if (['spacing', 'radius', 'font-size', 'letter-spacing', 'border-width'].includes(family)) return nonZero([...text.matchAll(LENGTH)]);
  if (family === 'easing') return curves(text);
  if (family === 'opacity') {
    const part = /^\d*\.?\d+%$/.test(whole) ? parseFloat(whole) / 100 : /^\d*\.?\d+$/.test(whole) ? Number(whole) : null;
    return part !== null && part > 0 && part < 1 ? [String(Number(part.toFixed(2)))] : [];
  }
  if (family === 'line-height') return /^\d*\.?\d+$/.test(whole) && parseFloat(whole) !== 0 ? [whole] : nonZero([...text.matchAll(LENGTH)]);
  if (family === 'font-weight') return /^\d{3}$/.test(whole) ? [whole] : [];
  if (family === 'z-index') return /^-?\d+$/.test(whole) && Number(whole) !== 0 ? [whole] : [];
  if (family === 'duration') return nonZero([...text.matchAll(TIME)]);
  if (family === 'shadow') return nonZero([...text.matchAll(LENGTH)]).length ? [whole.replace(/\s+/g, ' ')] : [];
  return [];
}

export function literals(prop, value) {
  const family = familyOf(prop);
  // The names of a font are quoted text, which `typed` takes away.
  if (family === 'font-family') return hasToken(value) || /^(inherit|initial|unset|revert)\b/.test(value.trim()) || !stack(value) ? [] : [{ family, value: stack(value) }];
  const found = colours(prop, typed(value)).map((colour) => ({ family: 'colour', value: colour }));
  if (family === 'duration') for (const curve of curves(typed(value))) found.push({ family: 'easing', value: curve });
  if (family === 'shadow') return [...found, ...ofFamily(family, value.replace(/\s*!important\s*$/, '')).filter(() => typed(value).trim() !== '' && !hasToken(value)).map((v) => ({ family, value: v }))];
  if (family) for (const v of ofFamily(family, typed(value).replace(/\s*!important\s*$/, ''))) found.push({ family, value: v });
  return found;
}

// The family of a variable, from its value and then from its name.
export function familyOfVariable(name, value) {
  const text = typed(value);
  const lower = name.toLowerCase();
  if (/font-?family|typeface|font-(sans|serif|mono|body|heading|display|base|primary|secondary)$/.test(lower) && !HAS_LENGTH.test(text) && !/^\s*\d/.test(text)) return 'font-family';
  if (colours('', text).length && !/\d(px|rem|em)\b/.test(text)) return 'colour';
  if (/shadow|elevation/.test(lower)) return 'shadow';
  if (colours('', text).length) return 'colour';
  if (curves(text).length || /(^|-)eas(e|ing)(-|$)|bezier/.test(lower)) return 'easing';
  if (/duration|transition|motion|speed|delay/.test(lower) || (HAS_TIME.test(text) && !HAS_LENGTH.test(text))) return 'duration';
  if (/radius|rounded/.test(lower)) return 'radius';
  if (/font-?size|text-?size|(^|-)fs-|font-(xs|sm|md|lg|xl)/.test(lower)) return 'font-size';
  if (/weight/.test(lower)) return 'font-weight';
  if (/letter-?spacing|tracking/.test(lower)) return 'letter-spacing';
  if (/(border|outline|stroke)-?width/.test(lower)) return 'border-width';
  if (/opacity|alpha/.test(lower) && /^\s*(\d*\.?\d+%?)\s*$/.test(text)) return 'opacity';
  if (/line-?height|leading/.test(lower)) return 'line-height';
  if (/z-?index|(^|-)z-|layer/.test(lower)) return 'z-index';
  if (/breakpoint|screen|(^|-)bp-/.test(lower)) return 'breakpoint';
  if (HAS_LENGTH.test(text)) return 'spacing';
  return null;
}

const SPACING = /^-?(p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y|top|right|bottom|left|start|end)$/;
const COLOUR_PREFIX = /^(bg|text|border|border-[xytrblse]|ring|ring-offset|outline|decoration|fill|stroke|from|via|to|divide|shadow|accent|caret|placeholder)$/;
const TEXT_SIZE = /^(xs|sm|base|lg|[2-9]?xl)$/;
const NOT_COLOUR = /^(left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|fixed|local|scroll|repeat|no-repeat|cover|contain|auto|none|top|bottom|solid|dashed|dotted|double|hidden|collapse|separate|inherit|current|transparent|\d+|x|y|[trblse]|[xytrblse]-\d+|(clip|origin|repeat|gradient|blend|opacity|offset|inset)-.*)$/;
const LOOK_FAMILIES = new Set(['colour', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'radius', 'border-width', 'shadow', 'opacity']);

// What one Tailwind class sets. raw: an arbitrary value in brackets, which no theme holds.
export function tailwind(className) {
  const name = className.split(':').pop().replace(/^!/, '');
  const arbitrary = name.match(/^(-?[a-z][a-z-]*?)-\[(.+)\]$/);
  const scale = arbitrary ? null : name.match(/^(-?[a-z]+(?:-[xytrblse])?)(?:-(.+))?$/);
  const prefix = (arbitrary ?? scale)?.[1];
  if (!prefix) return [];
  const value = arbitrary ? arbitrary[2].replace(/_/g, ' ') : scale[2] ?? '';
  const colourish = /^(#|rgb|hsl)/.test(value);
  let family = null;
  if (SPACING.test(prefix)) family = arbitrary || value !== '' ? 'spacing' : null;
  else if (prefix === 'text') family = arbitrary ? (colourish ? 'colour' : 'font-size') : TEXT_SIZE.test(value) ? 'font-size' : value === '' || NOT_COLOUR.test(value) ? null : 'colour';
  else if (/^rounded(-[trblse]{1,2})?$/.test(prefix)) family = 'radius';
  else if (prefix === 'shadow') family = arbitrary && colourish ? 'colour' : 'shadow';
  else if (prefix === 'z') family = 'z-index';
  else if (prefix === 'leading') family = 'line-height';
  else if (prefix === 'font') family = /^(thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\d{3})$/.test(value) ? 'font-weight' : value ? 'font-family' : null;
  else if (prefix === 'tracking') family = 'letter-spacing';
  else if (prefix === 'opacity') family = 'opacity';
  else if (prefix === 'ease') family = 'easing';
  else if (/^border(-[xytrblse])?$/.test(prefix) && (value === '' || /^\d+$/.test(value) || (arbitrary && /^\d*\.?\d+[a-z]+$/.test(value)))) family = 'border-width';
  else if (prefix === 'duration' || prefix === 'delay') family = 'duration';
  else if (COLOUR_PREFIX.test(prefix)) family = arbitrary ? (colourish ? 'colour' : null) : value === '' || NOT_COLOUR.test(value) ? null : 'colour';
  if (!family) return [];
  return [{ family, value, look: LOOK_FAMILIES.has(family), raw: Boolean(arbitrary) }];
}
