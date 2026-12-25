// The checks that each project layer file needs, whichever skill owns it.
export const isText = (value) => typeof value === 'string' && value.trim() !== '';
export const isTextList = (value) => Array.isArray(value) && value.every(isText);
export const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// `<...>` is a placeholder of a template; `(?<name>`, `(?<=` and `(?<!` are parts of a pattern.
const PLACEHOLDER = /(?<!\(\?)<[^>]*>/;

// The paths of each text or key that still holds a placeholder. skip(path): leave this key out.
export function placeholders(value, { skip = () => false } = {}, path = '', found = []) {
  if (typeof value === 'string') {
    if (PLACEHOLDER.test(value)) found.push(path);
  } else if (Array.isArray(value)) {
    value.forEach((item, i) => placeholders(item, { skip }, `${path}[${i}]`, found));
  } else if (isObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      const child = path ? `${path}.${key}` : key;
      if (PLACEHOLDER.test(key)) found.push(child);
      if (!skip(child)) placeholders(item, { skip }, child, found);
    }
  }
  return found;
}
