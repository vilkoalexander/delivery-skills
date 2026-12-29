import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { areaList, meterRows, screensOf } from '../scripts/lib/areas.mjs';
import { layerOrExit } from '../scripts/lib/layer.mjs';
import { project, readJson, run, SKILL, write } from './helpers.mjs';

const SCRIPTS = join(SKILL, 'scripts');
const DS = `node ${SCRIPTS}`;
const LAYER = {
  roots: ['src'],
  layers: { tokens: ['^src/tokens/'], base: ['^src/ui/'], domain: ['^src/features/'], pages: ['^src/pages/'] },
  components: [{ use: 'Button', replaces: ['button'] }, { use: null, replaces: ['input'] }],
};
const PROPOSAL = {
  scales: [
    { family: 'colour', tokens: [{ name: '--ink', value: '#333333', source: 'existing' }], meaning: [] },
    { family: 'spacing', tokens: [{ name: 'spacing-8', value: '8px', source: 'new' }], meaning: [] },
  ],
  merges: [{ family: 'colour', into: '#333333', intoName: '--ink', values: [{ value: '#343434', uses: 1, from: ['src/features/people/card.css:1'] }] }],
};
const MAP = {
  asOf: null,
  app: 'src',
  screens: [
    {
      id: 'people', area: 'people', route: '/people', component: 'pages/people/People.tsx', roles: ['admin'],
      states: [
        { id: 'people-page', kind: 'page', reach: [], write: false },
        { id: 'filter', kind: 'filter', reach: [{ click: 'role=button[name=Filter]' }], write: false },
        { id: 'edit-form', kind: 'form', reach: [{ click: 'role=button[name=Edit]' }], write: true },
        { id: 'search', kind: 'filter', reach: [{ fill: '#q', value: 'a' }], write: false },
      ],
    },
    { id: 'orders', area: 'orders', route: '/orders', component: 'pages/orders/Orders.tsx', roles: ['admin'], states: [{ id: 'orders-page', kind: 'page', reach: [], write: false }] },
  ],
};
const FILES = {
  'package.json': { dependencies: { react: '19' } },
  '.delivery-skills/design-system.json': LAYER,
  '.delivery-skills/ui-map.json': MAP,
  '.delivery-skills/.artifacts.json': { 'ui-map': { path: '.delivery-skills/ui-map.json', at: '2026-01-01T00:00:00.000Z', commit: null } },
  'src/tokens/t.css': ':root { --ink: #333333; }\n',
  'src/ui/Button.tsx': 'export const Button = (props) => <button {...props} />;\n',
  'src/features/people/PersonCard.tsx': "import { Button } from '../../ui/Button';\nimport { label } from '../../pages/people/util';\nimport './card.css';\nexport const PersonCard = () => <div><button>{label}</button><button>Edit</button><input /><Button>Ok</Button></div>;\n",
  'src/features/people/card.css': '.c { color: #343434; margin: 13px; padding: 8px; }\n.d { color: #333333; }\n',
  'src/features/orders/OrderRow.tsx': 'export const OrderRow = () => <button>Open</button>;\n',
  'src/features/clean/Clean.tsx': "import { Button } from '../../ui/Button';\nexport const Clean = () => <Button>Ok</Button>;\n",
  'src/pages/people/People.tsx': "import { PersonCard } from '../../features/people/PersonCard';\nexport const People = () => <main><PersonCard /><button>Add</button></main>;\n",
  'src/pages/people/util.ts': "export const label = 'x';\n",
  'src/pages/orders/Orders.tsx': "import { OrderRow } from '../../features/orders/OrderRow';\nimport { Clean } from '../../features/clean/Clean';\nexport const Orders = () => <main><OrderRow /><Clean /></main>;\n",
  'src/pages/lost/Lost.tsx': 'export const Lost = () => <main><button>a</button><button>b</button></main>;\n',
  'out/proposal.json': PROPOSAL,
};

function ready(extra = {}) {
  const dir = project({ ...FILES, ...extra });
  const hash = run(dir, 'state.mjs', ['approve', 'design', '--out', 'out']).out.trim().split(' ').at(-1);
  write(dir, { 'out/chunks.json': { proposal: hash, chunks: [] } });
  return dir;
}
const areas = (dir, ...args) => run(dir, 'areas.mjs', [...args, '--out', 'out']);

