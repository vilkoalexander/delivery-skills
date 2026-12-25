import assert from 'node:assert/strict';
import { test } from 'node:test';
import { difference, keyOf, lineOf, lookKeys, looks, noProps } from '../scripts/lib/census.mjs';

const GREY = '#757575|#ffffff|none|r4|14px|500|h36';
const SLATE = '#6a757b|#ffffff|none|r4|14px|500|h36';
const RED = '#d32f2f|#ffffff|none|r4|14px|500|h36';
const item = (type, sig, n = 1, source = 'raw') => ({ type, sig, source, n, text: 'Edit' });
const row = (census, more = {}) => ({ screen: 'people', state: 'default', role: 'admin', width: 1440, instance: 'local', status: 'ok', screenshot: 'admin/people/default@1440.png', census, geometry: [], ...more });
const MERGE = { id: 'colour-1', family: 'colour', into: '#6A757B', intoName: 'slate', values: [{ value: 'rgb(117, 117, 117)', props: ['background'] }] };
const finding = (rule, selector, more = {}) => ({ rule, selector, measured: 4, threshold: 8, sentence: 'a 2-line row leaves 4px between its text and its top edge (under 8px)', box: [0, 0, 10, 10], ...more });

test('keyOf names the instance, the screen, the state, the role and the width', () => {
  assert.equal(keyOf(row([])), 'local/people/default/admin/1440');
  assert.notEqual(keyOf(row([], { instance: 'staging' })), keyOf(row([])));
});

test('looks: the looks of each control type, with no count and no source', () => {
  const found = looks(row([item('button', GREY, 12), item('button', GREY, 1, 'ui-button'), item('button', SLATE), item('link', '#0000ee|400|underline')]));
  assert.deepEqual([...found].map(([type, set]) => [type, [...set]]), [['button', [GREY, SLATE]], ['link', ['#0000ee|400|underline']]]);
});

test('the same looks with another count of list rows and another source are the same', () => {
  const before = row([item('button', GREY, 12), item('heading', 'h1|24px|700|#111111')]);
  const after = row([item('heading', 'h1|24px|700|#111111'), item('button', GREY, 15, 'ui-button')]);
  assert.deepEqual(difference(before, after, []), { status: 'same', changes: [] });
});

test('a look that is gone while its type has another look is the same: the list can have no such record now', () => {
  assert.equal(difference(row([item('button', GREY), item('button', RED)]), row([item('button', GREY)]), []).status, 'same');
});

test('a control type that the capture has none of now is changed, and the line says what to do', () => {
  const found = difference(row([item('button', GREY), item('link', '#0000ee|400|plain')]), row([item('button', GREY)]), [MERGE]);
  assert.deepEqual(found, { status: 'changed', changes: [{ type: 'gone', was: 'link', now: null }] });
  assert.equal(lineOf(found.changes[0]), 'the type link is gone — if the list is empty now, capture again with records');
  assert.equal(difference(row([item('button', GREY), item('table', 'none|#000000|14px|500')]), row([]), []).changes.length, 2);
});

test('an ok row with no census is changed', () => {
  const found = difference(row([item('button', GREY)]), { ...row([]), census: undefined }, [MERGE]);
  assert.deepEqual([found.status, found.changes.map(lineOf)], ['changed', ['the capture has no census of the state']]);
  assert.equal(difference({ ...row([]), census: undefined }, row([item('button', GREY)]), []).reason, 'the baseline has no census of the state');
});

test('a merge explains a new look only from the old look that is gone', () => {
  const explained = { type: 'button', was: '#757575', now: '#6a757b', explainedBy: 'colour-1' };
  assert.deepEqual(difference(row([item('button', GREY), item('button', RED)]), row([item('button', GREY), item('button', SLATE)]), [MERGE]), { status: 'changed', changes: [{ type: 'button', was: '#d32f2f', now: '#6a757b' }] });
  assert.deepEqual(difference(row([item('button', GREY)]), row([item('button', GREY), item('button', SLATE)]), [MERGE]), { status: 'changed', changes: [{ type: 'button', was: '#757575', now: '#6a757b' }] });
  const round = '#6a757b|#ffffff|none|r8|14px|500|h36';
  assert.deepEqual(difference(row([item('button', GREY), item('button', round)]), row([item('button', SLATE), item('button', round)]), [MERGE]), { status: 'explained', changes: [explained] });
  assert.deepEqual(difference(row([item('button', '#111111|#ffffff|none|r4|14px|500|h36'), item('button', GREY)]), row([item('button', SLATE)]), [MERGE]), { status: 'explained', changes: [explained] });
});

