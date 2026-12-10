#!/usr/bin/env node
// Usage: node setup.mjs status | apply [group...] | skip
// apply takes the groups to keep on; every other group's skills get a deny rule.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';

const GROUPS = {
  frontend: ['react-review', 'react-screen-authoring', 'angular-review', 'htmx-review'],
  node: ['nestjs-service-review', 'prisma-schema-review', 'api-contract-review'],
  java: ['spring-service-review', 'jpa-schema-review'],
  go: ['go-service-review'],
  infra: ['terraform-review'],
};
const rule = (skill) => `Skill(delivery-skills:${skill})`;

const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
const settingsPath = join(config, 'settings.json');
// Another plugin's hook can leave its own CLAUDE_PLUGIN_DATA in the shell.
const given = process.env.CLAUDE_PLUGIN_DATA;
const data = given && basename(given).startsWith('delivery-skills')
  ? given
  : join(config, 'plugins', 'data', 'delivery-skills-vilkoalexander');
const statePath = join(data, 'setup.json');
const markerPath = join(data, 'setup-done');

function fail(message) {
  console.error(`setup: ${message}`);
  process.exit(1);
}

function readJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    fail(`${path} is not valid JSON; nothing changed`);
  }
}

function writeJson(path, value) {
  const temp = `${path}.tmp-${process.pid}`;
  writeFileSync(temp, JSON.stringify(value, null, 2) + '\n');
  renameSync(temp, path);
}

function markDone() {
  mkdirSync(data, { recursive: true });
  writeFileSync(markerPath, new Date().toISOString() + '\n');
}

function status() {
  const state = readJson(statePath, { off: [] });
  for (const [group, skills] of Object.entries(GROUPS)) {
    const mark = state.off.includes(group) ? 'off' : 'on ';
    console.log(`${mark} ${group}: ${skills.join(', ')}`);
  }
  console.log(`setup ${existsSync(markerPath) ? 'done' : 'not done'}`);
}

function apply(keep) {
  const unknown = keep.filter((group) => !(group in GROUPS));
  if (unknown.length) fail(`unknown group ${unknown.join(', ')}; groups: ${Object.keys(GROUPS).join(', ')}`);
  const off = Object.keys(GROUPS).filter((group) => !keep.includes(group));
  const denied = off.flatMap((group) => GROUPS[group].map(rule));

  const settings = readJson(settingsPath, {});
  const state = readJson(statePath, { off: [], denied: [] });
  if (typeof settings !== 'object' || Array.isArray(settings) || settings === null) fail(`${settingsPath} is not a JSON object`);
  const before = Array.isArray(settings.permissions?.deny) ? settings.permissions.deny : [];
  const ours = new Set(state.denied);
  const kept = before.filter((entry) => !ours.has(entry));
  const added = denied.filter((entry) => !kept.includes(entry));
  if (added.length || kept.length !== before.length) {
    settings.permissions ??= {};
    settings.permissions.deny = [...kept, ...added];
    mkdirSync(config, { recursive: true });
    if (existsSync(settingsPath)) copyFileSync(settingsPath, `${settingsPath}.delivery-skills.bak`);
    writeJson(settingsPath, settings);
  }
  mkdirSync(data, { recursive: true });
  writeJson(statePath, { off, denied: added });
  markDone();
  console.log(`on: ${keep.length ? keep.join(', ') : 'none'}`);
  console.log(`off: ${off.length ? off.join(', ') : 'none'}`);
}

const [command, ...args] = process.argv.slice(2);
if (command === 'status') status();
else if (command === 'apply') apply(args);
else if (command === 'skip') markDone();
else fail('usage: setup.mjs status | apply [group...] | skip');