test('domain chunks come first, the area with the fewest rows first in its layer, and a file with no row is in no chunk', () => {
  const dir = ready();
  const done = areas(dir);
  assert.deepEqual([done.code, done.all], [0, [
    'STATE: the proposal has no base or pattern component',
    'AREAS: 4 chunks — domain 2, pages 2',
    'MACHINE: areas.json has the path of the plugin on this computer — make it again on a different computer',
    'NO SCREEN: src/pages/lost/Lost.tsx',
    'NO TOKEN: 13px (spacing) in src/features/people/card.css',
    'NO COMPONENT: input in src/features/people/PersonCard.tsx',
    '',
  ].join('\n')]);
  const made = readJson(dir, 'out/areas.json');
  assert.match(made.proposal, /^[0-9a-f]{64}$/);
  assert.deepEqual(made.chunks.map((chunk) => [chunk.id, chunk.layer, chunk.area, chunk.files]), [
    ['domain/orders', 'domain', 'domain/orders', ['src/features/orders/OrderRow.tsx']],
    ['domain/people', 'domain', 'domain/people', ['src/features/people/PersonCard.tsx', 'src/features/people/card.css']],
    ['pages/people', 'pages', 'pages/people', ['src/pages/people/People.tsx']],
    ['pages/lost', 'pages', 'pages/lost', ['src/pages/lost/Lost.tsx']],
  ]);
  assert.deepEqual(made.chunks.map((chunk) => [chunk.title, chunk.stop ?? false]), [
    ['Migrate domain/orders — Stop 2 after this chunk', true],
    ['Migrate domain/people', false],
    ['Migrate pages/people', false],
    ['Migrate pages/lost', false],
  ]);
});

test('the does lines come from the meter rows; the screens are those that show a changed file; the verify lines are in order', () => {
  const dir = ready();
  areas(dir);
  const [stop, people, page, lost] = readJson(dir, 'out/areas.json').chunks;
  assert.deepEqual(people.does, [
    'Replace 2 raw `button` with `Button` in src/features/people/PersonCard.tsx.',
    'Replace 1 raw `input` in src/features/people/PersonCard.tsx with the base component for it. The layer file names none: stop and tell the owner.',
    'Move the import of `../../pages/people/util` in src/features/people/PersonCard.tsx to src/features/people/. A domain file must not import from pages.',
    'Replace `#343434` with `var(--ink)` in src/features/people/card.css.',
    'Replace `13px` in src/features/people/card.css with a token of the family spacing. The proposal has no token for this value: stop and tell the owner.',
    'Replace `8px` with `var(--spacing-8)` in src/features/people/card.css.',
    'Replace `#333333` with `var(--ink)` in src/features/people/card.css.',
  ]);
  assert.deepEqual([people.screens, people.walks], [['people'], [{ screen: 'people', state: 'edit-form' }, { screen: 'people', state: 'search' }]]);
  assert.deepEqual(people.verify, [
    `\`${DS}/measure.mjs check src/features/people/PersonCard.tsx src/features/people/card.css\` exits 0, and \`${DS}/areas.mjs rows domain/people --out out\` prints \`ROWS: 0\`.`,
    `\`${DS}/screens.mjs compare --named people --out out\` exits 0. In a wave, the command is \`${DS}/screens.mjs compare --named people --out out --wave <the screens of the other chunks of the wave>\`.`,
    'Walk the state `edit-form` of `people` and compare it with the screenshot of the audit.',
    'Walk the state `search` of `people` and compare it with the screenshot of the audit.',
    `\`${DS}/screens.mjs accept --named people --out out\` exits 0.`,
  ]);
  assert.deepEqual([page.screens, page.after], [['people'], ['domain/people']]);
  assert.deepEqual([lost.screens, lost.walks, lost.after], [[], [], undefined]);
  assert.deepEqual(lost.verify, [
    `\`${DS}/measure.mjs check src/pages/lost/Lost.tsx\` exits 0, and \`${DS}/areas.mjs rows pages/lost --out out\` prints \`ROWS: 0\`.`,
    `\`${DS}/screens.mjs compare --named '' --out out\` exits 0. In a wave, the command is \`${DS}/screens.mjs compare --named '' --out out --wave <the screens of the other chunks of the wave>\`.`,
  ]);
  assert.deepEqual([stop.stop, stop.verify[1].includes('--wave')], [true, false]);
});

