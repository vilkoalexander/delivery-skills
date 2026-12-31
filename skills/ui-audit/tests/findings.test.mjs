import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const scripts = join(import.meta.dirname, '../scripts');
const run = (script, args, cwd) => spawnSync(process.execPath, [join(scripts, script), ...args], { encoding: 'utf8', cwd });

const state = (id, extra = {}) => ({ id, kind: id === 'default' ? 'page' : 'dialog', reach: id === 'default' ? [] : [{ click: 'role=button[name=Go]' }], write: false, ...extra });
const screen = (id, extra = {}) => ({
  id, area: 'site', route: `/${id}`, params: {}, component: `src/${id}.component.ts`, roles: ['admin'], states: [state('default')], ...extra,
});

function project({ viewports = [1440], exceptions = [], palette, screens, capture, walk = {}, walkStates = {}, shots = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ui-audit-findings-'));
  mkdirSync(join(dir, '.delivery-skills'), { recursive: true });
  writeFileSync(join(dir, '.delivery-skills/verify.md'), '# Verify recipe\n\nSurface: web app at http://127.0.0.1:1\n');
  const account = (role) => ({ role, instance: 'local', userEnv: 'U', passwordEnv: 'P' });
  const layer = {
    viewports,
    instances: [{ name: 'local', url: 'http://127.0.0.1:1', shared: true }],
    accounts: [account('admin'), account('editor')],
    signIn: { url: '/login', fill: { '#user': '$USER', '#pass': '$PASSWORD' }, submit: 'role=button[name=Submit]', ready: 'body' },
    exceptions,
    ...(palette ? { palette } : {}),
  };
  writeFileSync(join(dir, '.delivery-skills/ui-audit.json'), `${JSON.stringify(layer, null, 2)}\n`);
  const mapPath = join(dir, '.delivery-skills/ui-map.json');
  writeFileSync(mapPath, JSON.stringify({ asOf: null, app: '.', screens: screens ?? [screen('s1'), screen('s2'), screen('s3')] }, null, 2));
  const out = join(dir, 'out');
  if (capture) {
    mkdirSync(join(out, 'capture'), { recursive: true });
    writeFileSync(join(out, 'capture/capture.jsonl'), capture.map((r) => `${JSON.stringify(r)}\n`).join(''));
  }
  mkdirSync(join(out, 'walk'), { recursive: true });
  for (const [area, list] of Object.entries(walk)) writeFileSync(join(out, 'walk', `${area}.json`), JSON.stringify(list));
  for (const [area, list] of Object.entries(walkStates)) writeFileSync(join(out, 'walk', `${area}.states.json`), JSON.stringify(list));
  for (const shot of shots) {
    mkdirSync(join(out, shot, '..'), { recursive: true });
    writeFileSync(join(out, shot), 'png');
  }
  return { dir, mapPath, out };
}

const row = (screenId, extra = {}) => ({
  screen: screenId, state: 'default', role: 'admin', width: 1440, status: 'ok', screenshot: `admin/${screenId}/default@1440.png`,
  console: [], requests: [], axe: [], overflow: [], rawKeys: [], brokenImages: [], ...extra,
});

const walked = (screenId, extra = {}) => ({
  id: `w-${screenId}`, screen: screenId, state: 'default', role: 'admin', width: 1440, category: 'friction', severity: 'yellow',
  symptom: 'Save button does nothing', consequence: 'User loses work', repro: ['open', 'click'], evidence: [], source: `src/${screenId}.component.ts`,
  rootCause: 'src/save.component.ts save-noop', ...extra,
});

const build = (p) => run('findings.mjs', ['build', '--map', p.mapPath, '--out', p.out], p.dir);
const load = (p) => JSON.parse(readFileSync(join(p.out, 'findings.json'), 'utf8'));
const built = (p) => {
  const r = build(p);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return load(p);
};
const count = (g) => g.findings.reduce((n, f) => n + (f.occurrences?.length ?? 1), 0);
const all = (data) => data.groups.flatMap((g) => g.findings);
const withText = (data, text) => data.groups.find((g) => g.findings.some((f) => f.symptom.includes(text)));
const kinds = (data, text) => {
  const f = all(data).find((x) => x.symptom.includes(text));
  assert.ok(f, `no finding with "${text}"`);
  return `${f.category}/${f.severity}`;
};
const coverageOf = (data, role) => data.coverage[role] ?? data.coverage.roles?.[role] ?? data.coverage.find?.((c) => c.role === role);

test('same overflow selector on two screens of one component: one group, 2 occurrences', () => {
  const same = { screen: 's1', component: 'src/shared.component.ts' };
  const p = project({
    screens: [screen('s1', { component: same.component }), screen('s2', { component: same.component })],
    capture: ['s1', 's2'].map((id) => row(id, { overflow: [{ selector: '#wide-table', by: 40 }] })),
  });
  const data = built(p);
  const groups = data.groups.filter((g) => g.findings.some((f) => f.symptom.includes('#wide-table')));
  assert.equal(groups.length, 1);
  assert.equal(count(groups[0]), 2);
});

test('yellow x4 group outranks a red single (12 > 9)', () => {
  const p = project({
    screens: ['s1', 's2', 's3', 's4', 's5'].map((id) => screen(id, { component: id === 's5' ? 'src/s5.component.ts' : 'src/shared.component.ts' })),
    capture: [
      ...['s1', 's2', 's3', 's4'].map((id) => row(id, { overflow: [{ selector: '#wide', by: 10 }] })),
      row('s5', { requests: [{ kind: '5xx', url: 'http://h/api/boom', status: 500 }] }),
    ],
  });
  const data = built(p);
  assert.equal(data.groups[0].severity, 'yellow');
  assert.equal(data.groups[0].weight, 12);
  assert.equal(data.groups[1].severity, 'red');
  assert.equal(data.groups[1].weight, 9);
});

test('exception substring removes a finding, case-insensitive; excepted is 1', () => {
  const p = project({
    exceptions: ['splash LOGO'],
    capture: [row('s1')],
    walk: { site: [walked('s1', { symptom: 'Splash Logo is cropped', rootCause: 'src/logo.ts crop' }), walked('s2')] },
  });
  const data = built(p);
  assert.equal(data.excepted, 1);
  assert.equal(withText(data, 'Splash Logo'), undefined);
  assert.ok(withText(data, 'Save button does nothing'));
});

test('map state with no result anywhere: UNREACHED not attempted for its role', () => {
  const p = project({ capture: [row('s1')] });
  const data = built(p);
  assert.equal(coverageOf(data, 'admin').unreached['not attempted'], 2);
});

test('coverage counts per role: ok, walked, unreached and skipped by reason', () => {
  const p = project({
    screens: [
      screen('p1', { roles: ['admin', 'editor'], states: [state('default'), state('open')] }),
      screen('p2', { states: [state('default'), state('save', { write: true })] }),
      screen('p3'),
    ],
    capture: [
      row('p1'),
      row('p1', { role: 'editor', screenshot: 'editor/p1/default@1440.png' }),
      { screen: 'p2', state: 'default', role: 'admin', width: 1440, status: 'UNREACHED', reason: 'no param' },
      { screen: 'p2', state: 'save', role: 'admin', width: 1440, status: 'SKIPPED', reason: 'shared' },
    ],
    walkStates: { site: [{ screen: 'p1', state: 'open', role: 'admin', status: 'walked', evidence: ['walk/site/p1-open@1440.png'] }] },
    shots: ['walk/site/p1-open@1440.png'],
  });
  const data = built(p);
  const admin = coverageOf(data, 'admin');
  assert.equal(admin.total, 5);
  assert.equal(admin.ok, 1);
  assert.equal(admin.walked, 1);
  assert.deepEqual(admin.unreached, { 'no param': 1, 'not attempted': 1 });
  assert.deepEqual(admin.skipped, { shared: 1 });
  const editor = coverageOf(data, 'editor');
  assert.equal(editor.total, 2);
  assert.equal(editor.ok, 1);
  assert.equal(editor.walked, 0);
  assert.deepEqual(editor.unreached, { 'not attempted': 1 });
  assert.deepEqual(editor.skipped, {});
});

test('mechanical mapping: kind to category and severity', () => {
  const screens = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8'].map((id) => screen(id, { component: `src/${id}.component.ts` }));
  const p = project({
    screens,
    capture: [
      row('m1', { requests: [{ kind: '5xx', url: 'http://h/api/five', status: 503 }] }),
      row('m2', { console: ['error: Uncaught boomerror'] }),
      row('m3', { requests: [{ kind: '4xx', url: 'http://h/api/four', status: 404 }] }),
      row('m4', { overflow: [{ selector: '#overflowing', by: 12 }] }),
      row('m5', { rawKeys: ['PEOPLE.LIST.TITLE'] }),
      row('m6', { axe: [{ id: 'critical-rule', impact: 'critical', nodes: 1 }, { id: 'serious-rule', impact: 'serious', nodes: 2 }] }),
      row('m7', { brokenImages: ['http://h/img/gone.png'] }),
      row('m8', { requests: [{ kind: 'aborted', url: 'http://h/api/aborted' }] }),
    ],
  });
  const data = built(p);
  assert.equal(kinds(data, 'five'), 'broken/red');
  assert.equal(kinds(data, 'boomerror'), 'broken/red');
  assert.equal(kinds(data, 'four'), 'broken/yellow');
  assert.equal(kinds(data, 'aborted'), 'broken/yellow');
  assert.equal(kinds(data, '#overflowing'), 'layout/yellow');
  assert.equal(kinds(data, 'PEOPLE.LIST.TITLE'), 'text/yellow');
  assert.equal(kinds(data, 'critical-rule'), 'a11y/yellow');
  assert.equal(kinds(data, 'serious-rule'), 'a11y/white');
  assert.equal(kinds(data, 'gone.png'), 'broken/yellow');
});

test('walk findings are merged and deduped with capture findings by rootCause and symptom', () => {
  const p = project({ capture: [row('s1', { overflow: [{ selector: '#wide', by: 10 }] })] });
  const first = built(p);
  const mech = all(first).find((f) => f.symptom.includes('#wide'));
  writeFileSync(join(p.out, 'walk/site.json'), JSON.stringify([
    walked('s2', { symptom: mech.symptom, rootCause: mech.rootCause, category: mech.category, severity: mech.severity }),
    walked('s3'),
  ]));
  const data = built(p);
  const merged = data.groups.find((g) => g.rootCause === mech.rootCause);
  assert.equal(count(merged), 2);
  assert.ok(withText(data, 'Save button does nothing'));
  assert.equal(data.groups.length, 2);
});

test('chat summary: COVERAGE line, severity counts line, at most 5 group lines, NOT COVERED line', () => {
  const screens = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7'].map((id) => screen(id));
  const p = project({
    screens,
    capture: screens.map((s) => row(s.id, { overflow: [{ selector: `#el-${s.id}`, by: 10 }] })),
  });
  const r = build(p);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n').filter(Boolean);
  assert.match(lines[0], /^COVERAGE:/);
  assert.equal(lines.filter((l) => l.startsWith('COVERAGE:')).length, 1);
  assert.match(lines[1], /(🔴|red)\D*\d/i);
  assert.match(lines[1], /(🟡|yellow)\D*\d/i);
  assert.match(lines[1], /(⚪|white)\D*\d/i);
  assert.match(lines[7], /^NOT COVERED:/);
  assert.equal(lines.length, 2 + 5 + 1);
});

test('build with no capture.jsonl and no walk files: exit 2 with a reason', () => {
  const p = project();
  const r = build(p);
  assert.equal(r.status, 2, r.stdout);
  assert.ok(r.stderr.trim().length > 0);
});

test('render on a dir with no findings.json: exit 2 with a reason', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ui-audit-render-'));
  const r = run('render.mjs', [dir], dir);
  assert.equal(r.status, 2, r.stdout);
  assert.ok(r.stderr.trim().length > 0);
});

