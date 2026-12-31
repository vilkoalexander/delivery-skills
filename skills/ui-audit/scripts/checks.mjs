import { FOCUS_LOOK, overflowScript, pathScript } from '../../delivery-pipeline/scripts/lib/ui/page-scripts.mjs';

export { overflowScript, pathScript };
// Pure checks for capture.mjs; no browser import so node --test can run them.

const FILE_EXT = /\.(ts|js|mjs|html|css|scss|json|png|jpe?g|svg|gif|webp|md|txt|pdf)$/i;

export const rawKeys = (texts, patterns) => {
  const regexes = patterns.map((pattern) => new RegExp(pattern));
  const isKey = (t) =>
    !/\s/.test(t) && /[A-Za-z]{2}/.test(t) && !/@|:\/\//.test(t) && !FILE_EXT.test(t) && regexes.some((re) => re.test(t));
  return [...new Set(texts.map((text) => text.trim()).filter(isKey))];
};

// Text that stands in for copy or for a value that was never filled.
const STAND_IN = [/\blorem ipsum\b/i, /^(TBD|TODO|FIXME|XXX)(:|$)/, /\{\{[^{}]*\}\}/, /^\{\w+\}$/, /^\[[a-z][a-z _-]*\]$/i, /\[object Object\]/, /^(undefined|null|NaN)$/];
export const standIns = (texts) => [...new Set(texts.map((text) => text.trim()).filter((text) => text.length <= 200 && STAND_IN.some((re) => re.test(text))))];

export const snapshotScript = `
  const css = [];
  for (const sheet of document.styleSheets) {
    try { css.push([...sheet.cssRules].map((rule) => rule.cssText).join('\\n')); } catch { /* a sheet of another origin */ }
  }
  const copy = document.documentElement.cloneNode(true);
  for (const el of copy.querySelectorAll('script, noscript, iframe, style, link[rel="stylesheet"]')) el.remove();
  // The copy holds what the screenshot shows, and no more: no value that is not on the screen, no handler, no signed address.
  for (const el of copy.querySelectorAll('input[type="hidden"], meta[name], meta[http-equiv], template')) el.remove();
  for (const el of copy.querySelectorAll('input[type="password"]')) el.removeAttribute('value');
  const bare = (address) => address.split(/[?#]/)[0];
  for (const el of copy.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      if (/^on/i.test(attr.name) || attr.name === 'nonce' || attr.name === 'srcdoc') el.removeAttribute(attr.name);
      else if (['href', 'src', 'action', 'formaction', 'poster', 'data'].includes(attr.name)) el.setAttribute(attr.name, /^\\s*javascript:/i.test(attr.value) ? '#' : /^data:/i.test(attr.value) ? attr.value : bare(attr.value));
      else if (attr.name === 'srcset') el.removeAttribute(attr.name);
    }
  }
  const base = document.createElement('base');
  base.href = location.origin + location.pathname;
  const style = document.createElement('style');
  style.textContent = css.join('\\n');
  copy.querySelector('head').prepend(base, style);
  return '<!DOCTYPE html>' + copy.outerHTML;
`;

export const stylesScript = `
  const BUTTONS = 'button, a[mat-button], a[mat-raised-button], a[mat-flat-button], a[mat-stroked-button], input[type=submit]';
  const ICONS = 'mat-icon, .material-icons, [class*=icon]';
  const label = (el) => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll(ICONS).forEach((icon) => icon.remove());
    return copy.textContent.trim();
  };
  const shown = (el) => el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) !== false;
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  ctx.canvas.width = ctx.canvas.height = 1;
  const cache = new Map();
  const hex = (css) => {
    if (!cache.has(css)) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      cache.set(css, a < 255 ? null : '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join(''));
    }
    return cache.get(css);
  };
  ${pathScript}
  const radius = (css) => (css.includes('%') ? css : Math.round(parseFloat(css) || 0) + 'px');
  const buttons = [];
  for (const el of document.body.querySelectorAll(BUTTONS)) {
    if (buttons.length >= 50) break;
    if (!shown(el) || el.matches(':disabled, [aria-disabled=true], [mat-icon-button], [mat-fab], [mat-mini-fab]') || el.closest('[role=grid]')) continue;
    if (el.tagName !== 'INPUT' && !label(el)) continue;
    const s = getComputedStyle(el);
    const sig = [hex(s.backgroundColor) ?? 'none', hex(s.color) ?? 'none', radius(s.borderRadius), Math.round(parseFloat(s.fontSize)) + 'px', s.fontWeight, Math.round(el.getBoundingClientRect().height) + 'px'].join('|');
    buttons.push({ sig, selector: path(el) });
  }
  const colors = {};
  const fonts = {};
  for (const el of document.body.querySelectorAll('*')) {
    if (!shown(el)) continue;
    const s = getComputedStyle(el);
    const used = [s.color, s.backgroundColor];
    if (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none') used.push(s.borderTopColor);
    for (const css of used) {
      const value = hex(css);
      if (value) colors[value] = (colors[value] ?? 0) + 1;
    }
    if ([...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())) {
      const key = Math.round(parseFloat(s.fontSize)) + 'px ' + s.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
      fonts[key] = (fonts[key] ?? 0) + 1;
    }
  }
  return { buttons, colors, fonts };
`;

