import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyRequest,
  isSignedOut,
  overflowScript,
  rawKeys,
  resultPath,
} from '../scripts/checks.mjs';
import * as checks from '../scripts/checks.mjs';

// Default i18nKeyPatterns, copied from skills/ui-audit/scripts/layer.mjs (layer.mjs has no exports).
const patterns = ['^[A-Z0-9_]+(\\.[A-Z0-9_]+)+$', '[a-z]+\\.[a-z]+\\.[a-z_.]+'];

test('rawKeys finds upper and lower dotted keys', () => {
  assert.deepEqual(rawKeys(['PEOPLE.LIST.TITLE', 'people.list.title'], patterns).sort(), [
    'PEOPLE.LIST.TITLE',
    'people.list.title',
  ]);
});

test('rawKeys ignores e.g., versions and prose', () => {
  assert.deepEqual(rawKeys(['e.g.', 'v1.2.3', 'Hello world, this is plain text.'], patterns), []);
});

test('rawKeys returns each key once', () => {
  assert.deepEqual(rawKeys(['PEOPLE.LIST.TITLE', 'PEOPLE.LIST.TITLE'], patterns), ['PEOPLE.LIST.TITLE']);
});

test('isSignedOut: path with query', () => assert.equal(isSignedOut('/login?returnUrl=x', '/login'), true));
test('isSignedOut: absolute url', () => assert.equal(isSignedOut('https://h/login', '/login'), true));
test('isSignedOut: other page', () => assert.equal(isSignedOut('/people', '/login'), false));
test('isSignedOut: no sign-in url', () => assert.equal(isSignedOut('/login', null), false));

const opts = { signInUrl: '/login', ignoreHosts: ['analytics.example.com'] };

test('classifyRequest: 503 is 5xx', () => {
  const r = classifyRequest({ url: 'https://h/api/a', status: 503 }, opts);
  assert.equal(r.kind, '5xx');
  assert.equal(r.status, 503);
});
test('classifyRequest: 404 is 4xx', () => {
  assert.equal(classifyRequest({ url: 'https://h/api/a', status: 404 }, opts).kind, '4xx');
});
test('classifyRequest: net::ERR_ABORTED is not reported', () => {
  assert.equal(classifyRequest({ url: 'https://h/api/a', failure: 'net::ERR_ABORTED' }, opts), null);
});
test('classifyRequest: other failures are still reported', () => {
  assert.notEqual(classifyRequest({ url: 'https://h/api/a', failure: 'net::ERR_CONNECTION_REFUSED' }, opts), null);
});
test('classifyRequest: 200 is null', () => {
  assert.equal(classifyRequest({ url: 'https://h/api/a', status: 200 }, opts), null);
});
test('classifyRequest: 401 on sign-in url is null', () => {
  assert.equal(classifyRequest({ url: 'https://h/login', status: 401 }, opts), null);
});
test('classifyRequest: ignored host is null', () => {
  assert.equal(classifyRequest({ url: 'https://analytics.example.com/c', status: 500 }, opts), null);
});

test('resultPath', () => assert.equal(resultPath('people', 'default', 'admin', 390), 'admin/people/default@390'));

test('overflowScript is a function body that compiles', () => {
  assert.equal(typeof overflowScript, 'string');
  assert.ok(overflowScript.length > 0);
  assert.doesNotThrow(() => new Function(overflowScript));
});

test('rawKeys ignores numbers, dates, files, emails, urls and prose', () => {
  const texts = [
    '1.2', '12.50', '23.12.2026', '1.2.3', 'U.S.A', 'app.component.ts', 'john@example.co.uk',
    'https://www.example.com/x', 'See app.component.ts for details', 'Hello world. Next sentence.',
  ];
  for (const text of texts) assert.deepEqual(rawKeys([text], patterns), [], text);
});

test('classifyRequest works without options', () => {
  assert.doesNotThrow(() => classifyRequest({ url: 'https://h/a', status: 200 }));
  assert.equal(classifyRequest({ url: 'https://h/a', status: 200 }), null);
});
test('classifyRequest: data and blob urls with a failure are null', () => {
  assert.equal(classifyRequest({ url: 'data:image/png;base64,AA', failure: 'net::ERR_ABORTED' }, opts), null);
  assert.equal(classifyRequest({ url: 'blob:http://h/uuid', failure: 'net::ERR_ABORTED' }, opts), null);
});
test('classifyRequest: ignoreHosts matches a host with a port', () => {
  assert.equal(
    classifyRequest({ url: 'http://localhost:4200/x', status: 500 }, { signInUrl: '/login', ignoreHosts: ['localhost'] }),
    null,
  );
});

test('isSignedOut: trailing slash', () => assert.equal(isSignedOut('/login/', '/login'), true));
test('isSignedOut: hash route is not the sign-in route', () => assert.equal(isSignedOut('/#/people', '/#/login'), false));
test('isSignedOut: hash sign-in route with query', () => assert.equal(isSignedOut('/#/login?x=1', '/#/login'), true));

test('stylesScript is a function body that compiles', () => {
  assert.equal(typeof checks.stylesScript, 'string');
  assert.ok(checks.stylesScript.length > 0);
  assert.doesNotThrow(() => new Function(checks.stylesScript));
});

test('standIns finds filler, an unfilled template and a bare empty value, each once', () => {
  const texts = ['Lorem ipsum dolor', 'TBD', 'TODO: copy', '{{ user.name }}', '{name}', '[price]', 'undefined', 'NaN', 'x [object Object]', 'TBD'];
  assert.deepEqual(checks.standIns(texts), [...new Set(texts)]);
});

test('standIns ignores prose that holds the same words', () => {
  for (const text of ['TODO list app', 'The value is undefined here.', 'nullable', '[1]', 'Hello {world} and more', 'Null Island']) assert.deepEqual(checks.standIns([text]), [], text);
});

test('the interaction scripts are function bodies that compile', () => {
  for (const body of [checks.geometryScript, checks.focusStartScript, checks.focusStepScript, checks.hoverStartScript, checks.hoverStepScript(0), checks.interactEndScript]) assert.doesNotThrow(() => new Function(body));
});