test('render: report.html has every symptom, relative screenshot, no placeholder, no script break-out', () => {
  const evil = '</script><b>x';
  const p = project({
    capture: [row('s1', { overflow: [{ selector: '#wide', by: 10 }] }), row('s2', { rawKeys: ['PEOPLE.LIST.TITLE'] })],
    walk: { site: [walked('s3', { symptom: `Bad ${evil}`, rootCause: 'src/evil.ts evil' })] },
  });
  const data = built(p);
  const r = run('render.mjs', [p.out], p.dir);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const html = readFileSync(join(p.out, 'report.html'), 'utf8');
  for (const f of all(data)) assert.ok(html.includes(f.symptom.replaceAll('<', '\\u003c').replaceAll('>', '\\u003e')) || html.includes(f.symptom), f.symptom);
  assert.ok(!html.includes('__FINDINGS__'));
  assert.ok(!html.includes('<placeholder'));
  assert.ok(html.includes('capture/admin/s1/default@1440.png'));
  assert.ok(!html.includes('data:image'));
  assert.ok(!html.includes(evil));
});

test('build without --map: exit 2 with usage and no stack trace', () => {
  const r = run('findings.mjs', ['build', '--out', '/nonexistent-out']);
  assert.equal(r.status, 2, r.stdout);
  assert.match(r.stderr, /usage/i);
  assert.doesNotMatch(r.stderr, /\n\s+at /);
});