const raw = (file) => ({ file, kind: 'element', detail: 'button', use: 'Button' });
const plain = { ...LAYER, exceptions: [] };

test('60 changed files of one area give 3 chunks by sub directory, and each chunk names the screens that show its files', () => {
  const file = (i) => `src/pages/big/${['a', 'b', 'c'][i % 3]}/F${String(i).padStart(2, '0')}.tsx`;
  const all = Array.from({ length: 60 }, (_, i) => file(i));
  const screens = [{ id: 'big', area: 'big', files: all, walks: [] }, { id: 'big-form', area: 'big', files: [file(2)], walks: ['w'] }];
  const made = areaList({ rows: [...all, 'src/pages/small/S.tsx'].map(raw), layer: plain, screens, proposal: PROPOSAL, out: 'out' });
  assert.deepEqual(made.chunks.map((chunk) => [chunk.id, chunk.files.length, chunk.screens, chunk.after]), [
    ['pages/big-1', 20, ['big'], undefined],
    ['pages/small', 1, [], undefined],
    ['pages/big-2', 20, ['big'], ['pages/big-1']],
    ['pages/big-3', 20, ['big', 'big-form'], ['pages/big-1', 'pages/big-2']],
  ]);
  assert.ok(made.chunks[0].files.every((name) => name.startsWith('src/pages/big/a/')));
  assert.equal(made.chunks[2].title, 'Migrate pages/big, part 2 of 3');
  assert.equal(made.lines[0], 'AREAS: 4 chunks — domain 0, pages 4');

  const flat = Array.from({ length: 60 }, (_, i) => raw(`src/pages/flat/F${String(i).padStart(2, '0')}.tsx`));
  assert.deepEqual(areaList({ rows: flat, layer: plain, screens: [], proposal: PROPOSAL, out: 'out' }).chunks.map((chunk) => chunk.files.length), [25, 25, 10]);
});

test('the area of a file is the area of the screens that show it; screens of two areas give shared, first in its layer; no screen gives the directory', () => {
  const [list, line, form, field, old, tag] = ['src/pages/app/list/List.tsx', 'src/pages/app/list/Line.tsx', 'src/pages/app/form/Form.tsx', 'src/pages/app/kit/Field.tsx', 'src/pages/app/old/Old.tsx', 'src/features/kit/Tag.tsx'];
  const screens = [
    { id: 'people-list', area: 'people', files: [list, line, field, tag], walks: [] },
    { id: 'people-form', area: 'people', files: [form, line], walks: ['save'] },
    { id: 'orders', area: 'orders', files: [field, tag], walks: [] },
    { id: 'help', files: [field], walks: [] },
  ];
  const made = areaList({ rows: [list, line, form, field, old, tag].map(raw), layer: plain, screens, proposal: PROPOSAL, out: 'out' });
  assert.deepEqual(made.chunks.map((chunk) => [chunk.id, chunk.area, chunk.files, chunk.screens]), [
    ['domain/shared', 'domain/shared', [tag], ['people-list', 'orders']],
    ['pages/shared', 'pages/shared', [field], ['people-list', 'orders', 'help']],
    ['pages/app', 'pages/app', [old], []],
    ['pages/people', 'pages/people', [form, line, list], ['people-list', 'people-form']],
  ]);
  assert.deepEqual(made.chunks.map((chunk) => chunk.title), [
    'Migrate domain/shared: the files change 2 screens — Stop 2 after this chunk',
    'Migrate pages/shared: the files change 3 screens',
    'Migrate pages/app',
    'Migrate pages/people',
  ]);
  assert.deepEqual(made.lines.filter((line) => line.startsWith('NO SCREEN')), [`NO SCREEN: ${old}`]);
});