export const CENSUS_TYPES = ['button', 'field', 'select', 'check', 'tab', 'link', 'heading', 'table', 'dialog'];

export const censusScript = `
  const TYPES = [
    ['check', 'input[type=checkbox], input[type=radio], [role=checkbox], [role=radio], [role=switch]'],
    ['field', 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]):not([type=file]):not([type=range]):not([type=color]), textarea'],
    ['select', 'select, [role=combobox], [role=listbox]'],
    ['tab', '[role=tab]'],
    ['button', 'button, [role=button], input[type=submit], input[type=button]'],
    ['link', 'a[href]'],
    ['heading', 'h1, h2, h3, [role=heading]'],
    ['table', 'table, [role=table], [role=grid]'],
    ['dialog', 'dialog[open], [role=dialog], [role=alertdialog]'],
  ];
  const shown = (el) => {
    if (el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false) return false;
    const box = el.getBoundingClientRect();
    return box.width > 1 && box.height > 1;
  };
  const colour = (css) => {
    const m = String(css).match(/rgba?\\(([\\d.]+)[, ]+([\\d.]+)[, ]+([\\d.]+)(?:[,/ ]+([\\d.]+%?))?/);
    if (!m) return 'none';
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return 'none';
    return '#' + [1, 2, 3].map((i) => Math.round(+m[i]).toString(16).padStart(2, '0')).join('');
  };
  const px = (css) => Math.round(parseFloat(css) || 0);
  const SKIP = /^(_ng|ng-|aria-|data-|class$|style$|id$|type$|name$|href$|role$|title$|value$|disabled$|tabindex$|for$|placeholder$)/;
  const source = (el) => {
    for (let at = el, depth = 0; at && at !== document.body && depth < 3; at = at.parentElement, depth++) {
      const tag = at.tagName.toLowerCase();
      if (tag.includes('-')) return tag;
      const directive = [...at.attributes].find((a) => a.name.includes('-') && !SKIP.test(a.name) && a.value === '');
      if (directive) return directive.name;
    }
    return 'raw';
  };
  const look = (type, el) => {
    const s = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    const border = parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none' ? colour(s.borderTopColor) : 'none';
    if (type === 'heading') return [el.tagName.toLowerCase(), px(s.fontSize) + 'px', s.fontWeight, colour(s.color)];
    if (type === 'dialog') return ['w' + Math.round(box.width), 'r' + px(s.borderRadius), colour(s.backgroundColor)];
    if (type === 'link') return [colour(s.color), s.fontWeight, s.textDecorationLine === 'underline' ? 'underline' : 'plain'];
    if (type === 'table') {
      const head = el.querySelector('th, [role=columnheader]');
      const h = head ? getComputedStyle(head) : s;
      return [colour(h.backgroundColor), colour(h.color), px(h.fontSize) + 'px', h.fontWeight];
    }
    return [colour(s.backgroundColor), colour(s.color), border, 'r' + px(s.borderRadius), px(s.fontSize) + 'px', s.fontWeight, 'h' + Math.round(box.height)];
  };
  const SIZED = ['check', 'field', 'select', 'tab', 'button', 'dialog'];
  const LONG = 'Xx '.repeat(80);
  // Whether the box follows its text: the text is taken away, then made long, and the box is measured each time. No style rule is read.
  const sizing = (el) => {
    if (el.matches('input, textarea')) {
      const own = getComputedStyle(el).fieldSizing === 'content' ? 'content' : 'fixed';
      return { width: own, height: own };
    }
    const nodes = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (walker.currentNode.data.trim() && !walker.currentNode.parentElement.closest('textarea, script, style')) nodes.push([walker.currentNode, walker.currentNode.data]);
    const size = () => { const box = el.getBoundingClientRect(); return [box.width, box.height]; };
    const at = [scrollX, scrollY];
    const was = size();
    const sizes = ['', LONG].map((text) => { nodes.forEach(([node], i) => { node.data = i ? '' : text; }); return size(); });
    nodes.forEach(([node, data]) => { node.data = data; });
    if (scrollX !== at[0] || scrollY !== at[1]) scrollTo(at[0], at[1]);
    const follows = (i) => (sizes.some((now) => Math.abs(now[i] - was[i]) > 0.5) ? 'content' : 'fixed');
    return { width: follows(0), height: follows(1) };
  };
  const both = (a, b) => ({ width: a.width === 'fixed' ? b.width : 'content', height: a.height === 'fixed' ? b.height : 'content' });
  const seen = new Set();
  const found = new Map();
  for (const [type, selector] of TYPES) {
    for (const el of document.body.querySelectorAll(selector)) {
      if (seen.has(el) || !shown(el)) continue;
      seen.add(el);
      const item = { type, sig: look(type, el).join('|'), source: source(el) };
      const key = type + ' ' + item.sig + ' ' + item.source;
      const known = found.get(key);
      if (known) known.n++;
      else if (found.size < 200) found.set(key, { ...item, n: 1, text: (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 40) });
      // sizing: fixed when the stylesheet sets the size, content when it follows the text; of the first 3 controls with the look.
      const own = found.get(key);
      if (own && own.n <= 3 && SIZED.includes(type)) own.sizing = own.sizing ? both(own.sizing, sizing(el)) : sizing(el);
    }
  }
  return [...found.values()];
`;

