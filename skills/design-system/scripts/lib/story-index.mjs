// The stories of a built workshop, from its index.json, and the component of each story.
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { missingStates } from './measure.mjs';
import { Unreadable } from './angular.mjs';
import { above } from './io.mjs';
import { keyOf } from './order.mjs';

export { Unreadable };
const isText = (value) => typeof value === 'string' && value !== '';

// A story id is letters of any script, digits, "-" and "_".
export const isId = (value) => typeof value === 'string' && /^[\p{L}\p{M}\p{N}_-]+$/u.test(value);

// from: the directory of the workshop from the repository root. An importPath is relative to the directory
// where the build ran: the workshop, or a workspace above it. With root, the first of these that holds the file is used.
const placer = (from, root) => (importPath) => {
  const all = above(from).map((base) => posix.normalize(posix.join(base, importPath)));
  return (root && all.find((file) => existsSync(join(root, file)))) || all[0];
};

function entriesOf(dir) {
  const path = join(dir, 'index.json');
  if (!existsSync(path)) throw new Unreadable(`no index.json in ${dir}`);
  let index;
  try { index = JSON.parse(readFileSync(path, 'utf8')); } catch (error) { throw new Unreadable(`${path} does not parse: ${error.message}`); }
  if (![4, 5].includes(index?.v)) throw new Unreadable(`${path} is version ${index?.v ?? 'unknown'} — versions 4 and 5 are read`);
  if (index.entries === null || typeof index.entries !== 'object' || Array.isArray(index.entries)) throw new Unreadable(`${path}: entries must be an object`);
  return { path, entries: Object.entries(index.entries) };
}
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Each story of <dir>/index.json (version 4 and 5), in the order of the ids. A docs entry is not a story.
export function readIndex(dir, from = '.', root = null) {
  const place = placer(from, root);
  const { path, entries } = entriesOf(dir);
  return entries.filter(([, entry]) => (entry?.type ?? 'story') === 'story').map(([key, entry]) => {
    if (!isId(entry.id) || !isText(entry.title) || !isText(entry.name) || !isText(entry.importPath)) throw new Unreadable(`${path}: entry ${key} must have an id of letters, digits and "-", a title, a name and an importPath`);
    return { id: entry.id, title: entry.title, name: entry.name, file: place(entry.importPath) };
  }).sort(byId);
}

// Each Docs page of <dir>/index.json, in the order of the ids. files: the story files that the page shows.
export function readDocs(dir, from = '.', root = null) {
  const place = placer(from, root);
  return entriesOf(dir).entries.filter(([, entry]) => entry?.type === 'docs' && isId(entry.id))
    .map(([, entry]) => ({ id: entry.id, files: [entry.importPath, ...(Array.isArray(entry.storiesImports) ? entry.storiesImports : [])].filter(isText).map(place) })).sort(byId);
}

const stem = (file) => posix.basename(file).split('.')[0].toLowerCase();
const beside = (component, file) => posix.dirname(component.file) === posix.dirname(file) && stem(component.file) === stem(file);

// files: the story file of each component that has stories in the index. A story has one component or none.
export function byComponent(stories, inventory) {
  const withStories = inventory.components.filter((component) => component.stories);
  const claimed = [...new Set(withStories.map((component) => component.stories.file))];
  // The index of a workshop that is not read from its directory gives the end of the path only.
  const targetOf = (file) => {
    if (claimed.includes(file)) return file;
    const ends = claimed.filter((one) => one.endsWith(`/${file}`));
    return ends.length === 1 ? ends[0] : null;
  };
  // The inventory gives one story file to each component with the name in that file: the component beside the file has it.
  const ownerOf = (target) => {
    const all = withStories.filter((component) => component.stories.file === target);
    return all.find((component) => beside(component, target)) ?? all[0];
  };
  const files = new Map();
  const keyByFile = new Map();
  const give = (file, target, component) => { files.set(keyOf(component), target); keyByFile.set(file, keyOf(component)); };
  const indexFiles = [...new Set(stories.map((story) => story.file))];
  for (const file of indexFiles) if (targetOf(file)) give(file, targetOf(file), ownerOf(targetOf(file)));
  for (const file of indexFiles.filter((one) => !keyByFile.has(one))) {
    const near = withStories.filter((component) => !files.has(keyOf(component)) && beside(component, file));
    if (near.length === 1) give(file, file, near[0]);
  }
  const components = new Map(inventory.components.map((component) => [keyOf(component), stories.filter((story) => keyByFile.get(story.file) === keyOf(component))]));
  return { components, files, unowned: stories.filter((story) => !keyByFile.has(story.file)) };
}

// text: the story file, which shows the variant values. A story of the index has only its name.
export const requiredFor = (layer, component, stories, text = '') => missingStates(layer, component, { names: stories.map((story) => story.name), text });
