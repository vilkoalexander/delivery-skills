#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
scan="$here/scan.sh"

mkdir -p "$tmp/app" && cd "$tmp/app"
cat > Cart.tsx <<'TSX'
import { money } from '../../lib/money';
export const Cart = forwardRef((props: any, ref) => {
  if (props.open) useTracking();
  useEffect(() => { console.log('x'); }, []);
  const first = props.items![0]; // TODO
  return (
    <ScrollView className="p-[13px]" style={{ color: '#ff0000' }}>
      {props.items.map((item, index) => (
        <Pressable key={index} onPress={item.go}>
          {Platform.OS === 'ios' ? <Ios /> : null}
        </Pressable>
      ))}
    </ScrollView>
  );
});
TSX
out=$(bash "$scan" Cart.tsx)
eq "exits 0" "$?" 0

echo "# styling"
flags "Raw hex colors"
flags "Arbitrary utility values"
flags "Mixed styling systems"

echo "# hooks"
flags "forwardRef"
flags "Array index as key"
flags "useEffect"
flags "Hook on the line of an if, for or while"

echo "# typescript and hygiene"
flags "any / as any"
flags "Non-null assertion"
flags "console.\* left in"
flags "Deep relative import"
flags "TODO/FIXME"

echo "# cross-cutting"
flags "\.map\(\) inside a ScrollView"
flags "Interactive element with no accessibilityRole"
flags "Platform.OS branch"

sees "hits carry the line number" '^2:export const Cart = forwardRef' "$out"

echo "# a tidy component"
cat > Tidy.tsx <<'TSX'
export function Tidy({ label }: { label: string }) {
  return <Pressable accessibilityRole="button"><Text>{label}</Text></Pressable>;
}
TSX
has "is clean" 0 '^clean — no mechanical smells$' bash "$scan" Tidy.tsx

echo "# double quotes"
cat > Quoted.tsx <<'TSX'
import { money } from "../../lib/money";
import { near } from "../near";
export function Quoted() {
  const user = useUser();
  if (!user) return null;
  const cart = useCart();
  return Platform.OS === "android" ? <Text>{money(cart.total)}</Text> : null;
}
TSX
out=$(bash "$scan" Quoted.tsx)
deep=$(under 'Deep relative import')
sees   "a double-quoted deep import"         '^1:' "$deep"
misses "one level up is not deep"            '^2:' "$deep"
flags  "Platform.OS branch"
unflags "Hook on the line of an if, for or while"
unflags "useEffect"

echo "# forms and text size"
cat > Code.tsx <<'TSX'
export function Code() {
  return (
    <View>
      <input onPaste={(e) => e.preventDefault()} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} />
      <TextInput contextMenuHidden />
      <Text allowFontScaling={false} style={{ fontSize: 10 }}>x</Text>
      <Text style={{ fontSize: 14 }}>y</Text>
      <Text className="font-medium text-[10px]">z</Text>
    </View>
  );
}
TSX
out=$(bash "$scan" Code.tsx)
paste=$(under 'Paste refused')
sees   "onPaste with preventDefault"       '^4:' "$paste"
sees   "contextMenuHidden"                 '^5:' "$paste"
flags  "allowFontScaling=\{false\}"
small=$(under 'Font size under 11')
sees   "a font size of 10"                 '^6:' "$small"
misses "a font size of 14"                 '^7:' "$small"
sees   "an arbitrary class of 10px"        '^8:' "$small"
flags  "Enter key handled with no isComposing"
sed -i.bak 's/if (e.key/if (!e.nativeEvent.isComposing \&\& e.key/' Code.tsx
out=$(bash "$scan" Code.tsx)
unflags "Enter key handled with no isComposing"