test('a merge of one control type does not explain a value of another type', () => {
  const found = difference(row([item('button', GREY), item('heading', 'h1|24px|700|#111111')]), row([item('button', GREY), item('heading', 'h1|24px|700|#6a757b')]), [MERGE]);
  assert.deepEqual(found, { status: 'changed', changes: [{ type: 'heading', was: '#111111', now: '#6a757b' }] });
});

test('a merge value in rem, as a named weight or as another colour form explains', () => {
  const to = (sig, merge) => difference(row([item('button', GREY)]), row([item('button', sig)]), [merge]).status;
  assert.equal(to('#757575|#ffffff|none|r8|14px|500|h36', { id: 'r', family: 'radius', into: '0.5rem', values: [{ value: '0.25rem', props: ['radius'] }] }), 'explained');
  assert.equal(to('#757575|#ffffff|none|r4|16px|500|h36', { id: 'f', family: 'font-size', into: '1rem', values: [{ value: '0.875rem', props: ['font-size'] }] }), 'explained');
  assert.equal(to('#757575|#ffffff|none|r4|14px|700|h36', { id: 'w', family: 'font-weight', into: 'bold', values: [{ value: '500', props: ['font-weight'] }] }), 'explained');
  assert.equal(to('#757575|#fafafa|none|r4|14px|500|h36', { id: 'c', family: 'colour', into: '#FAFAFA', values: [{ value: '#FFF', props: ['color'] }] }), 'explained');
  assert.equal(to('#757575|#ffffff|none|r4|16px|500|h36', { id: 'f', family: 'radius', into: '16px', values: [{ value: '14px', props: ['radius'] }] }), 'changed');
});

test('on a shared instance the parts that follow the records are not compared; the style parts are', () => {
  const tall = '#757575|#ffffff|none|r4|14px|500|h52';
  const clipped = { geometry: [finding('text-clipped', 'td', { threshold: 0 })] };
  const cases = [
    [row([item('button', GREY)]), row([item('button', tall)])],
    [row([item('tab', GREY)]), row([item('tab', tall)])],
    [row([item('dialog', 'w600|r8|#ffffff')]), row([item('dialog', 'w601|r8|#ffffff')])],
    [row([item('button', GREY)]), row([item('button', GREY)], clipped)],
  ];
  for (const [before, after] of cases) assert.deepEqual([difference(before, after, [], { shared: true }).status, difference(before, after, []).status], ['same', 'changed']);
  const shared = (before, after) => difference(row([before]), row([after]), [], { shared: true }).changes;
  assert.deepEqual(shared(item('field', GREY), item('field', tall)), [{ type: 'field', was: 'h36', now: 'h52' }]);
  assert.deepEqual(shared(item('button', GREY), item('button', '#757575|#ffffff|none|r8|14px|500|h52')), [{ type: 'button', was: 'r4', now: 'r8' }]);
  assert.deepEqual(shared(item('dialog', 'w600|r8|#ffffff'), item('dialog', 'w601|r4|#ffffff')), [{ type: 'dialog', was: 'r8', now: 'r4' }]);
  assert.equal(difference(row([]), row([], { geometry: [finding('row-crowding', 'li')] }), [], { shared: true }).status, 'changed');
});

test('a new colour of a button is changed; a merge of that value into the new one explains it', () => {
  const [before, after] = [row([item('button', GREY, 12)]), row([item('button', SLATE, 15)])];
  assert.deepEqual(difference(before, after, []), { status: 'changed', changes: [{ type: 'button', was: '#757575', now: '#6a757b' }] });
  assert.deepEqual(difference(before, after, [MERGE]), { status: 'explained', changes: [{ type: 'button', was: '#757575', now: '#6a757b', explainedBy: 'colour-1' }] });
});

