// Pure checks for capture.mjs; no browser import so node --test can run them.

const FILE_EXT = /\.(ts|js|mjs|html|css|scss|json|png|jpe?g|svg|gif|webp|md|txt|pdf)$/i;

export const rawKeys = (texts, patterns) => {
  const regexes = patterns.map((pattern) => new RegExp(pattern));
  const isKey = (t) =>
    !/\s/.test(t) && /[A-Za-z]{2}/.test(t) && !/@|:\/\//.test(t) && !FILE_EXT.test(t) && regexes.some((re) => re.test(t));
  return [...new Set(texts.map((text) => text.trim()).filter(isKey))];
};

export const pathScript = `
  const path = (el) => {
    const stable = el.getAttribute('data-testid');
    if (stable) return '[data-testid="' + stable.replace(/[\\\\"]/g, '\\\\$&') + '"]';
    if (el.id) return '#' + CSS.escape(el.id);
    const index = [...el.parentElement.children].filter((c) => c.tagName === el.tagName).indexOf(el) + 1;
    const own = el.tagName.toLowerCase() + ':nth-of-type(' + index + ')';
    return el.parentElement === document.body ? own : path(el.parentElement) + ' > ' + own;
  };
`;

export const overflowScript = `
  const root = document.documentElement;
  const found = [];
  if (root.scrollWidth > root.clientWidth) found.push({ selector: 'html', by: root.scrollWidth - root.clientWidth });
  ${pathScript}
  const scroller = (el) => (!el || el === root ? null : ['auto', 'scroll'].includes(getComputedStyle(el).overflowX) ? el : scroller(el.parentElement));
  const scrolls = (el) => {
    const box = scroller(el)?.getBoundingClientRect();
    return Boolean(box) && !(Math.abs(box.bottom - innerHeight) <= 1 && box.height >= innerHeight / 2);
  };
  const flagged = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (found.length >= 20) break;
    if (flagged.some((parent) => parent.contains(el))) continue;
    if (el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false) continue;
    if (getComputedStyle(el).textOverflow === 'ellipsis') continue;
    if (scrolls(el.parentElement)) continue;
    const wide = Math.round(el.getBoundingClientRect().right - root.clientWidth);
    const clipped = el.scrollWidth - el.clientWidth;
    const hasText = [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
    const by = wide > 1 ? wide : hasText && clipped > 1 && ['visible', 'hidden'].includes(getComputedStyle(el).overflowX) ? clipped : 0;
    if (by) {
      found.push({ selector: path(el), by });
      flagged.push(el);
    }
  }
  return found;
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