test('the parts of shared start with the files that the fewest screens show', () => {
  const files = Array.from({ length: 30 }, (_, i) => `src/pages/kit/${i % 2 ? 'a' : 'b'}/F${String(i).padStart(2, '0')}.tsx`);
  const wide = [files[0], files[1], files[2]];
  const screens = [{ id: 'one', area: 'one', files, walks: [] }, { id: 'two', area: 'two', files, walks: [] }, { id: 'three', area: 'three', files: wide, walks: [] }];
  const made = areaList({ rows: files.map(raw), layer: plain, screens, proposal: PROPOSAL, out: 'out' });
  assert.deepEqual(made.chunks.map((chunk) => [chunk.title, chunk.files.length, chunk.screens]), [
    ['Migrate pages/shared, part 2 of 2: the files change 3 screens — Stop 2 after this chunk', 5, ['one', 'two', 'three']],
    ['Migrate pages/shared, part 1 of 2: the files change 2 screens', 25, ['one', 'two']],
  ]);
  assert.ok(wide.every((file) => made.chunks[0].files.includes(file)));
});

test('Stop 2 is after the smallest chunk that names a screen, and that chunk is first', () => {
  const files = ['src/pages/lost/A.tsx', 'src/pages/wide/B.tsx', 'src/pages/wide/C.tsx', 'src/pages/wide/D.tsx', 'src/pages/slim/E.tsx', 'src/pages/slim/F.tsx'];
  const screens = [{ id: 'wide', area: 'wide', files: files.slice(1, 4), walks: [] }, { id: 'slim', area: 'slim', files: files.slice(4), walks: [] }];
  const made = areaList({ rows: files.map(raw), layer: plain, screens, proposal: PROPOSAL, out: 'out' });
  assert.deepEqual(made.chunks.map((chunk) => [chunk.id, chunk.screens, chunk.stop ?? false]), [['pages/slim', ['slim'], true], ['pages/lost', [], false], ['pages/wide', ['wide'], false]]);
  assert.equal(made.chunks[0].title, 'Migrate pages/slim — Stop 2 after this chunk');
  const none = areaList({ rows: files.map(raw), layer: plain, screens: [], proposal: PROPOSAL, out: 'out' });
  assert.deepEqual(none.chunks.map((chunk) => [chunk.id, chunk.stop ?? false]), [['pages/lost', true], ['pages/slim', false], ['pages/wide', false]]);
});

test('a token has the form of the file that gets it: a function in a style file, a class in a template', () => {
  const proposal = { scales: [{ family: 'spacing', tokens: [{ name: 'spacing.m', value: '20px', source: 'existing' }, { name: '$gap', value: '8px', source: 'existing' }], meaning: [] }], merges: [{ family: 'spacing', into: '20px', intoName: 'spacing.m', values: [{ value: '21px', uses: 1, from: [] }] }] };
  const rows = [
    { file: 'src/pages/a/a.scss', kind: 'value', detail: 'margin: 20px 8px' },
    { file: 'src/pages/a/a.css', kind: 'value', detail: 'padding: 21px' },
    { file: 'src/pages/a/a.html', kind: 'value', detail: 'margin: 20px' },
    { file: 'src/pages/a/A.tsx', kind: 'value', detail: 'gap: 8px' },
  ];
  assert.deepEqual(areaList({ rows, layer: plain, screens: [], proposal, out: 'out' }).chunks[0].does, [
    'Replace `8px` with `$gap` in src/pages/a/A.tsx.',
    "Replace `21px` with `theme('spacing.m')` in src/pages/a/a.css.",
    'Replace `20px` in src/pages/a/a.html with a class of the theme key `spacing.m`.',
    "Replace `20px` with `theme('spacing.m')` in src/pages/a/a.scss.",
    'Replace `8px` with `$gap` in src/pages/a/a.scss.',
  ]);
});