echo "# a font size of the theme"
mkdir -p "$tmp/tw/src" && cd "$tmp/tw" && mkdir .git
cat > tailwind.config.js <<'JS'
module.exports = { theme: { extend: { fontSize: { '2xs': ['10px', { lineHeight: '14px' }], tiny: '0.625rem', md: ['15px', { lineHeight: '20px' }] } } } };
JS
cat > src/Note.tsx <<'TSX'
export function Note() {
  return <Text className="text-muted text-2xs font-medium">a</Text>;
}
export const Other = () => <Text className="text-md text-tiny-ish">b</Text>;
TSX
out=$(bash "$scan" src/Note.tsx)
theme=$(under 'Font size of the theme under 11 px')
sees   "names the size"                    'text-2xs is 10px' "$out"
sees   "the class of 10 px"                '^2:' "$theme"
misses "a class of 15 px and a longer name" '^4:' "$theme"
rm tailwind.config.js
out=$(bash "$scan" src/Note.tsx)
unflags "Font size of the theme under 11 px"
cd "$tmp/app"

echo "# NativeWind spacing and hand-built requests"
mkdir -p "$tmp/nw" && cd "$tmp/nw"
echo '{"dependencies":{"nativewind":"4"}}' > package.json
cat > List.tsx <<'TSX'
export function List() {
  const token = await getToken();
  fetch('/api/x', { headers: { Authorization: token } });
  return <View className="flex space-y-2 gap-2" />;
}
TSX
out=$(bash "$scan" List.tsx)
flags "space-x / space-y / divide on NativeWind"
flags "getToken\\(\\) and fetch\\(\\) in a component"
rm package.json
out=$(bash "$scan" List.tsx)
unflags "space-x / space-y / divide on NativeWind"
cd "$tmp/app"

echo "# mode line"
out=$(SCAN_TEXT_ONLY=1 bash "$scan" Tidy.tsx)
sees "text mode says so" '^mode: text — SCAN_TEXT_ONLY is set$' "$out"
out=$(env -u SCAN_TEXT_ONLY AST_GREP=/nonexistent/ast-grep bash "$scan" Tidy.tsx)
sees "a broken ast-grep falls back to text" '^mode: text — ast-grep failed' "$out"
sees "and still scans" '^clean — no mechanical smells$' "$out"

if [ -n "${AST_GREP:-$(command -v ast-grep 2>/dev/null)}" ] && [ -z "${SCAN_TEXT_ONLY:-}" ]; then
  echo "# ast mode: wrapped code, comments and strings"
  cat > Ast.tsx <<'TSX'
// forwardRef is gone on 19; no console.log here
export function Ast({ open }: { open: boolean }) {
  if (open)
    useTracking();
  return <a href="#deadbeef" title="console.log">x</a>;
}
TSX
  out=$(bash "$scan" Ast.tsx)
  sees  "names the mode" '^mode: ast \(ast-grep ' "$out"
  unflags "forwardRef"
  unflags "console.\* left in"
  unflags "Raw hex colors"
  flags "Hook on the line of an if, for or while"
  eq    "the hook on the next line is located" "$(under 'Hook on the line' | cut -d: -f1)" 4
  printf 'export function A() {\n  if (x) { const f = () => useThing(); }\n}\n' > Cb.tsx
  out=$(bash "$scan" Cb.tsx)
  unflags "Hook on the line of an if, for or while"

  echo "# ast mode: .ts and .js files"
  cat > hooks.ts <<'TS'
const pick = <T,>(xs: T[]) => xs[0];
export function useCart(id: string) {
  const cart = load(id) as any;
  console.log(cart);
  return cart!.total;
}
TS
  out=$(bash "$scan" hooks.ts)
  sees  "a .ts file is parsed" '^mode: ast \(ast-grep ' "$out"
  flags "any / as any"
  flags "console.\* left in"
  flags "Non-null assertion"
  printf 'export const B = forwardRef((p, ref) => <b style={{ color: "#fff" }} className="x" />);\n' > B.jsx
  out=$(bash "$scan" B.jsx)
  flags "forwardRef"
  flags "Raw hex colors"
  flags "Mixed styling systems"
else
  echo "# skip ast mode: ast-grep not installed"
fi

echo "# input"
has "no argument"  1 '^usage: scan.sh <component.tsx>$' bash "$scan"
has "missing file" 1 '^not found: Nope.tsx$'            bash "$scan" Nope.tsx

finish
