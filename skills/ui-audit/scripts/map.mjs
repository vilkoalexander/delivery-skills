#!/usr/bin/env node
// The UI map, .delivery-skills/ui-map.json: screens, their states and the roles that see them.
//
//   node map.mjs check <map> [--app <name>]   silent when fine, exit 2 with one reason line per problem;
//                                the roles come from the layer of that app
//   node map.mjs summary <map>   per area: screens, states by kind, write states, roles, and the files of
//                                features/ beside the map whose "Area:" line names it
//   node map.mjs drift <map>     DRIFT <component> for each component changed since asOf (working tree included)
//   node map.mjs stamp <map>     write HEAD into asOf; exit 1 when a component has uncommitted changes
//   node map.mjs states <map> [--area A] [--role R]   one JSON line per screen, state and role
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { record } from '../../delivery-pipeline/scripts/artifacts.mjs';
import { stop } from '../../delivery-pipeline/scripts/lib/cli.mjs';
import { appOf } from './lib/app.mjs';
import { anonymous } from './lib/session.mjs';

const KINDS = ['page', 'tab', 'dialog', 'form', 'filter', 'table', 'empty', 'menu'];
const STEPS = ['click', 'fill', 'value', 'press', 'wait', 'goto'];
const SAFE = /^[A-Za-z0-9_-]+$/;
const RISKY = /delete|remove|send|save|submit|archive|approve|confirm|invite|pay/i;
const fail = stop;
const lines = (text) => text.split('\n').filter(Boolean);