test('a screen shows a dialog that a module of its component brings in and the frame of its route; it does not show the other pages of a route table', () => {
  const component = (name, selector) => `import { Component } from '@angular/core';\n@Component({ selector: '${selector}', templateUrl: './${selector}.component.html' })\nexport class ${name} {}\n`;
  const dir = project({
    'package.json': { dependencies: { '@angular/core': '19' } },
    '.delivery-skills/design-system.json': { roots: ['front'], layers: { pages: ['^front/apps/'] } },
    'front/tsconfig.base.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@dialogs/*": ["apps/desk/src/dialogs/*"] } } }',
    'front/apps/desk/src/tasks/tasks.component.ts': `import { openCopy } from '../dialogs/copy/copy.actions';\n${component('TasksComponent', 'tasks')}`,
    'front/apps/desk/src/tasks/tasks.component.html': '<button>Copy</button>\n',
    'front/apps/desk/src/tasks/tasks.module.ts': "import { NgModule } from '@angular/core';\nimport { RouterModule } from '@angular/router';\nimport { CopyModule } from '@dialogs/copy/copy.module';\nimport { TasksComponent } from './tasks.component';\nimport { ReportComponent } from '../report/report.component';\nimport { NoteService } from '../note/note.service';\nconst routes = [{ path: '', component: TasksComponent }, { path: 'report', component: ReportComponent }, { path: 'plan', loadChildren: () => import('../plan/plan.module') }];\nconst PARTS = [TasksComponent];\n@NgModule({ declarations: [...PARTS, ReportComponent], imports: [RouterModule.forChild(routes), CopyModule], providers: [NoteService] })\nexport class TasksModule {}\n",
    'front/apps/desk/src/desk.routes.ts': "import { FrameComponent } from './frame/frame.component';\nimport { HelpComponent } from './help/help.component';\nexport const routes: Routes = [\n  { path: 'help', component: HelpComponent },\n  { path: '', component: FrameComponent, children: [\n    { path: 'tasks', loadChildren: () => import('./tasks/tasks.module').then((m) => m.TasksModule) },\n    { path: 'plan', loadChildren: () => import('./plan/plan.module') },\n  ] },\n];\n",
    'front/apps/desk/src/frame/frame.component.ts': component('FrameComponent', 'frame'),
    'front/apps/desk/src/frame/frame.component.html': '<nav></nav><router-outlet></router-outlet>\n',
    'front/apps/desk/src/help/help.component.ts': component('HelpComponent', 'help'),
    'front/apps/desk/src/help/help.component.html': '<button>Help</button>\n',
    'front/apps/desk/src/report/report.component.ts': component('ReportComponent', 'report'),
    'front/apps/desk/src/report/report.component.html': '<button>Print</button>\n',
    'front/apps/desk/src/plan/plan.module.ts': "import { PlanComponent } from './plan.component';\n@NgModule({ declarations: [PlanComponent] })\nexport class PlanModule {}\n",
    'front/apps/desk/src/plan/plan.component.ts': component('PlanComponent', 'plan'),
    'front/apps/desk/src/plan/plan.component.html': '<button>Plan</button>\n',
    'front/apps/desk/src/note/note.service.ts': "import { NoteComponent } from './note.component';\nexport class NoteService {}\n",
    'front/apps/desk/src/note/note.component.ts': component('NoteComponent', 'note'),
    'front/apps/desk/src/note/note.component.html': '<button>Note</button>\n',
    'front/apps/desk/src/dialogs/copy/copy.actions.ts': 'export const openCopy = 1;\n',
    'front/apps/desk/src/dialogs/copy/copy.module.ts': "import { EffectsModule } from '@ngrx/effects';\nimport { CopyComponent } from './copy.component';\nimport { CopyEffects } from './copy.effects';\nimport { CopyFormComponent } from './form/copy-form.component';\n@NgModule({ declarations: [CopyComponent, CopyFormComponent], imports: [EffectsModule.forFeature([CopyEffects])] })\nexport class CopyModule {}\n",
    'front/apps/desk/src/dialogs/copy/copy.effects.ts': "import { CopyComponent } from './copy.component';\nexport class CopyEffects {}\n",
    'front/apps/desk/src/dialogs/copy/copy.component.ts': component('CopyComponent', 'copy'),
    'front/apps/desk/src/dialogs/copy/copy.component.html': '<copy-form></copy-form>\n',
    'front/apps/desk/src/dialogs/copy/form/copy-form.component.ts': component('CopyFormComponent', 'copy-form'),
    'front/apps/desk/src/dialogs/copy/form/copy-form.component.html': '<input />\n',
  });
  const map = { app: 'front/apps/desk', screens: [{ id: 'tasks', area: 'tasks', component: 'src/tasks/tasks.component.ts', states: [] }] };
  const [screen] = screensOf(dir, map, layerOrExit(dir));
  assert.equal(screen.area, 'tasks');
  assert.deepEqual(screen.files.map((file) => file.replace('front/apps/desk/src/', '')), [
    'dialogs/copy/copy.actions.ts', 'dialogs/copy/copy.component.html', 'dialogs/copy/copy.component.ts', 'dialogs/copy/copy.effects.ts', 'dialogs/copy/copy.module.ts',
    'dialogs/copy/form/copy-form.component.html', 'dialogs/copy/form/copy-form.component.ts',
    'frame/frame.component.html', 'frame/frame.component.ts',
    'note/note.component.html', 'note/note.component.ts', 'note/note.service.ts',
    'tasks/tasks.component.html', 'tasks/tasks.component.ts', 'tasks/tasks.module.ts',
  ]);
});

