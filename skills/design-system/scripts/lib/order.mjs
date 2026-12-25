// The order to build components in: a component comes after each component that it uses.
// Components that use each other in a circle are one group. Between two groups that are
// ready, the one whose first member is earlier in the given list comes first.
export const keyOf = (component) => `${component.file}#${component.name}`;

// components: {name, file}[]. uses: Map of a key to the keys that the component uses.
export function order(components, uses) {
  const at = new Map(components.map((component, i) => [keyOf(component), i]));
  const used = components.map((component, i) => [...new Set((uses.get(keyOf(component)) ?? []).map((key) => at.get(key)).filter((to) => to !== undefined && to !== i))].sort((a, b) => a - b));

  // Tarjan, with its own stack: a chain of some thousand components must not end the run.
  const index = new Array(components.length).fill(-1);
  const low = new Array(components.length).fill(0);
  const groupOf = new Array(components.length).fill(-1);
  const open = [];
  const groups = [];
  let next = 0;
  for (let start = 0; start < components.length; start++) {
    if (index[start] !== -1) continue;
    const work = [[start, 0]];
    while (work.length) {
      const frame = work.at(-1);
      const [node] = frame;
      if (frame[1] === 0) { index[node] = low[node] = next++; open.push(node); }
      const to = used[node][frame[1]++];
      if (to !== undefined) {
        if (index[to] === -1) work.push([to, 0]);
        else if (groupOf[to] === -1) low[node] = Math.min(low[node], index[to]);
        continue;
      }
      if (low[node] === index[node]) {
        const members = [];
        for (let member = -1; member !== node;) { member = open.pop(); groupOf[member] = groups.length; members.push(member); }
        groups.push(members.sort((a, b) => a - b));
      }
      work.pop();
      if (work.length) low[work.at(-1)[0]] = Math.min(low[work.at(-1)[0]], low[node]);
    }
  }

  const needs = groups.map((members, g) => new Set(members.flatMap((member) => used[member].map((to) => groupOf[to])).filter((to) => to !== g)));
  const done = new Set();
  const result = [];
  while (done.size < groups.length) {
    const ready = groups.map((members, g) => g).filter((g) => !done.has(g) && [...needs[g]].every((to) => done.has(to))).sort((a, b) => groups[a][0] - groups[b][0])[0];
    done.add(ready);
    result.push(groups[ready].map((member) => ({ name: components[member].name, file: components[member].file, after: used[member].filter((to) => groupOf[to] !== ready).map((to) => keyOf(components[to])) })));
  }
  return result;
}
