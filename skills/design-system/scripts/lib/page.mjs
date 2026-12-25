import { LAYERS } from './layer.mjs';
import { colourPlace, px } from './scales.mjs';
import { esc } from './io.mjs';

// A value goes into a style only when it is a colour or a length that the script made.
const colour = (value) => (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value) ? value : 'transparent');
const from = (list) => `<span class="from">${esc([].concat(list ?? []).slice(0, 3).join(', '))}</span>`;
const table = (head, rows) => (rows.length ? `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="none">None.</p>');
const swatch = (value) => `<span class="swatch" style="background:${colour(value)}"></span>`;

const CSS = `
:root { color-scheme: light dark; --bg: #ffffff; --fg: #1b1b1f; --muted: #6b6b76; --line: #dcdce2; --card: #f6f6f8; }
@media (prefers-color-scheme: dark) { :root { --bg: #17171a; --fg: #ececf1; --muted: #9a9aa6; --line: #34343c; --card: #202026; } }
* { box-sizing: border-box; }
body { margin: 0; padding: 32px 24px 64px; background: var(--bg); color: var(--fg); font: 15px/1.5 system-ui, sans-serif; }
main { max-width: 1040px; margin: 0 auto; }
h1 { font-size: 26px; margin: 0 0 4px; text-wrap: balance; }
h2 { font-size: 19px; margin: 40px 0 12px; padding-top: 16px; border-top: 1px solid var(--line); }
h3 { font-size: 15px; margin: 24px 0 8px; }
p { margin: 0 0 12px; max-width: 70ch; }
.muted, .from, .none { color: var(--muted); }
.from { font-size: 12px; font-family: ui-monospace, monospace; overflow-wrap: anywhere; }
.counts { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-top: 20px; }
.count { background: var(--card); border-radius: 8px; padding: 12px 14px; }
.count b { display: block; font-size: 24px; font-variant-numeric: tabular-nums; }
.tokens { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
.token { border: 1px solid var(--line); border-radius: 8px; padding: 10px; min-width: 0; }
.token .swatch { display: block; width: 100%; height: 44px; margin-bottom: 8px; }
.swatch { display: inline-block; width: 28px; height: 18px; border-radius: 4px; border: 1px solid var(--line); vertical-align: middle; }
.bar { display: block; height: 10px; max-width: 100%; background: var(--fg); border-radius: 2px; margin-bottom: 8px; }
.name { font-weight: 600; overflow-wrap: anywhere; }
.new { font-size: 11px; border: 1px solid var(--line); border-radius: 99px; padding: 0 6px; margin-left: 4px; color: var(--muted); }
code { font-family: ui-monospace, monospace; font-size: 13px; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; vertical-align: top; padding: 6px 12px 6px 0; border-bottom: 1px solid var(--line); }
th { font-size: 12px; color: var(--muted); font-weight: 600; }
td { font-variant-numeric: tabular-nums; }
.lead { background: var(--card); border-radius: 10px; padding: 16px 18px 6px; margin: 16px 0 8px; }
.decide { padding-left: 20px; } .decide li { margin-bottom: 6px; } a { color: inherit; }
.decision { border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px 6px; margin-bottom: 12px; }
.ba { display: flex; flex-wrap: wrap; gap: 16px; align-items: center; margin-bottom: 12px; }
.side { display: flex; flex-direction: column; gap: 8px; min-width: 0; } .arrow { color: var(--muted); font-size: 13px; }
.label { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
.big { display: inline-block; width: 72px; height: 44px; border-radius: 6px; border: 1px solid var(--line); vertical-align: middle; margin-right: 8px; }
.big.line { border: 2px solid var(--fg); } .aa { vertical-align: middle; margin-right: 8px; line-height: 1.1; }
.side .bar { display: inline-block; vertical-align: middle; margin: 0 8px 0 0; }
.dot { display: inline-block; width: 14px; height: 14px; border-radius: 3px; border: 1px solid var(--line); margin: 2px 2px 0 0; }
.values { font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
details { margin-bottom: 10px; } summary { cursor: pointer; color: var(--muted); font-size: 13px; }
.fold { border: 1px solid var(--line); border-radius: 8px; padding: 10px 14px; } .fold > summary { color: var(--fg); font-size: 15px; font-weight: 600; }
`;

const PLAIN = { colour: 'Colours', 'font-family': 'Typefaces', 'font-size': 'Text sizes', 'font-weight': 'Text weights', 'line-height': 'Line heights', 'letter-spacing': 'Letter spacing', spacing: 'Gaps and padding', radius: 'Corner radius', 'border-width': 'Border widths', shadow: 'Shadows', opacity: 'Opacity', 'z-index': 'Stacking order', breakpoint: 'Screen widths', duration: 'Animation times', easing: 'Animation curves' };
const LENGTH = new Set(['spacing', 'radius', 'font-size', 'line-height', 'breakpoint', 'border-width']);
const plain = (family) => PLAIN[family] ?? family;
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const size = (value) => (/[a-z]/.test(String(value)) ? px(value) : null);
const fresh = (t) => (t.source === 'new' ? '<span class="new">new</span>' : '');
const where = (list) => { const all = [].concat(list ?? []); return all.length ? `<details><summary>Where: ${many(all.length, 'place')}</summary><span class="from">${all.map(esc).join('<br>')}</span></details>` : ''; };

// One value as a picture: what a person sees, then the value as text.
function picture(family, value) {
  const n = LENGTH.has(family) ? size(value) : null;
  const shape = family === 'colour' ? `<span class="big" style="background:${colour(value)}"></span>`
    : family === 'font-size' && n !== null ? `<span class="aa" style="font-size:${Math.min(48, n)}px">Aa</span>`
      : family === 'radius' && n !== null ? `<span class="big line" style="border-radius:${Math.min(28, n)}px"></span>`
        : n !== null ? `<span class="bar" style="width:${Math.min(160, Math.max(2, n))}px"></span>` : '';
  return `${shape}<code>${esc(value)}</code>${n !== null && !/px$/.test(String(value)) ? ` <span class="muted">= ${n}px</span>` : ''}`;
}

// `decisions` is the list of decisions.json: it gives the reason of a merge and the near values that stay apart.
export function page(proposal, decisions = []) {
  const reason = new Map(decisions.map((d) => [d.id, d.reason]));
  const why = (id) => (reason.get(id) ? `<p class="why"><b>Why:</b> ${esc(reason.get(id))}</p>` : '');
  const scalesAll = proposal.scales.filter((one) => one.tokens.length || one.single.length);
  const changed = proposal.contracts.filter((c) => c.drop.length || c.untyped.length || Object.keys(c.renamed ?? {}).length);

  const same = (m) => LENGTH.has(m.family) && size(m.into) !== null && m.values.every((v) => size(v.value) === size(m.into));
  const seen = proposal.merges.map((m) => `<div class="decision"><div class="ba"><div class="side"><span class="label">Today</span>${m.values.map((v) => `<div>${picture(m.family, v.value)}<br><span class="muted">${many(v.uses, 'place')}${v.source === 'existing' ? ` · the name <code>${esc(v.name)}</code> goes away` : ''}</span></div>`).join('')}</div><div class="arrow">becomes</div><div class="side"><span class="label">After</span><div>${picture(m.family, m.into)}<br><span class="muted">${m.intoName ? `<code>${esc(m.intoName)}</code> · ` : ''}${m.intoUses ? `already in ${many(m.intoUses, 'place')}` : 'a new step'}</span></div></div></div><p><b>${esc(plain(m.family))}:</b> ${same(m) ? `the same size, written in another unit. Nothing changes on screen; ${many(m.uses, 'place gets', 'places get')} the name.` : `${many(m.uses, 'place changes', 'places change')} on screen.`}${m.rule ? ` This move puts the value on ${esc(m.rule)}.` : ''}</p>${why(m.question ?? m.id)}${where(m.values.flatMap((v) => v.from))}</div>`).join('');

  const duplicate = proposal.merged.map((e) => `<div class="decision"><p><b>Two components do one job.</b> <code>${esc(e.keep.name)}</code> stays. ${e.others.map((o) => `<code>${esc(o.name)}</code>${o.usedBy !== undefined ? ` (used in ${many(o.usedBy, 'file')})` : ''}`).join(', ')} ${e.others.length === 1 ? 'is' : 'are'} replaced by it.</p>${why(e.id)}${where([e.keep.file, ...e.others.map((o) => o.file)])}</div>`).join('');
  const split = proposal.split.map((e) => `<div class="decision"><p><b>A shared component knows the product.</b> <code>${esc(e.component)}</code> is a shared component, but it imports product code: ${e.imports.map((name) => `<code>${esc(name)}</code>`).join(', ')}. It is split into a shared part and a product part.</p>${why(e.id)}${where(e.file)}</div>`).join('');
  const created = proposal.created.map((e) => `<div class="decision"><p><b>A raw element with no component.</b> <code>${esc(e.matcher)}</code> is written by hand in ${many(e.uses, 'place')}. It gets one shared component.</p>${why(e.id)}${where(e.files)}</div>`).join('');
  const contractRows = (list) => table(['Component', 'Variants', 'Required states', 'Inputs to remove', 'From'], list.map((entry) => [esc(entry.component), Object.entries(entry.variants).map(([input, values]) => `<code>${esc(input)}</code>: ${esc(values.join(', '))}${entry.renamed?.[input] ? ` <span class="from">was ${esc(Object.keys(entry.renamed[input]).join(', '))}</span>` : ''}`).join('<br>') || '<span class="none">none</span>', esc(entry.states.join(', ')), esc([...entry.drop, ...entry.untyped].join(', ')) || '<span class="none">none</span>', from(entry.from)]));

  const byPlace = (a, b) => colourPlace(a.value)[0] - colourPlace(b.value)[0] || colourPlace(a.value)[1] - colourPlace(b.value)[1];
  const ordered = (one) => (one.family === 'colour' ? [...one.tokens].sort(byPlace) : one.tokens);
  const strip = (one) => (one.family === 'colour' ? ordered(one).map((t) => `<span class="dot" style="background:${colour(t.value)}"></span>`).join('') : `<span class="values">${one.tokens.slice(0, 24).map((t) => esc(t.value)).join(' · ')}${one.tokens.length > 24 ? ' …' : ''}</span>`);
  const count = (one, test) => one.tokens.filter(test).length;
  const summary = table(['What', 'Values', 'Had a name', 'Get a name', 'Named, not used', 'Used one time'], scalesAll.map((one) => [`<b>${esc(plain(one.family))}</b>`, `${one.tokens.length}<br>${strip(one)}`, count(one, (t) => t.source !== 'new'), count(one, (t) => t.source === 'new'), count(one, (t) => t.uses === 0), one.single.length]));

  const total = (pick) => scalesAll.reduce((sum, one) => sum + pick(one), 0);
  const unused = scalesAll.flatMap((one) => one.tokens.filter((t) => t.uses === 0).map((t) => t.name));
  const faces = (proposal.scales.find((one) => one.family === 'font-family')?.tokens ?? []).map((t) => String(t.value).split(',')[0].trim());
  const apart = decisions.filter((d) => d.choice === 'keep-both' && d.id.startsWith('near:'));
  const notes = [
    total((one) => count(one, (t) => t.source === 'new')) ? `<b>${many(total((one) => count(one, (t) => t.source === 'new')), 'value')}</b> are in the code with no name today. Each gets a name made by rule, like <code>grey-300</code> or <code>spacing-10</code>. The value stays the same.` : '',
    unused.length ? `<b>${many(unused.length, 'named value')}</b> ${unused.length === 1 ? 'is' : 'are'} not used anywhere, for example ${unused.slice(0, 4).map((name) => `<code>${esc(name)}</code>`).join(', ')}. They stay; tell me to drop them.` : '',
    total((one) => one.single.length) ? `<b>${many(total((one) => one.single.length), 'value')}</b> ${total((one) => one.single.length) === 1 ? 'is' : 'are'} used only one time. A value with one use gets no name and stays as it is.` : '',
    faces.length > 1 && new Set(faces).size < faces.length ? `<b>${many(faces.length, 'font list')}</b> start with the same typeface. They are kept as they are; say if they must be one.` : '',
    apart.length ? `<b>${many(apart.length, 'group')}</b> of near values were looked at and kept apart. The reasons are in the full list.` : '',
    total((one) => one.nearNotShown ?? 0) ? `<b>${many(total((one) => one.nearNotShown ?? 0), 'group')}</b> of near values were not looked at.` : '',
    total((one) => one.rolesNotAsked ?? 0) ? `<b>${many(total((one) => one.rolesNotAsked ?? 0), 'colour')}</b> have no clear use (text, surface or border) and got none.` : '',
  ].filter(Boolean);

  const sample = (family, t) => (family === 'font-family' ? `<div style="font-family:${esc(t.value)};font-size:22px">Aa Bb 123</div>` : family === 'font-size' && px(t.value) !== null ? `<div style="font-size:${Math.min(48, px(t.value))}px;line-height:1.1">Aa</div>` : family === 'font-weight' ? `<div style="font-weight:${esc(t.value)};font-size:18px">Aa Bb</div>` : family === 'opacity' ? `<span class="bar" style="width:60px;opacity:${esc(t.value)}"></span>` : '');
  const token = (family, t) => `<div class="token">${family === 'colour' ? swatch(t.value) : LENGTH.has(family) && size(t.value) !== null ? `<span class="bar" style="width:${Math.min(160, Math.max(2, px(t.value)))}px"></span>` : ''}${sample(family, t)}<div class="name">${esc(t.name)}${fresh(t)}</div><div><code>${esc(t.value)}</code> · ${esc(t.uses)} uses</div>${from(t.from)}</div>`;
  const roles = (one) => ['text', 'surface', 'border'].map((role) => [role, one.meaning.filter((m) => (m.role ?? String(m.name).replace(/-\d+$/, '')) === role)]).filter(([, list]) => list.length).map(([role, list]) => `<p class="muted">Used as ${role}: ${list.map((m) => `${m.value ? `${swatch(m.value)} ` : ''}<code>${esc(m.token)}</code>`).join(', ')}</p>`).join('');
  const scales = scalesAll.map((one) => `<h3>${esc(plain(one.family))} · ${many(one.tokens.length, 'value')}</h3><div class="tokens">${ordered(one).map((t) => token(one.family, t)).join('')}</div>${roles(one)}`
    + (one.single.length ? `<p class="muted">Used one time, no name: ${one.single.map((s) => `<code>${esc(s.value)}</code>`).join(', ')}</p>` : '')
    + (one.nearNotShown ? `<p class="muted">${esc(one.nearNotShown)} more groups of near values were not asked about.</p>` : '')).join('');
  const sized = (value) => (size(value) !== null ? `${px(value)}px` : null);
  const textStyles = table(['Sample', 'Name', 'Size / line height / weight', 'Uses', 'From'], (proposal.textStyles ?? []).map((t) => [`<span style="${sized(t.size) ? `font-size:${Math.min(40, px(t.size))}px;` : ''}${t.lineHeight && sized(t.lineHeight) ? `line-height:${sized(t.lineHeight)};` : ''}${/^\d{3}$/.test(t.weight ?? '') ? `font-weight:${t.weight};` : ''}">The quick brown fox</span>`, `${esc(t.name)}${fresh(t)}`, `<code>${esc(t.size)} / ${esc(t.lineHeight ?? '–')} / ${esc(t.weight ?? '–')}</code>`, esc(t.uses), from(t.from)]));
  const keptApart = table(['What', 'Near this value', 'Why they stay apart'], apart.map((d) => { const [, family, value] = d.id.split(':'); return [esc(plain(family)), family === 'colour' ? `${swatch(value)} <code>${esc(value)}</code>` : `<code>${esc(value)}</code>`, esc(d.reason)]; }));
  const components = LAYERS.map((layer) => {
    const list = proposal.components.filter((component) => component.layer === layer);
    return `<h3>${esc(layer)} · ${list.length}</h3><div class="scroll">${table(['Component', 'How it was sorted', 'From'], list.map((component) => [esc(component.name), esc(component.layerBy), from(component.from)]))}</div>`;
  }).join('');
  const fold = (title, body) => `<details class="fold"><summary>${esc(title)}</summary>${body}</details>`;
  const none = (text) => `<p class="none">${text}</p>`;
  const layerCount = (layer) => proposal.components.filter((component) => component.layer === layer).length;
  const decide = [
    [proposal.merges.length, 'value merge', 'value merges', 'a value becomes another one: two that look almost the same, or one that is off the designed scale. This is the only thing that changes a pixel.', '#seen'],
    [proposal.merged.length, 'component to merge', 'components to merge', 'two components that do one job become one.', '#parts'],
    [proposal.split.length, 'component to split', 'components to split', 'a shared component that depends on product code.', '#parts'],
    [proposal.created.length, 'component to create', 'components to create', 'an element written by hand in many places.', '#parts'],
    [changed.length, 'component input to clean up', 'components with inputs to clean up', 'inputs with no type or with free-form styling.', '#parts'],
  ];
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Design system proposal</title><style>${CSS}</style></head>
<body><main>
<h1>Design system proposal</h1>
<p class="muted">${esc(proposal.stack)}${proposal.library ? ` · ${esc(proposal.library)}` : ''}</p>
<div class="lead"><p><b>This is a proposal, not a report.</b> Nothing in the code has changed yet. A script read every colour, size, gap and component the app uses today and made one system from them.</p>
<p><b>What stays the same:</b> every screen. The system is a copy of today's values, so the app looks as it does now. The only exceptions are the value merges below.</p>
<p><b>What you do:</b> read the two sections of decisions, then say "approve" or say what to change. After approval the next stage writes the named values into the code and builds a page for each shared component.</p></div>
<h2>What you decide</h2>
<ul class="decide">${decide.map(([n, one, more, text, to]) => `<li${n ? '' : ' class="muted"'}><a href="${to}"><b>${many(n, one, more)}</b></a> — ${text}</li>`).join('')}</ul>
${(proposal.offers ?? []).map((offer) => `<p class="offer"><b>${esc(plain(offer.family))}: a copy of today, or a designed scale.</b> ${many(offer.values, 'value')} in ${many(offer.places, 'place')} ${offer.values === 1 ? 'is' : 'are'} off ${esc(offer.rule)}. ${offer.chosen === 'designed' ? 'This proposal moves them to the nearest step; each move is in section 1.' : 'This proposal keeps them as they are today. Say "designed" to move each to the nearest step.'}</p>`).join('')}
<p class="muted">Words: a <b>token</b> is a value with a name, like <code>spacing-8</code> for 8 px. A <b>shared component</b> is a part with no product knowledge, like a button. A <b>layer</b> says who may use whom: tokens, base, patterns, domain, pages.</p>
<h2 id="seen">1. Changes you will see on screen</h2>
${seen || none('None. No pixel changes.')}
<h2 id="parts">2. Changes to components</h2>
<p class="muted">These change the code, not the look. Today: ${LAYERS.filter((layer) => layer !== 'tokens').map((layer) => `${layerCount(layer)} ${esc(layer)}`).join(', ')}.</p>
${duplicate + split + created || none('None. No component is merged, split or created.')}
${changed.length ? `<h3>Inputs to clean up</h3><p class="muted">Each shared component gets a fixed list of variants and states. These have an input to remove or a variant to rename.</p><div class="scroll">${contractRows(changed)}</div>` : ''}
<h2>3. The system after approval</h2>
<p class="muted">One row for each kind of value. No decision here unless a number looks wrong to you.</p>
<div class="scroll">${summary}</div>
${notes.length ? `<h3>Worth a look</h3><ul>${notes.map((note) => `<li>${note}</li>`).join('')}</ul>` : ''}
<h2>4. Full list</h2>
<p class="muted">Reference. Open a part only when you want to check it.</p>
${fold('Scales: every value with its name', scales || none('None.'))}
${fold(`Text styles: ${(proposal.textStyles ?? []).length}`, `<div class="scroll">${textStyles}</div>`)}
${fold(`Near values kept apart: ${apart.length}`, `<div class="scroll">${keptApart}</div>`)}
${fold(`Components by layer: ${proposal.components.length}`, components)}
${fold(`Contracts: ${proposal.contracts.length}`, `<div class="scroll">${contractRows(proposal.contracts)}</div>`)}
</main></body></html>
`;
}
