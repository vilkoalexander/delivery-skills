// Reads the React components of one .tsx or .jsx file: a function or a constant with a
// capital first letter that the file exports (inline, in `export { }` or as the default)
// and that returns JSX, with the props type of its first parameter.
import { dirname, join, normalize } from 'node:path';
import { aliasType, closing, literalText, unionValues, withoutBraces } from './markup.mjs';
import { PASSTHROUGH } from './angular.mjs';

const DECLARED = [
  /(export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Z]\w*)\s*(?:<[^>(]*>)?\s*\(/g,
  /(export\s+)?const\s+([A-Z]\w*)\s*(?::\s*[^=]+?)?=\s*(?:(?:React\.)?(?:memo|forwardRef)\s*(?:<[^(]*>)?\(\s*)?(?:async\s+)?(?:function\s*\w*\s*)?(?:<[^>(]*>\s*)?\(/g,
];

// The members of a type body. A union that goes over several lines is one member.
function members(text) {
  return [...text.replace(/\n\s*\|/g, ' |').replace(/[;,]\s*(?=\w+\??\s*:)/g, ';\n').matchAll(/^\s*(?:readonly\s+)?(\w+)\??\s*:\s*([^;\n]+?)\s*[;,]?\s*$/gm)].map((m) => [m[1], m[2].replace(/^\|\s*/, '')]);
}

function propsOf(body, typeName, params) {
  // A type name that this file does not declare is a type of another file: its values are not known here.
  const far = (type) => /^[A-Z]\w*$/.test(type) && !new RegExp(`\\b(type|interface|enum)\\s+${type}\\b`).test(body);
  const typed = (pairs) => pairs.map(([name, type]) => ({ name, type, values: unionValues(aliasType(body, type) ?? type, body), ...(far(type) ? { unresolved: true } : {}) }));
  const open = params.search(/\S/);
  const end = params[open] === '{' ? closing(params, open) : -1;
  const names = end === -1 ? [] : [...params.slice(open + 1, end).matchAll(/(?:^|,)\s*(\w+)/g)].map((m) => m[1]);
  const annotation = (end === -1 ? params.match(/^\s*\w+\s*:([\s\S]+)$/)?.[1] : params.slice(end + 1).match(/^\s*:([\s\S]+)$/)?.[1])?.trim() ?? '';
  const declared = typeName && body.match(new RegExp(`\\b(?:interface\\s+${typeName}\\b[^{]*|type\\s+${typeName}\\s*=\\s*[^{;]*)\\{`));
  if (declared && !annotation.includes('{')) {
    const at = declared.index + declared[0].length - 1;
    return typed(members(body.slice(at + 1, closing(body, at))));
  }
  // The members that the annotation spells out, then the other names: typed in a type that this file does not hold.
  const literal = annotation.indexOf('{');
  const own = literal === -1 ? [] : typed(members(annotation.slice(literal + 1, closing(annotation, literal))));
  const known = new Set(own.map((input) => input.name));
  const elsewhere = annotation.replace(/\s+/g, ' ').replace(/\s*&?\s*\{[\s\S]*$/, '') || typeName;
  return [...own, ...names.filter((name) => !known.has(name)).map((name) => (elsewhere ? { name, type: elsewhere, values: null, unresolved: true } : { name, type: null, values: null }))];
}

// From the bracket that closes the parameters to the end of the component.
function codeOf(body, close, limit) {
  const start = body.slice(close + 1, limit).match(/^\s*(?::\s*[^={;]+?)?\s*(?:=>\s*)?([{(])/);
  if (start) {
    const end = closing(body, close + start[0].length);
    if (end !== -1) return body.slice(close, end + 1);
  }
  return body.slice(close, limit);
}

export function readComponents(file, body) {
  if (!/\.(tsx|jsx)$/.test(file)) return [];
  const exported = (name) => new RegExp(`export\\s+default\\s+(?:(?:React\\.)?(?:memo|forwardRef)\\(\\s*)?${name}\\b|export\\s*\\{[^}]*\\b${name}\\b[^}]*\\}`).test(body);
  const starts = DECLARED.flatMap((pattern) => [...body.matchAll(pattern)]).sort((a, b) => a.index - b.index);
  const found = [];
  starts.forEach((m, i) => {
    const open = m.index + m[0].length - 1;
    const close = closing(body, open);
    if (close === -1 || !(m[1] || exported(m[2]))) return;
    const params = body.slice(open + 1, close);
    const code = codeOf(body, close, starts[i + 1]?.index ?? body.length);
    if (!/<[A-Za-z][^<>]*>|<>/.test(code)) return;
    const jsx = code.slice(Math.max(0, code.search(/<[A-Za-z]/)));
    const typeName = params.match(/:\s*(?:React\.)?(?:PropsWithChildren<)?(\w+)>?\s*$/)?.[1] ?? m[0].match(/:\s*(?:React\.)?(?:FC|FunctionComponent)<(\w+)>/)?.[1] ?? m[0].match(/forwardRef\s*<[^,>]+,\s*(\w+)/)?.[1];
    const inputs = propsOf(body, typeName, params);
    const bound = (name) => new RegExp(name === 'color' ? `style=\\{\\{[^}]*\\bcolor\\b` : `\\b(className|class|style|sx)=\\{[^}]*\\b${name}\\b`).test(jsx);
    const styles = [...body.matchAll(/import\s[^'"]*['"](\.[^'"]+\.(?:css|scss|less))['"]/g)].map((s) => normalize(join(dirname(file), s[1])));
    // Between two tags, code is not text: a second `return`, a statement.
    const text = withoutBraces(jsx).replace(/>[^<]*(?:[;=]|\breturn\b)[^<]*(?=<|$)/g, '>');
    found.push({
      name: m[2],
      selector: null,
      file,
      inputs,
      passthrough: inputs.map((input) => input.name).filter((name) => PASSTHROUGH.includes(name) && bound(name)),
      literalText: literalText(text),
      templateFile: file,
      files: [...new Set([file, ...styles])],
    });
  });
  return found;
}