// Derived from the app profile of gstack's design lint (MIT), see NOTICE.md: the list detection and the thresholds.
// undersized-text and heading-rhythm take their thresholds from impeccable (Apache-2.0), see NOTICE.md.
export const GEOMETRY_RULES = ['row-crowding', 'copy-flush-under-list', 'note-in-row-weight', 'small-hit-area', 'text-clipped', 'undersized-text', 'heading-rhythm'];
// Measured by capture.mjs with the Tab key and a forced hover, after the screenshot. The rows join the geometry of the state.
export const INTERACTION_RULES = ['focus-not-visible', 'focus-hidden', 'hover-shift'];

export const geometryScript = `
  ${pathScript}
  const root = [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog]')].filter((d) => d.getBoundingClientRect().width > 1).pop() || document.body;
  const vw = document.documentElement.clientWidth;
  const found = [];
  const perRule = {};
  const add = (rule, el, measured, threshold, sentence) => {
    perRule[rule] = (perRule[rule] ?? 0) + 1;
    if (perRule[rule] <= 10) found.push({ rule, selector: path(el), measured, threshold, sentence, box: boxOf(el) });
  };
  const px = (n) => Math.round(n * 100) / 100;
  const under = (m, t) => m < t - 0.05;
  const shown = (el) => { const s = getComputedStyle(el); return s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity) !== 0; };
  const vis = (el) => { if (!shown(el)) return false; const r = el.getBoundingClientRect(); return r.width >= 1 && r.height >= 1; };
  const CONTROL = 'button, a[href], select, input:not([type=hidden]), textarea, [role=button], [role=menuitem], [role=tab], [role=switch], [role=option], [role=checkbox], [role=radio]';
  const boxKids = (n) => [...n.children].flatMap((k) => (getComputedStyle(k).display === 'contents' ? boxKids(k) : [k]));
  const blockOf = (el, stop) => {
    let e = el;
    while (e !== stop && e.parentElement) { const d = getComputedStyle(e).display; if (d !== 'inline' && d !== 'contents') break; e = e.parentElement; }
    return e;
  };
  const runsOf = (top) => {
    const out = [];
    const go = (n, inControl) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) {
          if (inControl || !c.textContent.trim() || !c.parentElement) continue;
          const el = c.parentElement;
          const range = document.createRange();
          range.selectNodeContents(c);
          const rects = [...range.getClientRects()].filter((q) => q.width > 0 && q.height > 0);
          if (!rects.length) continue;
          const lh = parseFloat(getComputedStyle(el).lineHeight);
          const above = (q) => (Number.isFinite(lh) ? Math.floor((lh - q.height) / 2) : 0);
          const below = (q) => (Number.isFinite(lh) ? lh - q.height - above(q) : 0);
          out.push({ node: c, el, block: blockOf(el, top), rects, top: rects[0].top, bottom: Math.max(...rects.map((q) => q.bottom)), left: rects[0].left,
            lineTop: Math.min(...rects.map((q) => q.top - above(q))), lineBottom: Math.max(...rects.map((q) => q.bottom + below(q))) });
        } else if (c.nodeType === 1) {
          if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(c.tagName) || !shown(c)) continue;
          go(c, inControl || c.matches(CONTROL));
        }
      }
    };
    go(top, top.matches(CONTROL));
    return out;
  };
  const lineCount = (runs) => {
    const mids = runs.flatMap((r) => r.rects.map((q) => q.top + q.height / 2)).sort((a, b) => a - b);
    let n = 0, last = -Infinity;
    for (const t of mids) { if (t - last > 4) n++; last = t; }
    return n;
  };
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  ctx.canvas.width = ctx.canvas.height = 1;
  const rgb = (css) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = 'rgba(0, 0, 0, 0)'; ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0] / 255, d[1] / 255, d[2] / 255, d[3] / 255]; };
  const filled = (s) => rgb(s.backgroundColor)[3] > 0.02 || s.backgroundImage !== 'none' || s.boxShadow !== 'none';
  const edge = (s, side) => parseFloat(s.getPropertyValue('border-' + side + '-width')) > 0 && !/none|hidden/.test(s.getPropertyValue('border-' + side + '-style')) && rgb(s.getPropertyValue('border-' + side + '-color'))[3] > 0.02;
  const surface = (el) => { const s = getComputedStyle(el); return filled(s) || ['top', 'right', 'bottom', 'left'].some((side) => edge(s, side)); };
  const drawn = (el, side) => { const s = getComputedStyle(el); return edge(s, side) ? parseFloat(s.getPropertyValue('border-' + side + '-width')) : filled(s) ? 0 : null; };
  const bgOf = (el) => { for (let n = el; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c[3] >= 0.9) return c; } return [1, 1, 1, 1]; };
  const lightness = (el, stop) => {
    const a = rgb(getComputedStyle(el).color);
    let op = 1;
    for (let n = el; n && n !== stop; n = n.parentElement) op *= parseFloat(getComputedStyle(n).opacity);
    const bg = bgOf(el);
    const lin = [0, 1, 2].map((i) => a[i] * a[3] * op + bg[i] * (1 - a[3] * op)).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const l = Math.cbrt(0.4122214708 * lin[0] + 0.5363325363 * lin[1] + 0.0514459929 * lin[2]);
    const m = Math.cbrt(0.2119034982 * lin[0] + 0.6806995451 * lin[1] + 0.1073969566 * lin[2]);
    const sC = Math.cbrt(0.0883024619 * lin[0] + 0.2817188376 * lin[1] + 0.6299787005 * lin[2]);
    return 0.2104542553 * l + 0.793617785 * m - 0.0040720403 * sC;
  };

  const lists = [];
  const banned = (e) => {
    for (let n = e; n; n = n.parentElement) if (/^(TABLE|THEAD|TBODY|TFOOT|TR|TD|TH|NAV)$/.test(n.tagName) || /^(navigation|grid|table|menu|menubar|listbox|tablist|tree)$/.test(n.getAttribute('role') || '')) return true;
    return false;
  };
  const keyOf = (k) => k.tagName + '|' + (k.getAttribute('class') || '').trim().split(/\\s+/).filter(Boolean).sort().join(' ');
  const walk = (parent) => {
    const kids = boxKids(parent).filter(vis);
    const groups = [];
    for (const k of kids) { const g = groups[groups.length - 1]; if (g && keyOf(g[0]) === keyOf(k)) g.push(k); else groups.push([k]); }
    for (const g of groups) {
      if (g.length < 2 || /^(H[1-6]|P|SECTION|MAIN|HEADER|FOOTER|ASIDE|FORM|FIELDSET)$/.test(g[0].tagName) || banned(g[0])) continue;
      const order = g.map((e) => ({ e, b: e.getBoundingClientRect() })).sort((a, b) => a.b.top - b.b.top);
      const widths = order.map((x) => x.b.width);
      if (Math.max(...widths) > Math.min(...widths) * 1.1) continue;
      if (order.some((x, i) => i > 0 && x.b.top < order[i - 1].b.bottom - 1)) continue;
      if (order.some((x) => !runsOf(x.e).length)) continue;
      const rows = order.map((x) => x.e);
      lists.push({ container: parent, rows, last: rows[rows.length - 1], whole: kids.every((k) => rows.includes(k)) });
    }
    for (const k of kids) walk(k);
  };
  walk(root);

  for (const list of lists) {
    const rows = list.rows;
    const texts = rows.map(runsOf);
    const boxes = rows.map((r) => r.getBoundingClientRect());
    const cb = list.container.getBoundingClientRect();
    const sideBySide = (r) => {
      if (!/flex|grid/.test(getComputedStyle(r).display)) return false;
      const bs = boxKids(r).filter(vis).map((k) => k.getBoundingClientRect());
      return bs.some((a, i) => bs.some((b, j) => j > i && a.top < b.bottom && b.top < a.bottom && (a.right <= b.left || b.right <= a.left)));
    };
    const bounded = surface(list.container) || rows.some(surface) || rows.every(sideBySide);
    const inner = (i, side) => {
      const own = drawn(rows[i], side);
      if (own != null) return side === 'top' ? boxes[i].top + own : boxes[i].bottom - own;
      const j = side === 'top' ? i - 1 : i + 1;
      if (rows[j] && drawn(rows[j], side === 'top' ? 'bottom' : 'top') != null) return side === 'top' ? boxes[j].bottom : boxes[j].top;
      const c = !rows[j] && list.whole ? drawn(list.container, side) : null;
      return c == null ? null : side === 'top' ? cb.top + c : cb.bottom - c;
    };
    if (bounded) rows.forEach((row, i) => {
      const runs = texts[i];
      if (!runs.length) return;
      const lines = lineCount(runs);
      if (lines >= 2) {
        const topEdge = inner(i, 'top'), bottomEdge = inner(i, 'bottom');
        const top = topEdge == null ? Infinity : Math.min(...runs.map((r) => r.lineTop)) - topEdge;
        const bottom = bottomEdge == null ? Infinity : bottomEdge - Math.max(...runs.map((r) => r.lineBottom));
        const next = texts[i + 1];
        const gap = px(next && next.length ? Math.min(...next.map((r) => r.lineTop)) - Math.max(...runs.map((r) => r.lineBottom)) : Infinity);
        const tight = px(Math.min(top, bottom));
        if (under(tight, 8)) add('row-crowding', row, tight, 8, 'a ' + lines + '-line row leaves ' + tight + 'px between its text and its ' + (top <= bottom ? 'top' : 'bottom') + ' edge (under 8px)');
        else if (under(gap, 16)) add('row-crowding', row, gap, 16, 'a ' + lines + '-line row leaves ' + gap + 'px between its last line and the text of the next row (under 16px)');
      }
      const first = Math.min(...runs.map((r) => r.top));
      const name = runs.filter((r) => r.top <= first + 1).sort((a, b) => a.left - b.left)[0];
      const blocks = new Map();
      for (const r of runs) if (r.block !== name.block) blocks.set(r.block, [...(blocks.get(r.block) || []), r]);
      for (const [block, own] of blocks) {
        if (Math.min(...own.map((r) => r.top)) < name.bottom - 1) continue;
        let callout = false;
        for (let e = block; e && e !== row; e = e.parentElement) if (surface(e)) { callout = true; break; }
        const ICON = 'svg, img, [aria-hidden="true"]';
        const iconed = !!block.querySelector(ICON) || [block.previousElementSibling, block.nextElementSibling].some((s) => !!s && vis(s) && (s.matches(ICON) || (!s.textContent.trim() && !!s.querySelector('svg, img'))));
        if (callout || iconed) continue;
        const dl = Math.abs(lightness(own[0].el, row) - lightness(name.el, row));
        const ratio = parseFloat(getComputedStyle(own[0].el).fontSize) / parseFloat(getComputedStyle(name.el).fontSize);
        const noteLines = lineCount(own);
        if (dl < 0.15 && ratio >= 0.9) add('note-in-row-weight', block, px(dl), 0.15, 'a note in a row reads at the weight of the name: lightness ' + dl.toFixed(3) + ' from it (under 0.15) at ' + ratio.toFixed(2) + ' of its size');
        else if (vw >= 1200 && noteLines >= 3) add('note-in-row-weight', block, noteLines, 3, 'a note in a row runs ' + noteLines + ' lines at ' + vw + 'px (3 or more)');
      }
    });

    const HEADING = (e) => /^H[1-6]$/.test(e.tagName) || e.getAttribute('role') === 'heading';
    let from = list.whole ? list.container : list.last;
    after: for (let depth = 0; depth < 3 && from !== root; depth++) {
      let parent = from.parentElement;
      while (parent && getComputedStyle(parent).display === 'contents' && parent !== root) parent = parent.parentElement;
      if (!parent) break;
      const sibs = boxKids(parent);
      for (const s of sibs.slice(sibs.indexOf(from) + 1)) {
        if (!vis(s)) continue;
        if (HEADING(s)) break after;
        const runs = runsOf(s);
        if (!runs.length) continue;
        const first = runs.slice().sort((a, b) => a.lineTop - b.lineTop)[0];
        let inHeading = false;
        for (let e = first.el; e && e !== s; e = e.parentElement) if (HEADING(e)) inHeading = true;
        const gap = px(first.lineTop - from.getBoundingClientRect().bottom);
        if (!inHeading && under(gap, 12)) add('copy-flush-under-list', first.block, gap, 12, 'the text under the list starts ' + gap + 'px below it (under 12px)');
        break after;
      }
      if (parent === root || HEADING(parent)) break;
      from = parent;
    }
  }

  if (vw <= 480) {
    for (const c of root.querySelectorAll(CONTROL)) {
      if (!vis(c)) continue;
      if (c.tagName === 'A' && getComputedStyle(c).display === 'inline' && c.parentElement && runsOf(c.parentElement).some((r) => !c.contains(r.node))) continue;
      let b = c.getBoundingClientRect();
      if (b.width < 4 || b.height < 4) continue;
      if (c.labels && c.labels.length) {
        const all = [b, ...[...c.labels].map((l) => l.getBoundingClientRect())];
        const l = Math.min(...all.map((q) => q.left)), t = Math.min(...all.map((q) => q.top));
        b = new DOMRect(l, t, Math.max(...all.map((q) => q.right)) - l, Math.max(...all.map((q) => q.bottom)) - t);
      }
      if (under(b.width, 32) || under(b.height, 32)) add('small-hit-area', c, px(Math.min(b.width, b.height)), 32, 'a control is ' + px(b.width) + 'x' + px(b.height) + 'px at ' + vw + 'px (under 32px)');
    }
  }

  for (const el of root.querySelectorAll('*')) {
    if (!vis(el) || el.clientWidth < 4 || el.title || el.closest('details') || el.matches(CONTROL + ', option')) continue;
    if (!['hidden', 'clip'].includes(getComputedStyle(el).overflowX)) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const by = el.scrollWidth - el.clientWidth;
    if (by > 1) add('text-clipped', el, by, 1, 'text is ' + by + 'px wider than its box and is cut');
  }

  for (const el of root.querySelectorAll('*')) {
    if (!vis(el) || el.closest('sup, sub, svg')) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const b = el.getBoundingClientRect();
    if (b.width < 4 || b.height < 4) continue;
    const size = px(parseFloat(getComputedStyle(el).fontSize));
    if (under(size, 11)) add('undersized-text', el, size, 11, 'text is ' + size + 'px (under 11px)');
  }

  const HEADINGS = 'h1, h2, h3, h4, h5, h6, [role=heading]';
  const rhythm = [];
  for (const h of root.querySelectorAll(HEADINGS)) {
    if (!vis(h) || !h.parentElement) continue;
    const sibs = boxKids(h.parentElement).filter(vis);
    const i = sibs.indexOf(h);
    if (i < 1 || i === sibs.length - 1 || sibs[i - 1].matches(HEADINGS)) continue;
    const b = h.getBoundingClientRect();
    if (b.width < 200) continue;
    const above = px(b.top - sibs[i - 1].getBoundingClientRect().bottom), below = px(sibs[i + 1].getBoundingClientRect().top - b.bottom);
    if (above >= 0 && below >= 0 && below - above >= 12) rhythm.push([h, above, below]);
  }
  // One heading can be deliberate; two on a screen are the rhythm of the page.
  if (rhythm.length >= 2) for (const [h, above, below] of rhythm) add('heading-rhythm', h, above, below, 'a heading is ' + above + 'px under the block before it and ' + below + 'px over its own block');
  return found;
`;