test('malformed walk file: exit 2 naming the file', () => {
  const p = project({ capture: [row('s1')] });
  writeFileSync(join(p.out, 'walk/a.json'), '{not json');
  const r = build(p);
  assert.equal(r.status, 2, r.stdout);
  assert.match(r.stderr, /a\.json/);
});

test('walk file that is an object, not an array: exit 2', () => {
  const p = project({ capture: [row('s1')] });
  writeFileSync(join(p.out, 'walk/a.json'), JSON.stringify({ symptom: 'x' }));
  const r = build(p);
  assert.equal(r.status, 2, r.stdout);
  assert.match(r.stderr, /a\.json/);
});

test('coverage per width: a state with one unreached width is not ok and tallies the reason', () => {
  const p = project({
    viewports: [1440, 390],
    screens: [screen('s1')],
    capture: [
      row('s1'),
      { screen: 's1', state: 'default', role: 'admin', width: 390, status: 'UNREACHED', reason: 'timed out after 45 s' },
    ],
  });
  const admin = coverageOf(built(p), 'admin');
  assert.equal(admin.ok, 0);
  assert.equal(admin.unreached['timed out after 45 s'], 1);
});

test('walk status SKIPPED with reason counts as skipped, not unreached', () => {
  const p = project({
    screens: [screen('s1', { states: [state('default'), state('save', { write: true })] })],
    capture: [row('s1')],
    walkStates: { site: [{ screen: 's1', state: 'save', role: 'admin', status: 'SKIPPED', reason: 'shared' }] },
  });
  const admin = coverageOf(built(p), 'admin');
  assert.deepEqual(admin.skipped, { shared: 1 });
  assert.deepEqual(admin.unreached, {});
});

test('404 request plus its console echo: one yellow finding, no red console finding', () => {
  const p = project({
    capture: [row('s1', {
      requests: [{ kind: '4xx', url: 'http://h/api/missing', status: 404 }],
      console: ['error: Failed to load resource: the server responded with a status of 404 ()'],
    })],
  });
  const data = built(p);
  assert.equal(all(data).length, 1);
  assert.equal(all(data)[0].severity, 'yellow');
});

test('capture rows for a screen not in the map: not merged under a null rootCause, stdout says stale', () => {
  const p = project({
    capture: [row('s1'), row('ghost', { overflow: [{ selector: '#gone', by: 5 }] })],
  });
  const r = build(p);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /stale/i);
  for (const g of load(p).groups) assert.doesNotMatch(String(g.rootCause), /^(null|undefined)/);
});

test('tie on weight: red x1 ranks before yellow x3', () => {
  const p = project({
    screens: ['r1', 'y1', 'y2', 'y3'].map((id) => screen(id, { component: id === 'r1' ? 'src/r.component.ts' : 'src/shared.component.ts' })),
    capture: [
      row('r1', { requests: [{ kind: '5xx', url: 'http://h/api/boom', status: 500 }] }),
      ...['y1', 'y2', 'y3'].map((id) => row(id, { overflow: [{ selector: '#wide', by: 10 }] })),
    ],
  });
  const data = built(p);
  assert.equal(data.groups[0].weight, 9);
  assert.equal(data.groups[1].weight, 9);
  assert.equal(data.groups[0].severity, 'red');
});

