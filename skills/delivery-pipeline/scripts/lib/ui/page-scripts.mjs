// Scripts that run in a page, for each skill that looks at a rendered screen or story.

// The computed styles that can show focus: a control whose values stay equal under the Tab key has no focus style.
export const FOCUS_LOOK = ['outlineStyle', 'outlineWidth', 'outlineColor', 'outlineOffset', 'boxShadow', 'backgroundColor', 'backgroundImage', ...['Top', 'Right', 'Bottom', 'Left'].flatMap((side) => [`border${side}Style`, `border${side}Width`, `border${side}Color`])];
export const pathScript = `
  const path = (el) => {
    const stable = el.getAttribute('data-testid');
    if (stable) return '[data-testid="' + stable.replace(/[\\\\"]/g, '\\\\$&') + '"]';
    if (el.id) return '#' + CSS.escape(el.id);
    const index = [...el.parentElement.children].filter((c) => c.tagName === el.tagName).indexOf(el) + 1;
    const own = el.tagName.toLowerCase() + ':nth-of-type(' + index + ')';
    return el.parentElement === document.body ? own : path(el.parentElement) + ' > ' + own;
  };
  const boxOf = (el) => { const r = el.getBoundingClientRect(); return [r.left + scrollX, r.top + scrollY, r.width, r.height].map(Math.round); };
`;

// The screen as one file with its styles inside and no script, for a skill that draws on it later.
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
      found.push({ selector: path(el), by, box: boxOf(el) });
      flagged.push(el);
    }
  }
  return found;
`;
