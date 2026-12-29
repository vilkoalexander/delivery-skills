import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const pages = ['wide', 'key', 'fetch500', 'twice', 'ok', 'expire'];

// signIn: more keys for the sign-in of the layer; null for a layer with no sign-in.
export function makeProject({ url, shared = false, map, ready = 'body', accounts, instances, viewports, signIn = {} }) {
  const dir = mkdtempSync(join(tmpdir(), 'ui-audit-capture-'));
  mkdirSync(join(dir, '.delivery-skills'), { recursive: true });
  writeFileSync(join(dir, '.delivery-skills/verify.md'), `# Verify recipe\n\nSurface: web app at ${url}\n`);
  const layer = {
    ...(viewports ? { viewports } : {}),
    instances: instances ?? [{ name: 'local', url, shared }],
    accounts: accounts ?? [{ role: 'admin', instance: 'local', userEnv: 'UI_AUDIT_TEST_USER', passwordEnv: 'UI_AUDIT_TEST_PASSWORD' }],
    ...(signIn ? { signIn: { url: '/login.html', fill: { '#user': '$USER', '#pass': '$PASSWORD' }, submit: 'role=button[name=Submit]', ready, ...signIn } } : {}),
  };
  writeFileSync(join(dir, '.delivery-skills/ui-audit.json'), `${JSON.stringify(layer, null, 2)}\n`);
  writeFileSync(join(dir, 'page.html'), '<p>component</p>\n');
  const mapPath = join(dir, '.delivery-skills/ui-map.json');
  writeFileSync(mapPath, JSON.stringify(map ?? siteMap(), null, 2));
  return { dir, mapPath };
}

export const screenOf = (id, extra = {}) => ({
    id,
    area: 'site',
    route: `/${id}.html`,
    params: {},
    component: 'page.html',
    roles: ['admin'],
    states: [{ id: 'default', kind: 'page', reach: [], write: false }],
    ...extra,
  });

export function siteMap() {
  const screen = screenOf;
  const withState = (id, state) => screen(id, { states: [{ id: 'default', kind: 'page', reach: [], write: false }, state] });
  return {
    asOf: null,
    app: '.',
    screens: [
      ...pages.map((id) => (id === 'twice'
        ? withState(id, { id: 'open', kind: 'dialog', reach: [{ click: 'role=button[name=Open]' }], write: false })
        : id === 'ok'
          ? withState(id, { id: 'save', kind: 'form', reach: [{ click: 'role=heading[name=All good]' }], write: true })
          : screen(id))),
      screen('param', { route: '/people/:id' }),
    ],
  };
}