test('two components have one selector: a template shows the one of its module, or of a module that its module brings in, or that its script imports, or the nearest', () => {
  const component = (name, selector, template) => `@Component({ selector: '${selector}', template: \`${template}\` })\nexport class ${name} {}\n`;
  const module = (name, parts, brings = []) => `${[...parts, ...brings].map(([one, path]) => `import { ${one} } from '${path}';\n`).join('')}@NgModule({ declarations: [${parts.map(([one]) => one)}], imports: [${brings.map(([one]) => one)}] })\nexport class ${name} {}\n`;
  const dir = project({
    'package.json': { dependencies: { '@angular/core': '19' } },
    '.delivery-skills/design-system.json': { roots: ['src'], layers: { pages: ['^src/'] } },
    'src/tasks/tasks.component.ts': `import { KitTag } from '../kit/tag.component';\n${component('TasksComponent', 'tasks', '<page-head></page-head><data-grid></data-grid><side-note></side-note><name-tag></name-tag>')}`,
    'src/kit/tag.component.ts': component('KitTag', 'name-tag', '<i>kit</i>'),
    'src/tasks/tag/tag.component.ts': component('NearTag', 'name-tag', '<i>near</i>'),
    'src/tasks/head.component.ts': component('TasksHead', 'page-head', '<b>tasks</b>'),
    'src/tasks/tasks.module.ts': module('TasksModule', [['TasksComponent', './tasks.component'], ['TasksHead', './head.component']], [['GridModule', '../kit/grid/grid.module']]),
    'src/kit/grid/grid.component.ts': component('Grid', 'data-grid', '<i>grid</i>'),
    'src/kit/grid/grid.module.ts': module('GridModule', [['Grid', './grid.component']]),
    'src/old/grid.component.ts': component('OldGrid', 'data-grid', '<i>old</i>'),
    'src/old/old.module.ts': module('OldModule', [['OldGrid', './grid.component'], ['OldHead', './head.component']]),
    'src/old/head.component.ts': component('OldHead', 'page-head', '<b>old</b>'),
    'src/tasks/note/note.component.ts': component('Note', 'side-note', '<i>note</i>'),
    'src/plans/note.component.ts': component('PlanNote', 'side-note', '<i>plan</i>'),
  });
  const map = { app: 'src', screens: [{ id: 'tasks', component: 'tasks/tasks.component.ts', states: [] }] };
  assert.deepEqual(screensOf(dir, map, layerOrExit(dir))[0].files, [
    'src/kit/grid/grid.component.ts', 'src/kit/grid/grid.module.ts', 'src/kit/tag.component.ts', 'src/tasks/head.component.ts', 'src/tasks/note/note.component.ts', 'src/tasks/tasks.component.ts', 'src/tasks/tasks.module.ts',
  ]);
});

