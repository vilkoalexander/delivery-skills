#!/usr/bin/env node
// The parts of other installed skills that a delivery step reads, as `skills` in
// .delivery-skills/delivery.json names them. A seat reads those files; it never runs
// the other skill, so that skill's own review, fix loop or agents stay out of the run.
//
//   node skill-parts.mjs find <skill>                  where it is, its hash, each file with its line count
//   node skill-parts.mjs set <step> <skill> <file>...  pin those files and the current hash for the step
//   node skill-parts.mjs unset <step> [skill]          drop the step, or one skill of it
//   node skill-parts.mjs paths <step>                  the absolute path of each file the step reads
//   node skill-parts.mjs check                         one line per pinned skill, then SKILLS: ok | none | <n> to review
//
// A skill is looked up in <git root>/.claude/skills, then ~/.claude/skills, then in
// the installed plugins. `plugin:skill` looks in that plugin only.
// The hash covers every file of the skill directory: any release that changes the
// skill is DRIFT, and its parts are reviewed again with /delivery-skills:setup skills.
//
//   CLAUDE_CONFIG_DIR   the Claude directory (default ~/.claude)
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Invalid, SKILL_NAME, SKILL_STEPS, file as configFile, load, root, skillEntries } from './config.mjs';

class Refused extends Error {}

function refuse(message) {
  throw new Refused(message);
}

const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
const isSkillDir = dir => existsSync(join(dir, 'SKILL.md'));

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
}

// The plugin installs this checkout can load: user-scoped ones, and project-scoped ones of this project.
function pluginInstalls() {
  const registry = readJson(join(claudeDir(), 'plugins/installed_plugins.json')).plugins || {};
  const base = root();
  const installs = new Map();
  for (const [key, entries] of Object.entries(registry)) {
    const plugin = key.split('@')[0];
    for (const entry of [entries].flat()) {
      if (!entry?.installPath) continue;
      if (entry.projectPath && entry.projectPath !== base) continue;
      installs.set(entry.installPath, plugin);
    }
  }
  return [...installs].map(([path, plugin]) => ({ path, plugin }));
}

export function locate(name) {
  if (!SKILL_NAME.test(name)) refuse(`${name} is not a skill name`);
  const [plugin, skill] = name.includes(':') ? name.split(':') : [null, name];

  if (!plugin) {
    for (const dir of [join(root(), '.claude/skills', skill), join(claudeDir(), 'skills', skill)]) {
      if (isSkillDir(dir)) return dir;
    }
  }
  const found = pluginInstalls()
    .filter(install => !plugin || install.plugin === plugin)
    .map(install => ({ ...install, dir: join(install.path, 'skills', skill) }))
    .filter(install => isSkillDir(install.dir));
  if (!found.length) refuse(`no skill ${name} in .claude/skills, ${claudeDir()}/skills or an installed plugin`);
  if (found.length > 1) {
    refuse(`${name} is in more than one plugin; name one: ${found.map(install => `${install.plugin}:${skill}`).join(', ')}`);
  }
  return found[0].dir;
}

