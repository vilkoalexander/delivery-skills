import { focusStartScript, focusStepScript, hoverStartScript, hoverStepScript, interactEndScript } from '../checks.mjs';

// The Tab key over each control, then a forced hover on one control of each kind. It runs last: it moves the focus.
export async function interact(page, stop = { on: false }) {
  const run = (body) => page.evaluate(`(() => {${body}})()`);
  const found = [];
  try {
    const controls = await run(focusStartScript);
    for (let press = 0; press < controls + 2 && !stop.on; press++) {
      await page.keyboard.press('Tab');
      const hit = await run(focusStepScript);
      if (hit === 'again') break;
      found.push(...(hit ?? []));
    }
    const hovers = await run(hoverStartScript);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    for (let i = 0; i < hovers && !stop.on; i++) {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-ui-audit-hover="${i}"]` });
      if (!nodeId) continue;
      await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
      found.push(...(await run(hoverStepScript(i))));
      await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
    }
    await cdp.detach();
  } finally {
    await run(interactEndScript).catch(() => {});
  }
  // As the geometry of the page: ten rows of a rule at most.
  const seen = {};
  return found.filter((row) => (seen[row.rule] = (seen[row.rule] ?? 0) + 1) <= 10);
}