test('each screen shows the global style files that the build file of the app names, and the style files that a style file loads', () => {
  const dir = project({
    '.delivery-skills/design-system.json': { roots: ['front'], layers: { pages: ['^front/apps/'] } },
    'front/apps/desk/project.json': { targets: { build: { options: { index: 'apps/desk/src/index.html', styles: ['apps/desk/src/styles.scss', 'node_modules/kit/kit.css', 'apps/till/src/styles.scss'] } } } },
    'front/apps/desk/src/index.html': '<desk-root></desk-root>\n',
    'front/apps/desk/src/styles.scss': "@use 'sass:math';\n@use './styles/base';\n@import 'styles/forms', \"styles/lists.scss\";\n",
    'front/apps/desk/src/styles/_base.scss': '',
    'front/apps/desk/src/styles/forms/_index.scss': '',
    'front/apps/desk/src/styles/lists.scss': '',
    'front/apps/desk/src/styles/unused.scss': '',
    'front/apps/till/src/styles.scss': '',
    'front/apps/desk/src/tasks/tasks.component.ts': "@Component({ selector: 'tasks', template: '<b>a</b>', styleUrl: './tasks.component.scss' })\nexport class TasksComponent {}\n",
    'front/apps/desk/src/tasks/tasks.component.scss': "@use '../styles/part';\n",
    'front/apps/desk/src/styles/part.scss': '',
  });
  const map = { app: 'front/apps/desk', screens: [{ id: 'tasks', component: 'src/tasks/tasks.component.ts', states: [] }] };
  assert.deepEqual(screensOf(dir, map, layerOrExit(dir))[0].files.map((file) => file.replace('front/apps/desk/src/', '')), [
    'index.html', 'styles.scss', 'styles/_base.scss', 'styles/forms/_index.scss', 'styles/lists.scss', 'styles/part.scss', 'tasks/tasks.component.scss', 'tasks/tasks.component.ts',
  ]);
});

test('the same inputs give the same bytes, and the example is what the fixture gives', () => {
  const dir = ready();
  areas(dir);
  const first = readFileSync(join(dir, 'out/areas.json'), 'utf8');
  areas(dir);
  assert.equal(readFileSync(join(dir, 'out/areas.json'), 'utf8'), first);
  assert.doesNotMatch(first, /\d{4}-\d{2}-\d{2}T/);
  const example = JSON.parse(readFileSync(join(SKILL, 'examples/areas.json'), 'utf8'));
  const { proposal, ...rest } = JSON.parse(first.replaceAll(SCRIPTS, '/plugin/skills/design-system/scripts'));
  assert.match(example.proposal, /^[0-9a-f]{64}$/);
  assert.deepEqual({ chunks: example.chunks }, rest);
  assert.equal(readJson(dir, '.delivery-skills/.artifacts.json')['ds-areas'].path, 'out/areas.json');
});

test('no stable build, no map, wrong usage', () => {
  const dir = ready();
  const hash = readJson(dir, 'out/chunks.json').proposal;
  write(dir, { 'out/chunks.json': { proposal: hash, chunks: [{ id: 'component:src/ui/Button.tsx#Button', kind: 'component', components: [{ name: 'Button', file: 'src/ui/Button.tsx' }] }] } });
  assert.deepEqual([areas(dir).code, areas(dir).err], [1, 'STATE: not stable: Button (src/ui/Button.tsx)\n']);
  const noMap = ready({ '.delivery-skills/.artifacts.json': {} });
  assert.deepEqual([areas(noMap).code, areas(noMap).err], [1, 'COULD NOT RUN: no map of ui-audit — run the UI audit to step 4 first\n']);
  assert.equal(run(dir, 'areas.mjs', []).code, 2);
  assert.equal(run(dir, 'areas.mjs', ['rows', '--out', 'out']).code, 2);
});

test('rows gives the rows that the files of a chunk still have', () => {
  const dir = ready();
  areas(dir);
  assert.deepEqual([areas(dir, 'rows', 'domain/orders').code, areas(dir, 'rows', 'domain/orders').out], [1, 'ROW: src/features/orders/OrderRow.tsx element button\nROWS: 1\n']);
  write(dir, { 'src/features/orders/OrderRow.tsx': "import { Button } from '../../ui/Button';\nexport const OrderRow = () => <Button>Open</Button>;\n" });
  assert.deepEqual([areas(dir, 'rows', 'domain/orders').code, areas(dir, 'rows', 'domain/orders').out], [0, 'ROWS: 0\n']);
  assert.deepEqual([areas(dir, 'rows', 'nope').code, areas(dir, 'rows', 'nope').err], [2, 'AREAS: no chunk nope in areas.json\n']);
});