// A row of the geometry list, for the scripts below.
const rowScript = `
  ${pathScript}
  const row = (rule, el, measured, threshold, sentence) => ({ rule, selector: path(el), measured, threshold, sentence, box: boxOf(el) });
`;
const STILL = 'ui-audit-still';
const FOCUS_LIMIT = 40;
const HOVER_LIMIT = 40;

// Before the first Tab: the look of each control at rest. Transitions are off, so a look is final when it is read.
export const focusStartScript = `
  const still = document.createElement('style');
  still.id = '${STILL}';
  still.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
  document.head.append(still);
  const LOOK = ${JSON.stringify([...FOCUS_LOOK, 'color', 'textDecorationLine'])};
  // The mark of focus can be on the control, a part inside it, its label, the element after it or its wrapper.
  const around = (el) => [el, ...[...el.querySelectorAll('*')].slice(0, 12), ...(el.labels ?? []), el.nextElementSibling, el.parentElement, el.parentElement?.parentElement].filter(Boolean);
  const look = (el) => around(el).flatMap((one) => [null, '::before', '::after'].map((part) => { const s = getComputedStyle(one, part); return LOOK.map((name) => s[name]).join('|'); })).join(';');
  // With a dialog, a popover or a menu open, the walk is of that layer: the page behind it is not what the user tabs through.
  const layer = [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [role=menu], [role=listbox]')].filter((one) => one.getBoundingClientRect().width > 1).pop();
  const all = [...(layer ?? document).querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]:not([contenteditable="false"])')]
    .filter((el) => !el.disabled && el.tabIndex >= 0 && el.type !== 'hidden' && !el.closest('[inert]') && el.checkVisibility({ visibilityProperty: true }));
  window.__uiAudit = { look, rest: new Map(all.slice(0, 300).map((el) => [el, look(el)])), seen: new Set(), there: new WeakSet(document.querySelectorAll('*')) };
  if (!layer) document.activeElement?.blur();
  else if (!layer.contains(document.activeElement)) all[0]?.focus();
  return Math.min(all.length, ${FOCUS_LIMIT});
`;