test('a merge in the other direction, or of another family, does not explain', () => {
  const [before, after] = [row([item('button', SLATE)]), row([item('button', GREY)])];
  assert.equal(difference(before, after, [MERGE]).status, 'changed');
  assert.equal(difference(row([item('button', GREY)]), row([item('button', SLATE)]), [{ ...MERGE, family: 'radius' }]).status, 'changed');
});

test('one explained change and one that no merge names is changed, with both', () => {
  const after = row([item('button', '#6a757b|#ffffff|none|r8|14px|500|h36')]);
  assert.deepEqual(difference(row([item('button', GREY)]), after, [MERGE]), {
    status: 'changed',
    changes: [{ type: 'button', was: '#757575', now: '#6a757b', explainedBy: 'colour-1' }, { type: 'button', was: 'r4', now: 'r8' }],
  });
});

test('a new look beside the old one is compared with the nearest look of the baseline', () => {
  const before = row([item('button', GREY), item('button', '#ffffff|#111111|#cccccc|r4|14px|400|h36')]);
  const after = row([...before.census, item('button', SLATE)]);
  assert.deepEqual(difference(before, after, []).changes, [{ type: 'button', was: '#757575', now: '#6a757b' }]);
});

test('a control type that the baseline does not have is changed, with no earlier value', () => {
  assert.deepEqual(difference(row([]), row([item('dialog', 'w400|r8|#ffffff')]), [MERGE]), { status: 'changed', changes: [{ type: 'dialog', was: null, now: 'w400|r8|#ffffff' }] });
});

test('a radius merge explains r4 to r8', () => {
  const merge = { id: 'radius-1', family: 'radius', into: '8px', values: [{ value: '4px', props: ['radius'] }] };
  const after = row([item('button', '#757575|#ffffff|none|r8|14px|500|h36')]);
  assert.equal(difference(row([item('button', GREY)]), after, [merge]).status, 'explained');
});

test('ok in the baseline and not reached now is unreached, with the reason of the capture', () => {
  const before = row([item('button', GREY)]);
  assert.deepEqual(difference(before, row(undefined, { status: 'UNREACHED', reason: 'locator role=tab[name=Roles] matched 0' }), []), { status: 'unreached', reason: 'locator role=tab[name=Roles] matched 0', changes: [] });
  assert.deepEqual(difference(before, undefined, []), { status: 'unreached', reason: 'this capture has no row of the state', changes: [] });
  assert.equal(difference(before, row(undefined, { status: 'WALK' }), []).reason, 'the state is WALK now');
});

test('a state that the baseline did not capture is not compared', () => {
  const after = row([item('button', SLATE)]);
  assert.deepEqual(difference(row(undefined, { status: 'UNREACHED', reason: 'no param' }), after, []), { status: 'not-compared', reason: 'the baseline did not reach the state: no param', changes: [] });
  assert.deepEqual(difference(row(undefined, { status: 'WALK' }), row(undefined, { status: 'WALK' }), []), { status: 'not-compared', reason: 'the capture does not walk a state', changes: [] });
  assert.equal(difference(row(undefined, { status: 'SKIPPED', reason: 'shared' }), after, []).status, 'not-compared');
  assert.deepEqual(difference(undefined, after, []), { status: 'not-compared', reason: 'the baseline has no row of the state', changes: [] });
});

test('a geometry finding of a kind that the baseline does not have is changed', () => {
  const before = row([item('button', GREY)]);
  const after = row([item('button', GREY)], { geometry: [finding('row-crowding', 'ul:nth-of-type(1) > li:nth-of-type(1)')] });
  assert.deepEqual(difference(before, after, [MERGE]), {
    status: 'changed',
    changes: [{ type: 'geometry', was: null, now: 'row-crowding at ul:nth-of-type(1) > li:nth-of-type(1): a 2-line row leaves 4px between its text and its top edge (under 8px)' }],
  });
});