test('each raw element gets the component of its own matcher, one does line for each component', () => {
  const layer = { ...LAYER, components: [{ use: 'Checkbox', replaces: ['input[type=checkbox]'] }, { use: 'Input', replaces: ['input', 'textarea'] }, { use: null, replaces: ['select'] }] };
  const page = 'src/pages/people/People.tsx';
  const dir = project({ '.delivery-skills/design-system.json': layer, [page]: 'export const People = () => <main><input type="text" /><input type="checkbox" /><textarea /><select /><input /></main>;\n' });
  const rows = meterRows(dir, layerOrExit(dir));
  assert.deepEqual(rows.map((row) => [row.detail, row.matcher, row.use]), [['input', 'input', 'Input'], ['input', 'input[type=checkbox]', 'Checkbox'], ['textarea', 'textarea', 'Input'], ['select', 'select', null], ['input', 'input', 'Input']]);
  assert.deepEqual(areaList({ rows, layer: layerOrExit(dir), screens: [], proposal: PROPOSAL, out: 'out' }).chunks[0].does, [
    `Replace 3 raw \`input\`, \`textarea\` with \`Input\` in ${page}.`,
    `Replace 1 raw \`input[type=checkbox]\` with \`Checkbox\` in ${page}.`,
    `Replace 1 raw \`select\` in ${page} with the base component for it. The layer file names none: stop and tell the owner.`,
  ]);
});

test('a screen shows the Angular component that its template names by selector, and a template with no ./', () => {
  const component = (selector, template) => `import { Component } from '@angular/core';\n@Component({ selector: '${selector}', templateUrl: '${template}', styleUrls: ['${template.replace('html', 'css')}'], standalone: false })\nexport class C {}\n`;
  const dir = project({
    'package.json': { dependencies: { '@angular/core': '19' } },
    '.delivery-skills/design-system.json': { roots: ['src'], layers: { domain: ['^src/app/features/'], pages: ['^src/app/pages/'] } },
    'src/app/features/people/card.component.ts': component('app-card, [appCard]', 'card.component.html'),
    'src/app/features/people/card.component.html': '<app-badge></app-badge>\n',
    'src/app/features/people/card.component.css': '',
    'src/app/features/people/badge.component.ts': "@Component({ selector: 'app-badge', template: `<b>a</b>` })\nexport class Badge {}\n",
    'src/app/features/other/other.component.ts': "@Component({ selector: 'app-other', template: `<b>a</b>` })\nexport class Other {}\n",
    'src/app/pages/people/people.component.ts': component('app-people', './people.component.html'),
    'src/app/pages/people/people.component.html': '<div appCard></div>\n',
  });
  const map = { app: 'src', screens: [{ id: 'people', component: 'app/pages/people/people.component.ts', states: [] }] };
  assert.deepEqual(screensOf(dir, map, layerOrExit(dir))[0].files, [
    'src/app/features/people/badge.component.ts', 'src/app/features/people/card.component.css', 'src/app/features/people/card.component.html', 'src/app/features/people/card.component.ts',
    'src/app/pages/people/people.component.html', 'src/app/pages/people/people.component.ts',
  ]);
});

test('a screen shows a file that its page imports by an alias of tsconfig.app.json', () => {
  const dir = project({
    'tsconfig.json': '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }', 'tsconfig.app.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"] } } }',
    'src/features/people/Card.tsx': '', 'src/pages/people/People.tsx': "import { Card } from '@/features/people/Card';\n",
  });
  const map = { app: 'src', screens: [{ id: 'people', component: 'pages/people/People.tsx', states: [] }] };
  assert.deepEqual(screensOf(dir, map, layerOrExit(dir))[0].files, ['src/features/people/Card.tsx', 'src/pages/people/People.tsx']);
});
