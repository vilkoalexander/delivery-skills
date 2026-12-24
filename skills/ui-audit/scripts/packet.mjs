// usage: packet.mjs --map <map> --out <dir> [--area A] [--shots <dir under out>]            one JUDGE line per screen
//        packet.mjs --map <map> --out <dir> --screen S [--shots <dir under out>]            the packet of one screen, JSON
// A packet is what the judge of one screen reads: the clean screenshots of each state and width, what the
// scripts measured there, the looks that few other screens share, the raw controls in its code and the
// dead controls of the crawl. It reads what the audit already has in <dir>; it starts no browser.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const [mapPath, out, only, area] = [flag('--map'), flag('--out'), flag('--screen'), flag('--area')];
const shots = flag('--shots') ?? 'capture';
const fail = (message, code = 2) => { console.error(message); process.exit(code); };
if (!mapPath || !out) fail('usage: packet.mjs --map <map> --out <dir> [--area A] [--screen S] [--shots <dir under out>]');
if (shots.includes('..') || shots.split('/')[0] === 'crawl') fail('PACKET: --shots must be a directory of clean screenshots under the audit directory, never crawl');

const here = import.meta.dirname;
const run = (script, ...rest) => {
  const r = spawnSync(process.execPath, [join(here, script), ...rest], { encoding: 'utf8' });
  if (r.status !== 0) fail(r.stderr.trim(), r.status ?? 2);
  return r.stdout;
};
const json = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };
const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n').flatMap((l) => {
  try { return l ? [JSON.parse(l)] : []; } catch { return []; }
});

const layer = JSON.parse(run('layer.mjs', 'json'));
const map = json(mapPath, null);
if (!map) fail(`PACKET: ${mapPath} does not parse`);
const states = run('map.mjs', 'states', mapPath).split('\n').filter(Boolean).map((l) => JSON.parse(l));
const result = (screen) => `walk/judge-${screen}.json`;
const shotsOf = (screen) => {
  const mine = states.filter((s) => s.screen === screen);
  const role = mine[0]?.role;
  return mine.filter((s) => s.role === role).map((s) => ({
    state: s.state, role,
    shots: Object.fromEntries(layer.viewports.map((w) => [w, join(shots, role, screen, `${s.state}@${w}.png`)]).filter(([, p]) => existsSync(join(out, p)))),
  }));
};

if (!only) {
  let done = 0, empty = 0;
  const wanted = map.screens.filter((s) => !area || s.area === area);
  for (const s of wanted) {
    const n = shotsOf(s.id).reduce((a, st) => a + Object.keys(st.shots).length, 0);
    const state = existsSync(join(out, result(s.id))) ? 'done' : n ? 'to judge' : 'no screenshots';
    if (state === 'done') done++;
    if (state === 'no screenshots') empty++;
    console.log(`JUDGE ${s.id} (${s.area}): ${n} screenshots, ${state}`);
  }
  console.log(`JUDGE: ${wanted.length} screens, ${done} done, ${wanted.length - done - empty} to judge, ${empty} with no screenshots`);
  process.exit(0);
}

const screen = map.screens.find((s) => s.id === only);
if (!screen) fail(`PACKET: no screen ${only} in the map`);
const rows = lines(join(out, 'capture/capture.jsonl')).filter((r) => r.screen === only);
const measured = (state) => {
  const mine = rows.filter((r) => r.state === state);
  const all = (key) => [...new Set(mine.flatMap((r) => (r[key] ?? []).map((x) => (typeof x === 'string' ? x : x.rule ?? x.id ?? x.selector ?? x.url))))];
  return Object.fromEntries(['console', 'requests', 'overflow', 'geometry', 'axe', 'rawKeys', 'brokenImages'].map((k) => [k, all(k)]).filter(([, v]) => v.length));
};
const consistency = json(join(out, 'consistency.json'), { elements: [] });
const variants = consistency.elements.flatMap((e) => e.variants.filter((v) => v.screens.includes(only) && v !== e.variants[0]).map((v) => ({
  type: e.type, look: v.sig, source: v.source, example: v.example, onScreens: v.screens.length,
  mostCommon: `${e.variants[0].sig} from ${e.variants[0].source}, ${e.variants[0].screens.length} screens`, ...(e.standard ? { standard: e.standard } : {}),
})));
const folder = dirname(screen.component);
const rawControls = json(join(out, 'components.json'), { components: [] }).components.flatMap((c) => c.raw.filter((r) => dirname(r.file) === folder || r.file.startsWith(`${folder}/`)).map((r) => ({ use: c.use, at: `${r.file}:${r.line}`, tag: r.tag })));
const crawlDir = join(out, 'crawl');
const dead = (existsSync(crawlDir) ? readdirSync(crawlDir).filter((f) => f.endsWith('.jsonl')) : []).flatMap((f) => lines(join(crawlDir, f)))
  .filter((r) => r.screen === only && ['nothing', 'failed'].includes(r.result)).map((r) => ({ state: r.state, width: r.width, control: r.control ?? r.name, result: r.result }));
const featureDir = join(dirname(mapPath), 'features');
const tasks = (existsSync(featureDir) ? readdirSync(featureDir).filter((f) => f.endsWith('.md') && f !== 'README.md') : [])
  .filter((f) => (readFileSync(join(featureDir, f), 'utf8').match(/^Area:[ \t]*(.+)$/m)?.[1] ?? '').split(',').map((a) => a.trim()).includes(screen.area))
  .map((f) => join(featureDir, f));

console.log(JSON.stringify({
  screen: screen.id, area: screen.area, route: screen.route, component: join(map.app, screen.component),
  writeTo: join(out, result(screen.id)), evidenceRoot: out,
  brand: layer.brand, design: layer.design, tasks,
  states: shotsOf(only).map((s) => ({ ...s, measured: measured(s.state) })),
  variants, rawControls, dead,
}, null, 2));