// After each Tab. null when the focus is on nothing the start saw, 'again' when the walk is back on a control.
export const focusStepScript = `
  ${rowScript}
  const { look, rest, seen, there } = window.__uiAudit;
  const el = document.activeElement;
  if (!rest.has(el)) return null;
  if (seen.has(el)) return 'again';
  seen.add(el);
  const found = [];
  // The caret shows the focus of a field the user types in.
  const typed = el.matches('textarea, [contenteditable]:not([contenteditable="false"]), input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]):not([type=range]):not([type=file]):not([type=color]):not([type=image])');
  if (!typed && look(el) === rest.get(el)) found.push(row('focus-not-visible', el, 0, 1, 'the control looks the same with and without the focus of the Tab key'));
  const b = el.getBoundingClientRect();
  if (b.width >= 4 && b.height >= 4) {
    const cover = (x, y) => {
      const top = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null;
      // A tooltip or a menu that the focus opened is not a bar that hides the control.
      if (top && !there.has(top)) return null;
      // A clear backdrop is over the control and hides nothing: something from the hit to the fixed element must paint.
      let paints = false;
      for (let n = top; n && !n.contains(el) && !el.contains(n); n = n.parentElement) {
        const s = getComputedStyle(n);
        const alpha = s.backgroundColor === 'transparent' ? 0 : parseFloat(s.backgroundColor.match(/[,/]\\s*([\\d.]+)\\)$/)?.[1] ?? 1);
        paints ||= alpha > 0.5 || s.backgroundImage !== 'none' || /^(IMG|SVG|VIDEO|CANVAS)$/i.test(n.tagName);
        if (/^(fixed|sticky)$/.test(s.position)) return paints ? n : null;
      }
      return null;
    };
    const covers = [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]].map(([x, y]) => cover(b.left + b.width * x, b.top + b.height * y)).filter(Boolean);
    if (covers.length >= 3) found.push({ ...row('focus-hidden', el, covers.length, 3, 'the control with the focus is under ' + path(covers[0]) + ' at ' + covers.length + ' of 5 points'), by: path(covers[0]) });
  }
  return found;
`;

