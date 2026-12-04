#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
scan="$here/scan.sh"

flags()   { sees "$1" "^## $1" "$out"; }
unflags() { misses "no: $1" "^## $1" "$out"; }

mkdir -p "$tmp/app" && cd "$tmp/app"
cat > cart.test.ts <<'TS'
import { total } from './cart';
import { build } from './test-utils/build';
vi.mock('./cart');
let cache = {};
describe('cart', () => {
  it.only('works', async () => {
    const api: any = vi.fn() as any as Mock;
    expect(true).toBe(true);
    expect(total([])).toBeDefined();
    expect(api).toHaveBeenCalledWith(1);
  });
  it('waits', async () => {
    await new Promise(resolve => setTimeout(resolve, 100));
    await waitFor(() => screen.getByText('x'), { timeout: 5000 });
    const id = Math.random();
    vi.spyOn(service, 'load');
    try {
      await fetch('https://api.example.com/cart');
    } catch (e) {
      console.log(e); // TODO
      expect(e.message).toMatch(/cart/);
    }
  });
  it('renders', () => { expect(tree).toMatchSnapshot(); });
  it('is empty', () => {});
  it('is empty too', () => {});
  it('is empty three', () => {});
});
TS
out=$(bash "$scan" cart.test.ts)
eq "exits 0" "$?" 0

echo "# can it fail"
flags "Focused or skipped test left in"
flags "Tautological assertion"
flags "Weak assertion"
flags "Assertion on a mock call"
flags "Assertion inside a condition or catch"
flags "Swallowed act"
flags "Fewer assertions \(5\) than test blocks \(6\)"

echo "# mocking"
flags "Mocks the module under test \(./cart\)"
flags "Mock typed any"
flags "spyOn on the subject's own method"

echo "# determinism"
flags "Real time"
flags "Long waitFor timeout"
flags "Random data without a seed"
flags "Module-level mutable state"
flags "Real network or filesystem in a unit test"

echo "# the rest"
flags "Snapshot"
flags "Test name describes a method or is empty of behaviour"
flags "console.\* in a test"
flags "TODO/FIXME"

echo "# a helper import is not the subject"
cat > helper.test.ts <<'TS'
import { build } from './test-utils/build';
vi.mock('./test-utils/build');
it('adds the item', () => { expect(build().items).toEqual([1]); });
TS
out=$(bash "$scan" helper.test.ts)
unflags "Mocks the module under test"

echo "# localhost is not a real network"
cat > local.test.ts <<'TS'
it('answers', async () => { expect(await call('http://localhost:3000/x')).toEqual({ ok: 1 }); });
TS
has "is clean" 0 '^clean — no mechanical smells$' bash "$scan" local.test.ts

echo "# a condition with no assertion, a URL that is data"
cat > branch.test.ts <<'TS'
it('opens the link', () => {
  if (process.env.CI) {
    setup();
  }
  for (const row of rows) {
    if (row.kind === 'x') {
      expect(row.total).toBe(3);
    }
  }
  expect(link.href).toBe('https://example.com/docs');
});
TS
out=$(bash "$scan" branch.test.ts)
conditional=$(under 'Assertion inside a condition or catch')
sees   "an assertion under an if"            '^6:' "$conditional"
misses "an if with no assertion in it"       '^2:' "$conditional"
unflags "Real network or filesystem in a unit test"

echo "# table tests are test blocks"
cat > table.test.ts <<'TS'
it.each([[1, 2], [3, 4]])('adds %i', (a, b) => {});
test.each`
  a | b
`('sums $a', ({ a }) => {});
it.todo('later');
it('checks', () => { expect(sum(1, 1)).toBe(2); });
TS
out=$(bash "$scan" table.test.ts)
flags "Fewer assertions \(1\) than test blocks \(3\)"

echo "# mode line"
out=$(SCAN_TEXT_ONLY=1 bash "$scan" local.test.ts)
sees "text mode says so" '^mode: text — SCAN_TEXT_ONLY is set$' "$out"
out=$(env -u SCAN_TEXT_ONLY AST_GREP=/nonexistent/ast-grep bash "$scan" local.test.ts)
sees "a broken ast-grep falls back to text" '^mode: text — ast-grep failed' "$out"
sees "and still scans" '^clean — no mechanical smells$' "$out"

if [ -n "${AST_GREP:-$(command -v ast-grep 2>/dev/null)}" ] && [ -z "${SCAN_TEXT_ONLY:-}" ]; then
  echo "# ast mode: wrapped code and comments"
  cat > ast.test.ts <<'TS'
// was it.only('x') with expect(true).toBe(true) and console.log
it('rejects a bad id', async () => {
  await load('bad')
    .catch(
      (e) => {
        expect(e.code).toBe(404);
      });
});
it('loads', async () => {
  expect(await load('a')).toEqual({ id: 'a' });
});
TS
  out=$(bash "$scan" ast.test.ts)
  sees  "names the mode" '^mode: ast \(ast-grep ' "$out"
  flags "Assertion inside a condition or catch"
  eq    "the wrapped .catch is located" "$(under 'Assertion inside a condition or catch' | cut -d: -f1)" 4
  unflags "Focused or skipped test left in"
  unflags "Tautological assertion"
  unflags "console.\* in a test"
  unflags "Fewer assertions"
  cat > wrapped.test.tsx <<'TSX'
it('shows', async () => {
  render(<Cart />);
  await waitFor(() => screen.getByText('x'), {
    timeout: 5000,
  });
});
TSX
  out=$(bash "$scan" wrapped.test.tsx)
  flags "Long waitFor timeout"
  flags "Fewer assertions \(0\) than test blocks \(1\)"
else
  echo "# skip ast mode: ast-grep not installed"
fi

echo "# input"
has "no argument"  1 '^usage: scan.sh <test file>$' bash "$scan"
has "missing file" 1 '^not found: nope.test.ts$'    bash "$scan" nope.test.ts

finish
