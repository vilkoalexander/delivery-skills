#!/usr/bin/env node
// Which chunks of a plan can be built at the same time. A wave is a run of
// chunks, in plan order, in which no chunk depends on another one. The plan is
// never put in a different order: a chunk that cannot join the wave starts the
// next one, so each earlier chunk is complete or in the same wave.
//
//   node waves.mjs <plan.json> [--max N]   one line per wave: "wave 2: 4 5 6", then why each wave ended
//   node waves.mjs <plan.json> files N     the files of chunk N, one per line
//
//   The plan is {"chunks": [...]} or the list itself. A chunk has:
//     files   paths from the root of the checkout; one that ends with / is a directory
//     id      a name for `after` (default: its number, from 1)
//     after   ids of chunks that must be complete before it
//     does    the task lines; a line that names a file of another chunk makes the two dependent
//     alone   true: the chunk is a wave by itself (`stop` is read the same way)
//
//   WAVE_MAX   chunks in one wave at most (default 4); --max wins
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const DEFAULT_MAX = 4;
// A change to one of these changes what every other file resolves or builds against.
const WHOLE_TREE = new Set([
  'package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'bun.lock', 'bun.lockb',
  'Cargo.toml', 'Cargo.lock', 'go.mod', 'go.sum', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts',
  'gradle.lockfile', 'requirements.txt', 'pyproject.toml', 'poetry.lock', 'uv.lock', 'Gemfile', 'Gemfile.lock', 'composer.json', 'composer.lock',
]);

class Refused extends Error {}
const refuse = (message) => {
  throw new Refused(message);
};

const clean = (path) => path.replace(/^(\.\/)+/, '');
const inside = (dir, path) => path === dir || path.startsWith(dir.endsWith('/') ? dir : `${dir}/`);
const shared = (a, b) => a.files.find((file) => b.files.some((other) => inside(file, other) || inside(other, file)));

function named(chunk, other) {
  return other.files.find((file) => {
    for (let at = chunk.does.indexOf(file); at >= 0; at = chunk.does.indexOf(file, at + 1)) {
      if (!/[\w./-]/.test(chunk.does[at - 1] ?? ' ')) return true;
    }
    return false;
  });
}

function readPlan(path) {
  let body;
  try {
    body = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    refuse(`cannot read the plan ${path}: ${error.message}`);
  }
  const list = Array.isArray(body) ? body : body?.chunks;
  if (!Array.isArray(list) || !list.length) refuse(`${path} has no chunks: it is {"chunks": [...]} or a list`);
  const chunks = list.map((chunk, i) => {
    const number = i + 1;
    if (!chunk || typeof chunk !== 'object') refuse(`chunk ${number} is not an object`);
    for (const key of ['files', 'after', 'does']) {
      const value = chunk[key];
      if (value !== undefined && !(Array.isArray(value) && value.every((one) => typeof one === 'string'))) refuse(`chunk ${number}: ${key} must be a list of strings`);
    }
    return {
      number,
      id: String(chunk.id ?? number),
      files: [...new Set((chunk.files ?? []).map(clean).filter(Boolean))],
      after: (chunk.after ?? []).map(String),
      does: (chunk.does ?? []).join('\n'),
      alone: chunk.alone === true || chunk.stop === true,
    };
  });
  const numberOf = new Map();
  for (const chunk of chunks) {
    if (numberOf.has(chunk.id)) refuse(`chunks ${numberOf.get(chunk.id)} and ${chunk.number} have the same id: ${chunk.id}`);
    numberOf.set(chunk.id, chunk.number);
  }
  for (const chunk of chunks) {
    for (const id of chunk.after) {
      if (!numberOf.has(id)) refuse(`chunk ${chunk.number}: after names ${id}, and no chunk has that id`);
      if (numberOf.get(id) >= chunk.number) refuse(`chunk ${chunk.number} must come after chunk ${numberOf.get(id)}, which is not before it in the plan`);
    }
  }
  return chunks;
}

// Why the chunk is a wave by itself, or null.
function aloneBecause(chunk) {
  if (!chunk.files.length) return 'names no files';
  if (chunk.alone) return 'is marked alone';
  const whole = chunk.files.find((file) => WHOLE_TREE.has(basename(file)));
  return whole ? `changes ${whole}` : null;
}

// Why the chunk cannot be built with the earlier one, or null.
function waitsFor(chunk, earlier) {
  if (chunk.after.includes(earlier.id)) return 'after';
  const file = shared(chunk, earlier);
  if (file) return `both name ${file}`;
  const told = named(chunk, earlier) ?? named(earlier, chunk);
  return told ? `a task line names ${told}` : null;
}

export function waves(chunks, max = DEFAULT_MAX) {
  const all = [];
  let open = null;
  for (const chunk of chunks) {
    const alone = aloneBecause(chunk);
    let why = alone ? `chunk ${chunk.number} ${alone}` : null;
    if (!why && open) {
      if (open.alone) why = `chunk ${open.chunks[0].number} ${open.alone}`;
      else if (open.chunks.length >= max) why = `${max} chunks at most`;
      else {
        for (const earlier of open.chunks) {
          const reason = waitsFor(chunk, earlier);
          if (reason) {
            why = `chunk ${chunk.number} waits for chunk ${earlier.number}: ${reason}`;
            break;
          }
        }
      }
    }
    if (!open || why) {
      if (open) open.ended = why;
      open = { chunks: [], alone, ended: null };
      all.push(open);
    }
    open.chunks.push(chunk);
  }
  return all;
}

function maxOf(args) {
  const at = args.indexOf('--max');
  const value = at >= 0 ? args[at + 1] : process.env.WAVE_MAX;
  if (value === undefined || value === '') return DEFAULT_MAX;
  if (!/^[1-9][0-9]*$/.test(value)) refuse(`the most chunks in a wave must be a whole number above 0 (got '${value}')`);
  return Number(value);
}

function main(args) {
  const [plan, command, which] = args;
  if (!plan || plan.startsWith('--')) refuse('usage: waves.mjs <plan.json> [--max N] | waves.mjs <plan.json> files N');
  const chunks = readPlan(plan);
  if (command === 'files') {
    const chunk = /^[0-9]+$/.test(which ?? '') ? chunks[Number(which) - 1] : undefined;
    if (!chunk) refuse(`the plan has chunks 1 to ${chunks.length} (got '${which ?? ''}')`);
    for (const file of chunk.files) console.log(file);
    return;
  }
  if (command !== undefined && command !== '--max') refuse(`unknown command '${command}'`);
  waves(chunks, maxOf(args)).forEach((wave, i) => {
    console.log(`wave ${i + 1}: ${wave.chunks.map((chunk) => chunk.number).join(' ')}${wave.ended ? `   (ended: ${wave.ended})` : ''}`);
  });
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof Refused)) throw error;
  console.error(error.message.startsWith('usage') ? error.message : `waves: ${error.message}`);
  process.exit(2);
}