// Before the hovers: one control of each tag, class list and id, marked so that the browser can find it, with the boxes around it.
export const hoverStartScript = `
  const CONTROL = 'button, a[href], select, input:not([type=hidden]), textarea, summary, [role=button], [role=menuitem], [role=tab], [role=switch], [role=option], [role=checkbox], [role=radio]';
  const kinds = new Set();
  const list = [];
  for (const el of document.querySelectorAll(CONTROL)) {
    if (list.length >= ${HOVER_LIMIT}) break;
    if (el.disabled || !el.parentElement || !el.checkVisibility({ visibilityProperty: true })) continue;
    const kind = el.tagName + '|' + (el.getAttribute('class') ?? '') + '|' + el.id;
    if (kinds.has(kind)) continue;
    kinds.add(kind);
    const watch = [...[...el.parentElement.children].filter((one) => one !== el).slice(0, 20), el.parentElement, el.parentElement.parentElement].filter(Boolean);
    el.setAttribute('data-ui-audit-hover', String(list.length));
    list.push({ el, watch, boxes: watch.map((one) => one.getBoundingClientRect()) });
  }
  window.__uiAudit.hover = list;
  return list.length;
`;

// With the hover forced on control i: the box next to it or around it that moved the most. A transform moves no other box.
export const hoverStepScript = (i) => `
  ${rowScript}
  const { el, watch, boxes } = window.__uiAudit.hover[${i}];
  let most = 0, moved = null;
  watch.forEach((one, n) => {
    const now = one.getBoundingClientRect();
    const by = Math.max(...['left', 'top', 'width', 'height'].map((side) => Math.abs(now[side] - boxes[n][side])));
    if (by > most) { most = by; moved = one; }
  });
  const by = Math.round(most * 100) / 100;
  return by > 0.5 ? [{ ...row('hover-shift', el, by, 0.5, 'the pointer over the control moves ' + path(moved) + ' by ' + by + 'px'), by: path(moved) }] : [];
`;