test('the same kind of geometry finding on more rows, or at another selector, is the same', () => {
  const before = row([], { geometry: [finding('row-crowding', 'ul > li:nth-of-type(1)')] });
  const after = row([], { geometry: [finding('row-crowding', 'ui-list > ul > li:nth-of-type(1)', { measured: 5 }), finding('row-crowding', 'ui-list > ul > li:nth-of-type(2)')] });
  assert.equal(difference(before, after, []).status, 'same');
  const small = (measured) => row([], { geometry: [finding('small-hit-area', 'button:nth-of-type(1)', { measured, threshold: 32, sentence: `a control is ${measured}x${measured}px at 390px (under 32px)` })] });
  assert.equal(difference(small(24), small(24), []).status, 'same');
  assert.equal(difference(small(24), small(20), []).status, 'changed');
});

const merge = (...props) => ({ id: 'colour-1', family: 'colour', into: '#6a757b', values: [{ value: '#757575', props }] });
const OUTLINE = 'none|#757575|#757575|r4|14px|500|h36';

test('lookKeys: the properties and the class prefixes of a value as the parts of a look, for its family only', () => {
  assert.deepEqual(lookKeys('colour', { color: 2, 'border-top': 1, 'class:bg': 1, 'box-shadow': 3, fill: 1, 'outline-color': 1 }), ['background', 'border-color', 'color']);
  assert.deepEqual(lookKeys('colour', { 'background-color': 1, 'class:text': 1, 'class:!border': 1 }), ['background', 'border-color', 'color']);
  assert.deepEqual(lookKeys('colour', { 'border-left-color': 1, 'border-width': 1, 'class:border-b': 1 }), []);
  assert.deepEqual(lookKeys('colour', { 'border-block-start-color': 1 }), ['border-color']);
  assert.deepEqual(lookKeys('font-size', { 'class:text': 1, font: 1 }), ['font-size']);
  assert.deepEqual(lookKeys('radius', { 'border-radius': 1 }), ['radius']);
  assert.deepEqual(lookKeys('font-weight', { 'font-weight': 1, 'class:font': 1 }), ['font-weight']);
  assert.deepEqual(lookKeys('colour', { 'box-shadow': 3 }), []);
  assert.deepEqual(lookKeys('spacing', { padding: 3 }), []);
});

test('a merge explains a change only of a part that its value was used with', () => {
  const to = (sig, props) => difference(row([item('button', GREY)]), row([item('button', sig)]), [merge(...props)]);
  assert.equal(to(SLATE, ['background']).status, 'explained');
  assert.deepEqual(to(SLATE, ['color', 'border-color']), { status: 'changed', changes: [{ type: 'button', was: '#757575', now: '#6a757b' }] });
  assert.equal(to(SLATE, []).status, 'changed');
  const border = (props) => difference(row([item('button', '#ffffff|#111111|#757575|r4|14px|500|h36')]), row([item('button', '#ffffff|#111111|#6a757b|r4|14px|500|h36')]), [merge(...props)]).status;
  assert.deepEqual([border(['color']), border(['background']), border(['border-color'])], ['changed', 'changed', 'explained']);
});

test('a border with the colour of the text is explained by the merge of the text colour', () => {
  const after = (border) => row([item('button', `none|#6a757b|${border}|r4|14px|500|h36`)]);
  assert.deepEqual(difference(row([item('button', OUTLINE)]), after('#6a757b'), [merge('color')]), {
    status: 'explained',
    changes: [{ type: 'button', was: '#757575', now: '#6a757b', explainedBy: 'colour-1' }],
  });
  assert.equal(difference(row([item('button', 'none|#111111|#757575|r4|14px|500|h36')]), row([item('button', 'none|#222222|#6a757b|r4|14px|500|h36')]), [merge('color')]).status, 'changed');
});

test('a merge with no properties explains nothing, and noProps says that the proposal is old', () => {
  const old = { id: 'colour-1', family: 'colour', into: '#6a757b', values: [{ value: '#757575' }] };
  assert.equal(difference(row([item('button', GREY)]), row([item('button', SLATE)]), [old]).status, 'changed');
  assert.deepEqual([noProps([old]), noProps([merge()]), noProps([merge('color'), old]), noProps([])], [true, false, true, false]);
});

