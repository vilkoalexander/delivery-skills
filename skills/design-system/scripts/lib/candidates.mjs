// What the inventory says the system needs: an element with no component, a base component
// or pattern that knows the product, components that may do one job, and the contract of
// each base component and pattern as its inputs give it today.
import { mark } from './scales.mjs';

const SCORED = ['base', 'patterns'];
const MISSING_FROM = 5;

const lastWord = (name) => name.replace(/Component$/, '').match(/[A-Z][a-z0-9]*$/)?.[0] ?? null;

export function candidates(inventory, layer) {
  const scored = inventory.components.filter((component) => SCORED.includes(component.layer));

  const missing = inventory.elements.filter((entry) => !entry.use && entry.raw.length >= MISSING_FROM)
    .map((entry) => ({ id: `missing:${entry.matcher}`, matcher: entry.matcher, uses: entry.raw.length, files: [...new Set(entry.raw.map((row) => row.file))].sort() }));

  const splits = scored.filter((component) => component.imports.product.length)
    .map((component) => ({ id: `split:${component.file}#${component.name}`, component: component.name, file: component.file, layer: component.layer, imports: component.imports.product }));

  const key = (component) => `${component.file}#${component.name}`;
  const groups = new Map();
  const join = (name, component) => groups.set(name, [...(groups.get(name) ?? []), component]);
  for (const component of scored) {
    if (lastWord(component.name)) join(`word:${lastWord(component.name)}`, component);
    for (const entry of inventory.elements) if (entry.raw.some((row) => component.files.includes(row.file))) join(`wraps:${entry.matcher}`, component);
  }
  // Groups that share a component are one group: a component cannot stay in one and move in another.
  const merged = [];
  for (const [name, list] of [...groups].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const members = new Set(list);
    if (members.size < 2) continue;
    const names = [name];
    for (let i = merged.length - 1; i >= 0; i--) {
      if (![...merged[i].members].some((component) => members.has(component))) continue;
      for (const component of merged[i].members) members.add(component);
      names.push(...merged[i].names);
      merged.splice(i, 1);
    }
    merged.push({ names: names.sort(), members });
  }
  const duplicates = merged.sort((a, b) => (a.names[0] < b.names[0] ? -1 : 1)).map((group) => {
    const members = [...group.members].sort((a, b) => b.usedBy - a.usedBy || (a.file < b.file ? -1 : 1));
    return { id: `dup:${group.names[0]}:${mark(members.map(key))}`, keep: { name: members[0].name, file: members[0].file }, components: members.map((component) => ({ name: component.name, file: component.file, usedBy: component.usedBy })) };
  });

  const contracts = scored.map((component) => ({
    id: `contract:${component.file}#${component.name}`,
    component: component.name,
    file: component.file,
    layer: component.layer,
    variants: Object.fromEntries(component.inputs.filter((input) => input.values).map((input) => [input.name, input.values])),
    states: layer.states.components[component.name] ?? layer.states.components[component.selector] ?? layer.states[component.layer],
    drop: component.passthrough,
    untyped: component.inputs.filter((input) => !input.type).map((input) => input.name),
  }));

  return { missing, splits, duplicates, contracts };
}
