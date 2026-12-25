// Small readers that the framework readers share.

// The index of the bracket that closes the one at `open`. Text in quotes, comments and
// regex literals are passed over; a text in ' or " ends at the end of its line, so one
// apostrophe in a comment or in JSX text does not hide the rest of the file.
export function closing(text, open) {
  const pairs = { '{': '}', '(': ')', '[': ']' };
  const close = pairs[text[open]];
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      i = end === -1 ? text.length : end;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
    } else if (c === '/' && /[=(,:[!&|?{};]\s*$/.test(text.slice(Math.max(0, i - 20), i))) {
      for (i++; i < text.length && text[i] !== '/' && text[i] !== '\n'; i++) if (text[i] === '\\' || (text[i] === '[' && (i = Math.max(i, text.indexOf(']', i))))) i += text[i] === '\\' ? 1 : 0;
    } else if (c === '`') {
      for (i++; i < text.length && text[i] !== '`'; i++) if (text[i] === '\\') i++;
    } else if (c === '"' || c === "'") {
      for (i++; i < text.length && text[i] !== c && text[i] !== '\n'; i++) if (text[i] === '\\') i++;
    } else if (c === text[open]) depth++;
    else if (c === close && --depth === 0) return i;
  }
  return -1;
}

// The text with each balanced {...} removed: what is left of JSX is tags and literal text.
export function withoutBraces(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const end = text[i] === '{' ? closing(text, i) : -1;
    if (end === -1) out += text[i] === '{' ? '' : text[i];
    else i = end;
  }
  return out;
}

// The members of a type that is a union of quoted texts, else null.
// body: the file, to follow `keyof typeof NAME` to the keys of the constant NAME.
export function unionValues(type, body = '') {
  if (!type) return null;
  const constant = type.match(/^keyof\s+typeof\s+(\w+)$/)?.[1];
  if (constant) {
    const declared = body.match(new RegExp(`\\bconst\\s+${constant}\\b[^=]*=\\s*\\{`));
    if (!declared) return null;
    const open = declared.index + declared[0].length - 1;
    const close = closing(body, open);
    const keys = [];
    let depth = 0;
    for (const m of body.slice(open + 1, close === -1 ? open + 1 : close).matchAll(/[{([]|[})\]]|(?:^|,)\s*(?:'([^']+)'|"([^"]+)"|(\w+))\s*(?=:|,|$)/g)) {
      if ('{(['.includes(m[0])) depth++; else if ('})]'.includes(m[0])) depth--; else if (depth === 0) keys.push(m[1] ?? m[2] ?? m[3]);
    }
    return keys.length ? keys : null;
  }
  const members = type.split('|').map((part) => part.trim()).filter(Boolean);
  return members.length && members.every((part) => /^(['"])[^'"]*\1$/.test(part)) ? members.map((part) => part.slice(1, -1)) : null;
}

// The type that a name stands for in the same file, when it is a plain alias.
export const aliasType = (body, name) => (/^\w+$/.test(name ?? '') ? body.match(new RegExp(`\\btype\\s+${name}\\s*=\\s*([^;]+);`))?.[1].trim() : undefined);

export const typeOfLiteral = (text) => (/^(['"`])/.test(text) ? 'string' : /^(true|false)$/.test(text) ? 'boolean' : /^-?\d/.test(text) ? 'number' : null);

// Text nodes with two letters or more that are not an expression.
export function literalText(markup) {
  return markup
    .replace(/<!--[\s\S]*?-->|<(style|script)\b[\s\S]*?<\/\1>/g, '')
    .replace(/\{\{[\s\S]*?\}\}/g, '')
    .replace(/@(if|else|for|switch|case|default|empty|defer|placeholder|loading|error|let)\b[^{<\n]*\{?/g, '')
    .split(/<[^>]*>/)
    .filter((text) => /\p{L}{2}/u.test(text.replace(/[{}]/g, ''))).length;
}