const sized = (type, sig, height, width = 'fixed') => ({ ...item(type, sig), sizing: { width, height } });
const TALL = '#757575|#ffffff|none|r4|14px|500|h52';
const onShared = (before, after) => difference(row([before]), row([after]), [], { shared: true });

test('on a shared instance a size that the stylesheet fixes is compared, for each control type', () => {
  for (const type of ['button', 'tab', 'field', 'select', 'check']) {
    assert.deepEqual(onShared(sized(type, GREY, 'fixed'), sized(type, TALL, 'fixed')), { status: 'changed', changes: [{ type, was: 'h36', now: 'h52' }] }, type);
  }
  assert.deepEqual(onShared(sized('dialog', 'w600|r8|#ffffff', 'content', 'fixed'), sized('dialog', 'w640|r8|#ffffff', 'content', 'fixed')).changes, [{ type: 'dialog', was: 'w600', now: 'w640' }]);
});

test('on a shared instance a size that follows the content on one side is not compared; the style parts are', () => {
  for (const type of ['button', 'tab', 'field', 'select', 'check']) {
    for (const [was, now] of [['content', 'content'], ['fixed', 'content'], ['content', 'fixed']]) {
      assert.equal(onShared(sized(type, GREY, was), sized(type, TALL, now)).status, 'same', `${type} ${was} ${now}`);
    }
  }
  assert.equal(onShared(sized('dialog', 'w600|r8|#ffffff', 'fixed', 'content'), sized('dialog', 'w640|r8|#ffffff', 'fixed', 'content')).status, 'same');
  assert.deepEqual(onShared(sized('field', GREY, 'content'), sized('field', '#757575|#ffffff|none|r8|14px|500|h52', 'content')).changes, [{ type: 'field', was: 'r4', now: 'r8' }]);
  assert.equal(difference(row([sized('button', GREY, 'content')]), row([sized('button', TALL, 'content')]), []).status, 'changed');
});

test('a look of two controls has a fixed size only when each of them has', () => {
  const both = (height) => row([sized('button', GREY, 'fixed'), { ...sized('button', GREY, height), source: 'ui-button' }]);
  const after = row([sized('button', TALL, 'fixed')]);
  assert.deepEqual([difference(both('fixed'), after, [], { shared: true }).status, difference(both('content'), after, [], { shared: true }).status], ['changed', 'same']);
});

test('a capture with no sizing on one side is compared as before', () => {
  assert.equal(onShared(item('button', GREY), sized('button', TALL, 'fixed')).status, 'same');
  assert.equal(onShared(sized('field', GREY, 'content'), item('field', TALL)).status, 'changed');
  assert.equal(onShared(item('dialog', 'w600|r8|#ffffff'), sized('dialog', 'w640|r8|#ffffff', 'fixed', 'fixed')).status, 'same');
});

test('on a shared instance a finding that follows the text is not compared: a note of 3 lines, the width of a control', () => {
  const lines = finding('note-in-row-weight', 'p', { measured: 4, threshold: 3, sentence: 'a note in a row runs 4 lines at 1440px (3 or more)' });
  const weight = finding('note-in-row-weight', 'p', { measured: 0.01, threshold: 0.15, sentence: 'a note in a row reads at the weight of the name: lightness 0.010 from it (under 0.15) at 1.00 of its size' });
  const small = (w, h) => finding('small-hit-area', 'a', { measured: Math.min(w, h), threshold: 32, sentence: `a control is ${w}x${h}px at 390px (under 32px)` });
  const found = (was, now, shared = true) => difference(row([], { geometry: was }), row([], { geometry: now }), [], { shared }).status;
  assert.deepEqual([found([], [lines]), found([], [lines], false), found([], [weight])], ['same', 'changed', 'changed']);
  assert.deepEqual([found([], [small(18, 40)]), found([], [small(18, 40)], false)], ['same', 'changed']);
  assert.deepEqual([found([small(40, 24)], [small(18, 24)]), found([small(40, 24)], [small(18, 24)], false)], ['same', 'changed']);
  assert.deepEqual([found([small(40, 24)], [small(40, 20)]), found([], [small(18, 24)])], ['changed', 'changed']);
});