function filesOf(dir) {
  const files = [];
  const walk = sub => {
    for (const name of readdirSync(join(dir, sub)).sort()) {
      if (name === '.git' || name === 'node_modules') continue;
      const path = sub ? `${sub}/${name}` : name;
      if (statSync(join(dir, path)).isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk('');
  return files;
}

export function hashOf(dir) {
  const hash = createHash('sha256');
  for (const path of filesOf(dir)) hash.update(`${path}\0`).update(readFileSync(join(dir, path))).update('\0');
  return hash.digest('hex').slice(0, 12);
}

const lineCount = path => readFileSync(path, 'utf8').split('\n').filter((line, i, all) => line || i < all.length - 1).length;

function find(name) {
  const dir = locate(name);
  console.log(`dir: ${dir}`);
  console.log(`hash: ${hashOf(dir)}`);
  for (const path of filesOf(dir)) console.log(`${lineCount(join(dir, path))}\t${path}`);
}

function stepOf(step) {
  if (!SKILL_STEPS.includes(step)) refuse(`${step} is not a step (known: ${SKILL_STEPS.join(', ')})`);
  return step;
}

// Writes the skills key back and validates the whole file; a write that does not validate is undone.
function rewrite(change) {
  const path = configFile();
  if (!existsSync(path)) refuse(`no ${relative(process.cwd(), path) || path} — write one with: bash static-gate.sh init`);
  const before = readFileSync(path, 'utf8');
  const config = JSON.parse(before);
  config.skills = config.skills || {};
  change(config.skills);
  if (!Object.keys(config.skills).length) delete config.skills;
  writeFileSync(path, JSON.stringify(config, null, 2) + '\n');
  try {
    load();
  } catch (error) {
    writeFileSync(path, before);
    throw error;
  }
}

function set(step, name, files) {
  stepOf(step);
  if (!files.length) refuse('name at least one file of the skill');
  const dir = locate(name);
  for (const path of files) {
    if (!existsSync(join(dir, path)) || statSync(join(dir, path)).isDirectory()) refuse(`${name} has no file ${path}`);
  }
  const entry = { skill: name, hash: hashOf(dir), use: files };
  rewrite(skills => {
    const others = [skills[step] ?? []].flat().filter(other => other.skill !== name);
    skills[step] = others.length ? [...others, entry] : entry;
  });
  console.log(`${step}: ${name} ${entry.hash} — ${files.join(', ')}`);
}

function unset(step, name) {
  stepOf(step);
  rewrite(skills => {
    const kept = name ? [skills[step] ?? []].flat().filter(entry => entry.skill !== name) : [];
    if (kept.length) skills[step] = kept.length === 1 ? kept[0] : kept;
    else delete skills[step];
  });
}

function paths(step) {
  const config = load({ optional: true });
  const missing = [];
  for (const entry of skillEntries(config, stepOf(step))) {
    let dir;
    try {
      dir = locate(entry.skill);
    } catch (error) {
      missing.push(error.message);
      continue;
    }
    for (const path of entry.use) {
      if (existsSync(join(dir, path))) console.log(join(dir, path));
      else missing.push(`${entry.skill} has no file ${path}`);
    }
  }
  if (missing.length) refuse(`${missing.join('; ')} — run /delivery-skills:setup skills`);
}

function check() {
  const config = load({ optional: true });
  let pinned = 0;
  let open = 0;
  for (const step of SKILL_STEPS) {
    for (const entry of skillEntries(config, step)) {
      pinned++;
      const label = `${step} ${entry.skill}`;
      let dir;
      try {
        dir = locate(entry.skill);
      } catch (error) {
        open++;
        console.log(`NOT FOUND  ${label}: ${error.message}`);
        continue;
      }
      const gone = entry.use.filter(path => !existsSync(join(dir, path)));
      const hash = hashOf(dir);
      if (gone.length) console.log(`MISSING    ${label}: ${gone.join(', ')}`);
      else if (!entry.hash) console.log(`UNPINNED   ${label}: no hash; the parts were never reviewed with setup`);
      else if (entry.hash !== hash) console.log(`DRIFT      ${label}: the skill changed since its parts were picked (${entry.hash} → ${hash})`);
      else {
        console.log(`ok         ${label}`);
        continue;
      }
      open++;
    }
  }
  if (!pinned) console.log('SKILLS: none');
  else if (!open) console.log('SKILLS: ok');
  else console.log(`SKILLS: ${open} to review — run /delivery-skills:setup skills`);
}

function main([command, ...args]) {
  switch (command) {
    case 'find':
      if (args.length !== 1) break;
      return find(args[0]);
    case 'set':
      if (args.length < 2) break;
      return set(args[0], args[1], args.slice(2));
    case 'unset':
      if (!args.length || args.length > 2) break;
      return unset(args[0], args[1]);
    case 'paths':
      if (args.length !== 1) break;
      return paths(args[0]);
    case 'check':
      return check();
  }
  console.error('usage: skill-parts.mjs find <skill> | set <step> <skill> <file>... | unset <step> [skill] | paths <step> | check');
  process.exit(2);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof Refused) && !(error instanceof Invalid)) throw error;
    console.error(`skill parts: ${error.message}`);
    process.exit(2);
  }
}