export const interactEndScript = `
  document.getElementById('${STILL}')?.remove();
  for (const el of document.querySelectorAll('[data-ui-audit-hover]')) el.removeAttribute('data-ui-audit-hover');
  document.activeElement?.blur();
  delete window.__uiAudit;
`;

const route = (url, hashed) => {
  const { pathname, hash } = new URL(url, 'http://x');
  const base = pathname.replace(/(.)\/$/, '$1');
  return hashed ? base + hash.split('?')[0] : base;
};

export const isSignedOut = (url, signInUrl) =>
  Boolean(signInUrl) && route(url, signInUrl.includes('#')) === route(signInUrl, signInUrl.includes('#'));

export const classifyRequest = ({ url, status, failure }, { signInUrl, ignoreHosts = [] } = {}) => {
  if (/^(data|blob):/.test(url)) return null;
  if (ignoreHosts.includes(new URL(url).hostname)) return null;
  if (failure === 'net::ERR_ABORTED') return null;
  if (failure) return { kind: 'aborted', url, status };
  if (status === 401 && isSignedOut(url, signInUrl)) return null;
  if (status >= 500) return { kind: '5xx', url, status };
  if (status >= 400) return { kind: '4xx', url, status };
  return null;
};

export const resultPath = (screen, state, role, width) => `${role}/${screen}/${state}@${width}`;
