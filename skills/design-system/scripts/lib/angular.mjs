// Reads the Angular components of one file: selector, inputs, template, and the two things
// a contract forbids — a look input that goes straight to an element, and text in the template.
import { dirname, join, normalize } from 'node:path';
import { aliasType, closing, literalText, typeOfLiteral, unionValues } from './markup.mjs';

export const PASSTHROUGH = ['class', 'className', 'style', 'sx', 'color'];
export class Unreadable extends Error {}

const text = (object, key) => object.match(new RegExp(`\\b${key}\\s*:\\s*(['"\`])([\\s\\S]*?)\\1`))?.[2];
const list = (object, key) => [...(object.match(new RegExp(`\\b${key}\\s*:\\s*\\[([^\\]]*)\\]`))?.[1] ?? '').matchAll(/['"`]([^'"`]+)['"`]/g)].map((m) => m[1]);

function inputsOf(classBody, body) {
  const inputs = [];
  const add = (name, type, initial) => {
    const written = type?.trim() || null;
    const resolved = aliasType(body, written) ?? written;
    inputs.push({ name, type: written ?? typeOfLiteral((initial ?? '').trim()), values: unionValues(resolved) });
  };
  for (const m of classBody.matchAll(/@Input\([^)]*\)\s*(?:(?:public|readonly)\s+)*(set\s+)?(\w+)\s*[!?]?\s*(?:\(\s*\w+\s*:\s*([^)]+)\)|(?::\s*([^=;]+?))?\s*(?:=\s*([^;]+))?;)/g)) add(m[2], m[3] ?? m[4], m[5]);
  for (const m of classBody.matchAll(/(\w+)\s*=\s*(?:input|model)(?:\.required)?\s*(?:<([^()]*?)>)?\s*\(([^)]*)\)/g)) add(m[1], m[2], m[3].split(',')[0]);
  return inputs;
}

// read(path): the text of a file beside this one, or null.
export function readComponents(file, body, read = () => null) {
  const found = [];
  for (const decorator of body.matchAll(/@Component\s*\(\s*\{/g)) {
    const open = decorator.index + decorator[0].length - 1;
    const end = closing(body, open);
    const declared = end === -1 ? null : body.slice(end + 1).match(/^\s*\)\s*(?:(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/)\s*)*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+(\w+)[^{]*\{/);
    if (!declared) throw new Unreadable(file);
    const classOpen = end + declared[0].length;
    const classEnd = closing(body, classOpen);
    if (classEnd === -1) throw new Unreadable(file);
    const object = body.slice(open, end + 1);
    const beside = (path) => normalize(join(dirname(file), path));
    const templateUrl = text(object, 'templateUrl');
    const templateFile = templateUrl ? beside(templateUrl) : file;
    const template = templateUrl ? read(templateFile) ?? '' : text(object, 'template') ?? '';
    const styles = [text(object, 'styleUrl'), ...list(object, 'styleUrls')].filter(Boolean).map(beside);
    const inputs = inputsOf(body.slice(classOpen, classEnd + 1), body);
    const bound = (name) => new RegExp(name === 'color'
      ? `\\[(style|ngStyle)[^\\]]*\\]\\s*=\\s*"[^"]*\\bcolor\\b`
      : `\\[(class|ngClass|style|ngStyle)\\]['"]?\\s*[=:]\\s*['"][^'"]*\\b${name}\\b|\\b(class|style)\\s*=\\s*"[^"]*\\{\\{[^}]*\\b${name}\\b`).test(`${template}\n${object}`);
    found.push({
      name: declared[1],
      selector: text(object, 'selector') ?? null,
      file,
      inputs,
      passthrough: inputs.map((input) => input.name).filter((name) => PASSTHROUGH.includes(name) && bound(name)),
      literalText: literalText(template),
      templateFile,
      files: [...new Set([file, templateFile, ...styles])],
    });
  }
  return found;
}