try {
  const { app, rest: [command, file, ...rest] } = appOf(process.argv.slice(2));
  if (!['check', 'summary', 'drift', 'stamp', 'states'].includes(command) || !file) {
    fail('usage: map.mjs check|summary|drift|stamp|states <map> [--area A] [--role R] [--app <name>]', 2);
  }
  const map = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof map.app !== 'string' || !Array.isArray(map.screens)) fail('MAP: needs "app" and a "screens" array', 2);
  let root;
  const top = () => (root ??= execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim());
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', cwd: top(), stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const unsafe = map.screens.flatMap((screen) => [screen.id, ...screen.states.map((state) => state.id)])
    .filter((id) => !SAFE.test(id)).map((id) => `id "${id}" must match [A-Za-z0-9_-]+`);
  const components = [...new Set(map.screens.map((screen) => join(map.app, screen.component)))];

  if (command === 'check') {
    let known;
    try {
      const layer = JSON.parse(execFileSync(process.execPath, [join(import.meta.dirname, 'layer.mjs'), 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));
      known = (role) => anonymous(layer) || layer.accounts.some((a) => a.role === role);
    } catch (error) {
      if (error.status == null) fail(`MAP: layer check failed: ${error.message.split('\n')[0]}`, 2);
      process.exit(error.status);
    }
    const problems = [...unsafe];
    const seen = new Set();
    for (const screen of map.screens) {
      if (seen.has(screen.id)) problems.push(`duplicate screen ${screen.id}`);
      seen.add(screen.id);
      for (const [, name] of screen.route.matchAll(/:(\w+)/g)) {
        if (!screen.params?.[name]) problems.push(`${screen.id}: no param ${name} for route ${screen.route}`);
      }
      const states = new Set();
      for (const role of screen.roles) if (!known(role)) problems.push(`${screen.id}: unknown role ${role}`);
      for (const state of screen.states) {
        if (states.has(state.id)) problems.push(`${screen.id}: duplicate state ${state.id}`);
        states.add(state.id);
        const at = `${screen.id}/${state.id}`;
        if (!KINDS.includes(state.kind)) problems.push(`${screen.id}/${state.id}: unknown kind ${state.kind}`);
        else if (state.kind !== 'page' && !state.reach?.length) problems.push(`${at}: no reach`);
        if (state.kind !== 'page' && typeof state.write !== 'boolean') problems.push(`${at}: write must be true or false`);
        for (const step of state.reach ?? []) for (const k of Object.keys(step)) if (!STEPS.includes(k)) problems.push(`${at}: unknown reach step ${k} (known: ${STEPS.join(' ')})`);
        const risky = state.write === false && typeof state.reason !== 'string' && (state.reach ?? []).find((step) => RISKY.test(step.click ?? ''));
        if (risky) problems.push(`${at}: write:false but clicks ${risky.click} — add reason or set write:true`);
        for (const role of state.roles ?? []) if (!known(role)) problems.push(`${at}: unknown role ${role}`);
      }
    }
    if (problems.length) fail(problems.join('\n'), 2);
    if (!app) record('ui-map', file);
  } else if (command === 'summary') {
    const areas = {};
    for (const screen of map.screens) {
      const area = (areas[screen.area] ??= { screens: 0, kinds: {}, write: 0, roles: new Set(), reach: [] });
      area.screens++;
      screen.roles.forEach((role) => area.roles.add(role));
      for (const state of screen.states) {
        area.kinds[state.kind] = (area.kinds[state.kind] ?? 0) + 1;
        if (state.write) area.write++;
        if (state.reach?.length) area.reach.push(`  reach ${screen.id}/${state.id}: ${state.reach.map((step) => Object.entries(step).map((e) => e.join(' ')).join(' ')).join(', ')}`);
      }
    }
    const featureDir = join(dirname(file), 'features');
    const features = {};
    if (existsSync(featureDir)) {
      for (const name of readdirSync(featureDir).filter((n) => n.endsWith('.md') && n !== 'README.md').sort()) {
        const named = readFileSync(join(featureDir, name), 'utf8').match(/^Area:[ \t]*(.+)$/m)?.[1].split(',').map((a) => a.trim()).filter(Boolean) ?? [];
        for (const area of named) (features[area] ??= []).push(name);
      }
    }
    for (const [name, area] of Object.entries(areas)) {
      const kinds = Object.entries(area.kinds).map(([kind, n]) => `${n} ${kind}`).join(', ');
      console.log(`${name}: ${area.screens} screens; ${kinds}; ${area.write} write; roles ${[...area.roles].join(', ')}`);
      area.reach.forEach((line) => console.log(line));
      if (features[name]) console.log(`  features: ${features[name].join(', ')}`);
    }
    if (existsSync(featureDir)) {
      for (const name of Object.keys(areas)) if (!features[name]) console.log(`NO FEATURE: ${name}`);
      for (const [area, files] of Object.entries(features)) if (!areas[area]) console.log(`NO AREA: ${area} (${files.join(', ')})`);
    }
  } else if (command === 'drift') {
    let drift = 0;
    if (!map.asOf) console.log('UNSTAMPED');
    else {
      try {
        git('cat-file', '-e', `${map.asOf}^{commit}`);
      } catch {
        fail(`MAP: asOf ${map.asOf} not in history — re-stamp`, 2);
      }
      const changed = new Set([...lines(git('diff', '--name-only', map.asOf)), ...lines(git('ls-files', '--others', '--exclude-standard'))]);
      const known = new Set(lines(git('ls-tree', '-r', '--name-only', map.asOf)));
      for (const path of components) {
        const gone = !existsSync(join(top(), path)) && !known.has(path);
        if (gone || changed.has(path)) { drift++; console.log(`${gone ? 'GONE' : 'DRIFT'} ${path}`); }
      }
    }
    console.log(`MAP: ${drift} drift`);
  } else if (command === 'stamp') {
    const problems = components.flatMap((path) => {
      if (!existsSync(join(top(), path))) return [`MAP: missing component ${path} — fix the map before stamp`];
      return git('status', '--porcelain', '--', path) ? [`MAP: uncommitted changes in ${path} — commit before stamp`] : [];
    });
    if (problems.length) fail(problems.join('\n'), 1);
    map.asOf = git('rev-parse', 'HEAD');
    writeFileSync(file, `${JSON.stringify(map, null, 2)}\n`);
  } else {
    const flag = (name) => {
      const at = rest.indexOf(name);
      if (at < 0) return null;
      if (!rest[at + 1] || rest[at + 1].startsWith('--')) fail(`MAP: ${name} needs a value`, 2);
      return rest[at + 1];
    };
    if (unsafe.length) fail(unsafe.join('\n'), 2);
    const [area, role] = [flag('--area'), flag('--role')];
    const screens = map.screens.filter((s) => !area || s.area === area);
    if (area && !screens.length) fail(`MAP: no screen in area ${area}`, 2);
    const rows = screens.flatMap((screen) => {
      const url = screen.route.replace(/:(\w+)/g, (all, name) => (screen.params?.[name] ? encodeURIComponent(screen.params[name]) : all));
      return screen.states.flatMap((state) => (state.roles ?? screen.roles)
        .filter((r) => !role || r === role)
        .map((r) => ({ screen: screen.id, state: state.id, role: r, reach: state.reach, write: state.write ?? !(state.kind === 'page' && !state.reach?.length), url })));
    });
    if (!rows.length) fail(`MAP: no state for role ${role}`, 2);
    for (const row of rows) console.log(JSON.stringify(row));
  }
} catch (error) {
  fail(`MAP: ${error.message.split('\n')[0]}`, 2);
}