test('javascript: evidence is kept as data but the template guards non-relative paths', () => {
  const p = project({
    capture: [row('s1')],
    walk: { site: [walked('s2', { evidence: ['javascript:alert(1)'] })] },
  });
  built(p);
  const r = run('render.mjs', [p.out], p.dir);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const html = readFileSync(join(p.out, 'report.html'), 'utf8');
  assert.doesNotMatch(html, /(href|src)="javascript:/);
  const template = readFileSync(join(import.meta.dirname, '../template.html'), 'utf8');
  assert.match(template, /startsWith\(\s*['"]capture\/|\^\\?\/?capture\\?\//);
});

const unreachedOf = (data, role = 'admin') => coverageOf(data, role).unreached;

test('walk UNREACHED overrides a capture ok: unreached with the walk reason, not ok', () => {
  const p = project({
    screens: [screen('s1')],
    capture: [row('s1')],
    walkStates: { site: [{ screen: 's1', state: 'default', role: 'admin', status: 'UNREACHED', reason: 'dialog never opened' }] },
  });
  const admin = coverageOf(built(p), 'admin');
  assert.equal(admin.ok, 0);
  assert.equal(admin.unreached['dialog never opened'], 1);
});

test('walk SKIPPED overrides a capture ok: skipped with the walk reason, not ok', () => {
  const p = project({
    screens: [screen('s1')],
    capture: [row('s1')],
    walkStates: { site: [{ screen: 's1', state: 'default', role: 'admin', status: 'SKIPPED', reason: 'shared' }] },
  });
  const admin = coverageOf(built(p), 'admin');
  assert.equal(admin.ok, 0);
  assert.deepEqual(admin.skipped, { shared: 1 });
});

test('WALK capture rows with no walk record: bucket "to walk", not "not attempted"', () => {
  const p = project({
    screens: [screen('s1', { states: [state('default'), state('save', { write: true })] })],
    capture: [row('s1'), { screen: 's1', state: 'save', role: 'admin', width: 1440, status: 'WALK' }],
  });
  const unreached = unreachedOf(built(p));
  assert.equal(unreached['to walk'], 1);
  assert.equal(unreached['not attempted'], undefined);
});

test('WALK capture row with a walked record counts as walked, not "to walk"', () => {
  const p = project({
    screens: [screen('s1', { states: [state('default'), state('save', { write: true })] })],
    capture: [row('s1'), { screen: 's1', state: 'save', role: 'admin', width: 1440, status: 'WALK' }],
    walkStates: { site: [{ screen: 's1', state: 'save', role: 'admin', status: 'walked', evidence: ['walk/site/s1-save@1440.png'] }] },
    shots: ['walk/site/s1-save@1440.png'],
  });
  const admin = coverageOf(built(p), 'admin');
  assert.equal(admin.walked, 1);
  assert.equal(admin.unreached['to walk'], undefined);
});

for (const [name, evidence] of [['no evidence', undefined], ['a file that does not exist', ['walk/site/missing@1440.png']], ['a path outside walk/', ['capture/admin/s1/default@1440.png']]]) {
  test(`walked record with ${name} stays "to walk"`, () => {
    const p = project({
      screens: [screen('s1', { states: [state('default'), state('save', { write: true })] })],
      capture: [row('s1'), { screen: 's1', state: 'save', role: 'admin', width: 1440, status: 'WALK' }],
      walkStates: { site: [{ screen: 's1', state: 'save', role: 'admin', status: 'walked', evidence }] },
    });
    const admin = coverageOf(built(p), 'admin');
    assert.equal(admin.walked, 0);
    assert.equal(admin.unreached['to walk'], 1);
  });
}

test('NOT COVERED names the widths with no walk record and the missing crawl; one role is not a gap', () => {
  const p = project({
    viewports: [1440, 390],
    capture: [row('s1')],
    walkStates: { site: [{ screen: 's2', state: 'default', role: 'admin', status: 'walked', evidence: ['walk/site/s2@1440.png'] }] },
    shots: ['walk/site/s2@1440.png'],
  });
  const r = build(p);
  assert.match(r.stdout, /^NOT COVERED: no walk record at 390 px; controls not counted \(no crawl\)$/m);
  assert.deepEqual(load(p).notCovered.length, 2);
});

test('NOT COVERED is left out when every width is walked and a crawl ran', () => {
  const p = project({
    capture: [row('s1')],
    walk: { site: [walked('s1')] },
    shots: ['crawl/admin@1440.jsonl'],
  });
  assert.doesNotMatch(build(p).stdout, /NOT COVERED/);
});

for (const [name, severities] of [['white then red', ['white', 'red']], ['red then white', ['red', 'white']]]) {
  test(`dedupe keeps the highest severity: ${name}`, () => {
    const p = project({
      capture: [row('s1')],
      walk: {
        site: severities.map((severity, i) => walked(`s${i + 1}`, { id: `w${i}`, severity, symptom: 'Same symptom', rootCause: 'src/same.ts same' })),
      },
    });
    const data = built(p);
    const group = data.groups.find((g) => g.rootCause === 'src/same.ts same');
    assert.equal(data.groups.filter((g) => g.rootCause === 'src/same.ts same').length, 1);
    assert.equal(count(group), 2);
    assert.equal(group.severity, 'red');
    assert.ok(group.findings.every((f) => f.severity === 'red'), JSON.stringify(group.findings.map((f) => f.severity)));
  });
}

test('walk findings validated: bad severity, category, missing fields, bad width exit 2 naming file and index', () => {
  const cases = {
    'severity high': { severity: 'high' },
    'category other': { category: 'other' },
    'no screen': { screen: undefined },
    'no state': { state: undefined },
    'no role': { role: undefined },
    'width string': { width: 'wide' },
  };
  for (const [name, extra] of Object.entries(cases)) {
    const p = project({ capture: [row('s1')] });
    writeFileSync(join(p.out, 'walk/people.json'), JSON.stringify([walked('s1'), { ...walked('s2'), ...extra }]));
    const r = build(p);
    assert.equal(r.status, 2, `${name}: ${r.stdout}`);
    assert.match(r.stderr, /people\.json/, name);
    assert.match(r.stderr, /\b1\b/, `${name}: index in ${r.stderr}`);
  }
});

test('walk findings validated: every allowed category and severity, width absent or a number, is accepted', () => {
  const categories = ['broken', 'forms', 'layout', 'states', 'consistency', 'text', 'a11y', 'friction'];
  const list = categories.map((category, i) => walked('s1', {
    id: `w${i}`, category, severity: ['red', 'yellow', 'white'][i % 3], rootCause: `src/c${i}.ts c${i}`, symptom: `Symptom ${i}`,
    ...(i % 2 ? {} : { width: undefined }),
  }));
  const p = project({ capture: [row('s1')], walk: { site: list } });
  const r = build(p);
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

test('axe rule on two screens with different components: one group "axe <id>"', () => {
  const p = project({
    screens: [screen('s1', { component: 'src/a.component.ts' }), screen('s2', { component: 'src/b.component.ts' })],
    capture: ['s1', 's2'].map((id) => row(id, { axe: [{ id: 'color-contrast', impact: 'critical', nodes: 1 }] })),
  });
  const data = built(p);
  const groups = data.groups.filter((g) => g.findings.some((f) => f.symptom.includes('color-contrast')));
  assert.equal(groups.length, 1);
  assert.equal(groups[0].rootCause, 'axe color-contrast');
  assert.equal(count(groups[0]), 2);
});

test('requests /api/people/1 and /api/people/22 on different components: one group', () => {
  const p = project({
    screens: [screen('s1', { component: 'src/a.component.ts' }), screen('s2', { component: 'src/b.component.ts' })],
    capture: [
      row('s1', { requests: [{ kind: '5xx', url: 'http://h/api/people/1', status: 500 }] }),
      row('s2', { requests: [{ kind: '5xx', url: 'http://h/api/people/22', status: 500 }] }),
    ],
  });
  const data = built(p);
  assert.equal(data.groups.length, 1);
  assert.equal(count(data.groups[0]), 2);
  assert.match(data.groups[0].rootCause, /5xx.*\/api\/people\/:n/);
});

test('request urls with UUIDs collapse to one group', () => {
  const p = project({
    screens: [screen('s1', { component: 'src/a.component.ts' }), screen('s2', { component: 'src/b.component.ts' })],
    capture: [
      row('s1', { requests: [{ kind: '5xx', url: 'http://h/api/doc/3f2b8c1e-1111-4222-8333-444455556666', status: 500 }] }),
      row('s2', { requests: [{ kind: '5xx', url: 'http://h/api/doc/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', status: 500 }] }),
    ],
  });
  const data = built(p);
  assert.equal(data.groups.length, 1);
  assert.match(data.groups[0].rootCause, /:id/);
});

test('console errors differing only in digits: one group', () => {
  const p = project({
    screens: [screen('s1', { component: 'src/a.component.ts' }), screen('s2', { component: 'src/b.component.ts' })],
    capture: [
      row('s1', { console: ['error: id 12 failed'] }),
      row('s2', { console: ['error: id 7 failed'] }),
    ],
  });
  const data = built(p);
  assert.equal(data.groups.length, 1);
  assert.equal(count(data.groups[0]), 2);
});

test('overflow keeps the component in its key: same selector, two components, two groups', () => {
  const p = project({
    screens: [screen('s1', { component: 'src/a.component.ts' }), screen('s2', { component: 'src/b.component.ts' })],
    capture: ['s1', 's2'].map((id) => row(id, { overflow: [{ selector: '#wide', by: 10 }] })),
  });
  assert.equal(built(p).groups.length, 2);
});

test('axe node targets are stored and shown in evidence', () => {
  const p = project({
    screens: [screen('s1')],
    capture: [row('s1', { axe: [{ id: 'color-contrast', impact: 'critical', nodes: 2, targets: ['#pay-btn', '.hint'] }] })],
  });
  const data = built(p);
  assert.ok(JSON.stringify(all(data)).includes('#pay-btn'), 'target missing from findings');
});

test('mechanical finding repro contains the state url and each reach selector', () => {
  const reach = [{ click: 'role=button[name=Go]' }, { fill: '#q', value: 'a' }];
  const p = project({
    screens: [screen('s1', { route: '/people/:id', params: { id: '7' }, states: [state('open', { reach })] })],
    capture: [row('s1', { state: 'open', overflow: [{ selector: '#wide', by: 10 }] })],
  });
  const f = all(built(p)).find((x) => x.symptom.includes('#wide'));
  const repro = f.repro.join('\n');
  assert.ok(repro.includes('/people/7'), repro);
  assert.ok(repro.includes('role=button[name=Go]'), repro);
  assert.ok(repro.includes('#q'), repro);
});

test('COVERAGE line shows "to walk" as its own count, not inside unreached', () => {
  const p = project({
    screens: [screen('s1', { states: [state('default'), state('save', { write: true })] })],
    capture: [row('s1'), { screen: 's1', state: 'save', role: 'admin', width: 1440, status: 'WALK' }],
  });
  const line = build(p).stdout.split('\n').find((l) => l.startsWith('COVERAGE:'));
  assert.match(line, /1 to walk/);
  assert.match(line, /\b0 unreached/);
});

const sigOf = (bg, color = '#ffffff', radius = '4px', size = '14px', weight = '500', height = '36px') => [bg, color, radius, size, weight, height].join('|');
const styled = (id, styles) => row(id, { styles: { buttons: [], colors: {}, fonts: {}, ...styles } });
const btn = (sig) => ({ sig, selector: '#b' });
const consistency = (data) => data.groups.filter((g) => g.rootCause.startsWith('consistency '));
const cause = (data, rootCause) => data.groups.find((g) => g.rootCause === rootCause);

test('consistency: a button variant on one screen while 3 variants exist is one white group', () => {
  const [a, b, c] = [sigOf('#55679c'), sigOf('#eeeeee', '#222222'), sigOf('#cccccc', '#111111', '8px')];
  const p = project({ capture: [styled('s1', { buttons: [btn(a)] }), styled('s2', { buttons: [btn(b)] }), styled('s3', { buttons: [btn(b), btn(c)] })] });
  const data = built(p);
  const g = cause(data, `consistency button ${a}`);
  assert.ok(g, JSON.stringify(data.groups.map((x) => x.rootCause)));
  assert.equal(g.severity, 'white');
  assert.equal(g.findings[0].category, 'consistency');
  assert.equal(count(g), 1);
  assert.ok(cause(data, `consistency button ${c}`));
  assert.equal(cause(data, `consistency button ${b}`), undefined);
});

test('consistency: only 2 button variants is no finding', () => {
  const [a, b] = [sigOf('#55679c'), sigOf('#eeeeee', '#222222')];
  const p = project({ capture: [styled('s1', { buttons: [btn(a)] }), styled('s2', { buttons: [btn(b)] }), styled('s3', { buttons: [btn(b)] })] });
  assert.deepEqual(consistency(built(p)).map((g) => g.rootCause), []);
});

const colourCapture = () => [
  styled('s1', { buttons: [btn(sigOf('#e91e63')), btn(sigOf('#5a6ba0')), btn(sigOf('#777777'))], colors: { '#e91e63': 2, '#5a6ba0': 1, '#777777': 1 } }),
  styled('s2', { buttons: [btn(sigOf('#e91e63'))], colors: { '#e91e63': 1 } }),
];

test('consistency: off-palette colour is a white group over its screens; near and neutral colours are not', () => {
  const data = built(project({ palette: ['#55679c'], capture: colourCapture() }));
  const g = cause(data, 'consistency colour #e91e63');
  assert.ok(g, JSON.stringify(data.groups.map((x) => x.rootCause)));
  assert.equal(g.severity, 'white');
  assert.equal(g.findings[0].category, 'consistency');
  assert.equal(count(g), 2);
  assert.equal(cause(data, 'consistency colour #5a6ba0'), undefined);
  assert.equal(cause(data, 'consistency colour #777777'), undefined);
});

test('consistency: no palette, no colour findings', () => {
  const data = built(project({ palette: [], capture: colourCapture() }));
  assert.deepEqual(consistency(data).filter((g) => g.rootCause.startsWith('consistency colour')), []);
  assert.match(build(project({ palette: [], capture: colourCapture() })).stdout, /^CONSISTENCY: /m);
});

const fonts = (sizes) => Object.fromEntries(sizes.map((s) => [`${s}px Inter`, 3]));

test('consistency: a font size on one screen while 6 sizes exist is a white group', () => {
  const p = project({ capture: [styled('s1', { fonts: fonts([14, 16, 18, 20, 22, 24]) }), styled('s2', { fonts: fonts([14, 16]) })] });
  const data = built(p);
  const g = cause(data, 'consistency font 22px Inter');
  assert.ok(g, JSON.stringify(data.groups.map((x) => x.rootCause)));
  assert.equal(g.severity, 'white');
  assert.equal(g.findings[0].category, 'consistency');
  assert.equal(cause(data, 'consistency font 14px Inter'), undefined);
});

test('consistency: 5 font sizes is no finding', () => {
  const p = project({ capture: [styled('s1', { fonts: fonts([14, 16, 18, 20, 22]) }), styled('s2', { fonts: fonts([14]) })] });
  assert.deepEqual(consistency(built(p)).filter((g) => g.rootCause.startsWith('consistency font')), []);
});

test('consistency: stdout has the CONSISTENCY line with counts', () => {
  const p = project({ palette: ['#55679c'], capture: colourCapture() });
  assert.match(build(p).stdout, /^CONSISTENCY: \d+ button variants, \d+ colours, \d+ font sizes/m);
});

test('consistency: a layer exception matching the symptom excepts the finding', () => {
  const p = project({ palette: ['#55679c'], exceptions: ['#e91e63'], capture: colourCapture() });
  const data = built(p);
  assert.equal(cause(data, 'consistency colour #e91e63'), undefined);
  assert.ok(data.excepted >= 1, `excepted ${data.excepted}`);
});

test('consistency: a group on 30 screens weighs 1 and ranks below a 1-occurrence yellow group', () => {
  const ids = Array.from({ length: 30 }, (_, n) => `c${n + 1}`);
  const p = project({
    palette: ['#55679c'],
    screens: ids.map((id) => screen(id)),
    capture: ids.map((id, n) => (n === 0
      ? { ...styled(id, { buttons: [btn(sigOf('#e91e63'))] }), overflow: [{ selector: '#wide', by: 10 }] }
      : styled(id, { buttons: [btn(sigOf('#e91e63'))] }))),
  });
  const data = built(p);
  const g = cause(data, 'consistency colour #e91e63');
  assert.ok(g, JSON.stringify(data.groups.map((x) => x.rootCause)));
  assert.equal(count(g), 30);
  assert.equal(g.weight, 1);
  const yellow = data.groups.findIndex((x) => x.severity === 'yellow' && !x.rootCause.startsWith('consistency '));
  assert.ok(yellow >= 0);
  assert.ok(yellow < data.groups.indexOf(g));
});

test('consistency: groups never take a top-5 stdout line while other groups are outside the top 5', () => {
  const ids = Array.from({ length: 30 }, (_, n) => `c${n + 1}`);
  const p = project({
    palette: ['#55679c'],
    screens: ids.map((id) => screen(id)),
    capture: ids.map((id, n) => styled(id, { buttons: [btn(sigOf('#e91e63'))] }, n)).map((r, n) => (n < 6 ? { ...r, overflow: [{ selector: `#o${n}`, by: 10 }] } : r)),
  });
  const r = build(p);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const data = load(p);
  assert.ok(data.groups.filter((g) => !g.rootCause.startsWith('consistency ')).length > 5);
  const lines = r.stdout.split('\n').filter((l) => /^[🔴🟡⚪] \d+ /u.test(l) && !/excepted/.test(l));
  assert.ok(lines.length <= 5);
  assert.ok(lines.length > 0);
  assert.ok(lines.every((l) => !/consistency /.test(l)), lines.join('\n'));
});

test('a red finding that is only judged is refused, with its symptom and screen', () => {
  const p = project({ capture: [row('s1')], walk: { 'judge-s1': [walked('s1', { severity: 'red', basis: 'judged' })] } });
  const r = build(p);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^FINDINGS: red finding "Save button does nothing" on s1 is only judged/);
});

test('a red finding that was reproduced is accepted', () => {
  const p = project({ capture: [row('s1')], walk: { 'judge-s1': [walked('s1', { severity: 'red', basis: 'reproduced' })] } });
  assert.equal(all(built(p))[0].basis, 'reproduced');
});

test('basis: a capture finding is measured, a walk finding with no basis is reproduced, an unknown basis is refused', () => {
  const p = project({ capture: [row('s1', { overflow: [{ selector: '#a', by: 9 }] })], walk: { site: [walked('s2')] } });
  const data = built(p);
  assert.equal(all(data).find((f) => f.symptom.includes('overflow')).basis, 'measured');
  assert.equal(all(data).find((f) => f.symptom.includes('Save')).basis, 'reproduced');
  const bad = project({ capture: [row('s1')], walk: { site: [walked('s2', { basis: 'guessed' })] } });
  assert.match(build(bad).stderr, /site\.json item 0 needs/);
});

test('a judged finding goes to the judged section; the same finding reproduced on another screen moves it to defects', () => {
  const judged = project({ capture: [row('s1')], walk: { 'judge-s1': [walked('s1', { basis: 'judged' })] } });
  assert.equal(built(judged).groups[0].section, 'judged');
  const both = project({ capture: [row('s1')], walk: { 'judge-s1': [walked('s1', { basis: 'judged' })], site: [walked('s2')] } });
  const data = built(both);
  assert.equal(data.groups[0].section, 'defects');
  assert.equal(data.groups[0].findings[0].basis, 'reproduced');
});

const opinion = (screenId, extra = {}) => walked(screenId, {
  category: 'design', severity: 'yellow', symptom: 'Three filled buttons in one row', consequence: 'The user cannot tell the main action',
  principle: 'primary-action', proposal: 'Keep Save filled; make the other two outlined', rootCause: `design primary-action ${screenId}`, ...extra,
});

test('a design finding needs a known principle and a proposal', () => {
  for (const extra of [{ principle: undefined }, { principle: 'beauty' }, { proposal: '' }]) {
    const r = build(project({ capture: [row('s1')], walk: { 'judge-s1': [opinion('s1', extra)] } }));
    assert.equal(r.status, 2, JSON.stringify(extra));
    assert.match(r.stderr, /a design finding also needs proposal and principle/);
  }
});

test('a design finding is always judged, sits in the design section and cannot be red', () => {
  const p = project({ capture: [row('s1')], walk: { 'judge-s1': [opinion('s1', { basis: 'reproduced' })] } });
  const r = build(p);
  assert.equal(r.status, 0, r.stderr);
  const data = load(p);
  assert.equal(data.groups[0].section, 'design');
  assert.equal(data.groups[0].findings[0].basis, 'judged');
  assert.match(r.stdout, /^BASIS: 0 measured, 0 reproduced, 0 judged, not verified, 1 design$/m);
  assert.equal(build(project({ capture: [row('s1')], walk: { 'judge-s1': [opinion('s1', { severity: 'red' })] } })).status, 2);
});

test('grid: one line per screen, one cell per role and width, done and blocked counted', () => {
  const p = project({
    viewports: [1440, 390],
    capture: [row('s1'), row('s1', { width: 390, status: 'UNREACHED', reason: 'timed out' }), row('s2'), row('s2', { width: 390 })],
  });
  const grid = built(p).grid;
  assert.deepEqual(grid.map((g) => g.screen), ['s1', 's2', 's3']);
  assert.equal(grid[0].area, 'site');
  assert.deepEqual(grid[0].cells, { 'admin@1440': { total: 1, done: 1, blocked: 0 }, 'admin@390': { total: 1, done: 0, blocked: 1 } });
  assert.deepEqual(grid[1].cells['admin@390'], { total: 1, done: 1, blocked: 0 });
  assert.deepEqual(grid[2].cells['admin@1440'], { total: 1, done: 0, blocked: 0 });
});

test('consistency.json and components.json of the audit directory are carried into findings.json', () => {
  const p = project({ capture: [row('s1')] });
  assert.equal(built(p).consistency, null);
  writeFileSync(join(p.out, 'consistency.json'), JSON.stringify({ width: 1440, role: 'admin', states: 1, elements: [] }));
  writeFileSync(join(p.out, 'components.json'), JSON.stringify({ root: '.', components: [{ use: 'ui-button', uses: 2, raw: [] }] }));
  const data = built(p);
  assert.equal(data.consistency.width, 1440);
  assert.equal(data.components.components[0].use, 'ui-button');
});

test('a judged finding marked check is counted as not covered until it is reproduced', () => {
  const p = project({ capture: [row('s1')], walk: { 'judge-s1': [walked('s1', { basis: 'judged', check: true })], site: [walked('s2', { symptom: 'Other', basis: 'reproduced', check: true })] }, shots: ['crawl/admin@1440.jsonl'] });
  assert.match(build(p).stdout, /^NOT COVERED: 1 judged finding\(s\) to reproduce$/m);
});

test('geometry rows become layout findings: one per rule and component, the measured sentence as evidence, small controls yellow', () => {
  const geo = (rule, selector, sentence) => ({ rule, selector, measured: 2, threshold: 8, sentence });
  const p = project({ capture: [
    row('s1', { geometry: [geo('row-crowding', '#a', 'a 2-line row leaves 2px'), geo('small-hit-area', '#b', 'a control is 20x20px'), geo('made-up', '#c', 'x')] }),
    row('s1', { state: 'other', geometry: [geo('row-crowding', '#z', 'a 2-line row leaves 3px')] }),
  ] });
  const data = built(p);
  assert.equal(kinds(data, 'row-crowding'), 'layout/white');
  assert.equal(kinds(data, 'small-hit-area'), 'layout/yellow');
  const crowded = all(data).find((f) => f.symptom.startsWith('row-crowding'));
  assert.equal(crowded.rootCause, 'src/s1.component.ts row-crowding');
  assert.equal(crowded.occurrences.length, 2);
  assert.ok(crowded.evidence.includes('a 2-line row leaves 2px at #a'), JSON.stringify(crowded.evidence));
  assert.equal(crowded.basis, 'measured');
  assert.equal(all(data).some((f) => f.symptom.includes('made-up')), false);
});

test('focus rows are a11y findings, a hover row and small text are layout, stand-in text is a text finding', () => {
  const geo = (rule) => ({ rule, selector: '#a', measured: 1, threshold: 2, sentence: rule });
  const p = project({ exceptions: ['#chat-bubble'], capture: [row('s1', { standIns: ['Lorem ipsum'], geometry: [...['focus-not-visible', 'focus-hidden', 'hover-shift', 'undersized-text', 'heading-rhythm'].map(geo), { ...geo('focus-hidden'), by: '#bar' }, { ...geo('focus-hidden'), by: '#chat-bubble > button' }] })] });
  const data = built(p);
  assert.ok(all(data).some((f) => f.symptom.endsWith(': #bar')), 'the element that covers is in the symptom');
  assert.equal(all(data).some((f) => f.symptom.includes('#chat-bubble')), false, 'an exception names the element that covers');
  assert.equal(kinds(data, 'focus-not-visible'), 'a11y/yellow');
  assert.equal(kinds(data, 'focus-hidden'), 'a11y/yellow');
  assert.equal(kinds(data, 'hover-shift'), 'layout/white');
  assert.equal(kinds(data, 'undersized-text'), 'layout/white');
  assert.equal(kinds(data, 'heading-rhythm'), 'layout/white');
  assert.equal(kinds(data, 'stand-in text Lorem ipsum'), 'text/yellow');
});

test('box: a walk finding keeps a valid box; a box that is not four numbers is refused', () => {
  const good = project({ capture: [row('s1')], walk: { site: [walked('s2', { box: [10, 20, 30, 40] })] } });
  assert.deepEqual(all(built(good)).find((f) => f.id === 'w-s2').box, [10, 20, 30, 40]);
  const bad = project({ capture: [row('s1')], walk: { site: [walked('s2', { box: [10, 20, 30] })] } });
  const r = build(bad);
  assert.equal(r.status, 2, r.stdout);
  assert.match(r.stderr, /box/);
});

test('box: an overflow and a geometry measurement carry the box of the element', () => {
  const p = project({ capture: [row('s1', { overflow: [{ selector: '#wide', by: 10, box: [0, 100, 1500, 40] }], geometry: [{ rule: 'text-clipped', selector: '#cut', sentence: 'cut', box: [5, 6, 7, 8] }] })] });
  const boxes = all(built(p)).map((f) => f.box).filter(Boolean);
  assert.deepEqual(boxes.sort(), [[0, 100, 1500, 40], [5, 6, 7, 8]]);
});

test('render: report.md lists each finding by section; stdout names both files and each extra entry', () => {
  const p = project({ capture: [row('s1', { rawKeys: ['PEOPLE.TITLE'] })], walk: { site: [walked('s2')] } });
  const data = built(p);
  writeFileSync(join(p.out, 'my-notes.md'), 'x');
  const r = run('render.mjs', [p.out], p.dir);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const md = readFileSync(join(p.out, 'report.md'), 'utf8');
  for (const f of all(data)) assert.ok(md.includes(`### ${f.id} · ${f.severity} · ${f.category} · ${f.symptom}`), f.symptom);
  assert.match(md, /## Defects/);
  assert.match(r.stdout, /^REPORT: .*report\.html/m);
  assert.match(r.stdout, /^BRIEF: .*report\.md/m);
  assert.match(r.stdout, /^EXTRA: my-notes\.md /m);
  assert.ok(readFileSync(join(p.out, 'report.html'), 'utf8').includes('UI audit findings'));
});

test('before: a finding that is gone is fixed only when this audit looked at its screen; the rest are still there or new', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ui-audit-before-'));
  const old = join(dir, 'old');
  mkdirSync(old, { recursive: true });
  const was = (screenId, symptom) => walked(screenId, { symptom, rootCause: symptom, basis: 'reproduced', evidence: [`capture/admin/${screenId}/default@1440.png`] });
  writeFileSync(join(old, 'findings.json'), JSON.stringify({ groups: [{ section: 'defects', findings: [was('s1', 'gone and seen'), was('s3', 'gone, not seen'), was('s2', 'stays')] }] }));
  const p = project({ capture: [row('s1'), row('s2')], walk: { site: [walked('s2', { symptom: 'stays', rootCause: 'stays' }), walked('s2', { id: 'n', symptom: 'fresh', rootCause: 'fresh' })] } });
  const r = run('findings.mjs', ['build', '--map', p.mapPath, '--out', p.out, '--before', old], p.dir);
  assert.equal(r.status, 2, 'a directory that is not beside --out is refused');
  const beside = join(p.dir, 'old');
  mkdirSync(beside);
  writeFileSync(join(beside, 'findings.json'), readFileSync(join(old, 'findings.json')));
  const ok = run('findings.mjs', ['build', '--map', p.mapPath, '--out', p.out, '--before', beside], p.dir);
  assert.equal(ok.status, 0, ok.stderr + ok.stdout);
  assert.match(ok.stdout, /^BEFORE: old: 1 fixed, 1 still there, 1 new, 1 not looked at again$/m);
  const { before } = load(p);
  assert.equal(before.fixed[0].symptom, 'gone and seen');
  assert.equal(before.fixed[0].after, 'capture/admin/s1/default@1440.png');
  assert.equal(before.notSeen[0].symptom, 'gone, not seen');
  assert.deepEqual(all(load(p)).map((f) => f.since).sort(), ['before', 'new']);
  assert.equal(run('render.mjs', [p.out], p.dir).status, 0);
});

test('before: a directory with no findings.json is refused', () => {
  const p = project({ capture: [row('s1')] });
  const r = run('findings.mjs', ['build', '--map', p.mapPath, '--out', p.out, '--before', join(p.dir, 'none')], p.dir);
  assert.equal(r.status, 2, r.stdout);
  assert.match(r.stderr, /--before/);
});
