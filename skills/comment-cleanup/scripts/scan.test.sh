#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
scan="$here/scan.sh"

new_repo project
mkdir -p src node_modules/dep
cat > src/a.ts <<'TS'
// added retry for the flaky call
// see https://example.com/x
// ---------------
// 1. load the user
// const old = 1;
// eslint-disable-next-line
// eslint-disable-next-line no-console -- cli output
// TODO tidy
/** @param {string} name */
const a = 1; // trailing why
const url = "http://x//y";
TS
echo '// one comment' > src/b.ts
echo '// vendored'    > node_modules/dep/index.js
echo '// generated'   > src/types.d.ts
echo '// not code'    > notes.md
git add -A


out=$(bash "$scan")
eq   "exits 0"                               "$?" 0
sees "counts human and tool comments apart"  '^9 to judge in 2 files; 2 lines a tool reads, left alone$' "$out"
sees "densest file first"                    '^ *8 src/a.ts$' "$(under 'Per file' | head -1)"
misses "skips node_modules, .d.ts, non-code" 'node_modules|types\.d\.ts|notes\.md' "$out"
eq   "change description"                    "$(under 'Describes the change' | cut -d: -f1,2)" "src/a.ts:1"
eq   "link"                                  "$(under 'Names the outside world' | cut -d: -f1,2)" "src/a.ts:2"
eq   "banner"                                "$(under 'Banner' | cut -d: -f1,2)" "src/a.ts:3"
eq   "step number"                           "$(under 'Step number' | cut -d: -f1,2)" "src/a.ts:4"
eq   "commented-out code"                    "$(under 'Looks like commented-out code' | cut -d: -f1,2)" "src/a.ts:5"
eq   "suppression without a reason only"     "$(under 'Suppression with no reason' | cut -d: -f1,2)" "src/a.ts:6"
eq   "todo"                                  "$(under 'TODO' | cut -d: -f1,2)" "src/a.ts:8"
eq   "jsdoc types in typescript"             "$(under 'JSDoc repeating' | cut -d: -f1,2)" "src/a.ts:9"
misses "a URL is not a trailing comment"     'src/a.ts:11' "$out"

echo "# scope"
has   "a path limits the scan"        0 '^1 to judge in 1 files' bash "$scan" src/b.ts
has   "COMMENT_TOP limits the table"  0 '\(top 1\)'              env COMMENT_TOP=1 bash "$scan"
has   "COMMENT_EXT picks extensions"  0 'no source files in scope' env COMMENT_EXT=py bash "$scan"
lacks "an untracked file is not scanned" 'c\.ts' bash -c "echo '// new' > src/c.ts; bash '$scan'"

echo "# file names git would quote"
echo '// TODO odd name' > 'src/café one.ts'
git add -A
has   "a non-ASCII, spaced name is scanned" 0 'src/café one.ts:1:// TODO odd name' bash "$scan"
lacks "a plain name gets no such hit"       'src/b.ts:1:// TODO' bash "$scan"

echo "# java"
cat > src/Users.java <<'JAVA'
package app;

/**
 * Users.
 * @param id the id
 * @deprecated use find
 */
public class Users {
  String marker = "// added later";
  String block = """
      // 1. inside a text block
      /* TODO not this */
      """;
  char slash = '/'; // NOSONAR
  // NOSONAR the generated table trips the line length rule
  //noinspection unchecked
  //noinspection unchecked -- raw list from the legacy client
  // CHECKSTYLE:OFF: MagicNumber
  // CHECKSTYLE:OFF generated lookup table
  // CHECKSTYLE:ON
  // @formatter:off
  // @formatter:on
  // TODO split by tenant
  int ratio = a / b / c;
}
JAVA
git add -A
has "java is in the default extensions" 0 '^scanning: 1 files$' bash "$scan" src/Users.java
for text_only in "" 1; do
  out=$(SCAN_TEXT_ONLY=$text_only bash "$scan" src/Users.java)
  label="java${text_only:+, text mode}:"
  sees "$label suppression markers are left alone" '10 lines a tool reads' "$out"
  eq   "$label suppressions without a reason" "$(under 'Suppression with no reason' | cut -d: -f1,2 | paste -sd' ' -)" \
    "src/Users.java:14 src/Users.java:16 src/Users.java:18 src/Users.java:21"
  misses "$label a comment marker in a string is not a comment" 'Users.java:9:' "$out"
  sees "$label the TODO is listed" 'src/Users.java:23:  // TODO split by tenant' "$(under 'TODO')"
done
out=$(SCAN_TEXT_ONLY=1 bash "$scan" src/Users.java)
sees "java, text mode: text block lines count as comments" '^7 to judge in 1 files' "$out"
if [ -n "${AST_GREP:-$(command -v ast-grep 2>/dev/null)}" ] && [ -z "${SCAN_TEXT_ONLY:-}" ]; then
  out=$(bash "$scan" src/Users.java)
  sees "java, ast mode: names the mode"  '^mode: ast \(ast-grep ' "$out"
  sees "java, ast mode: text block lines are not comments" '^5 to judge in 1 files' "$out"
  eq   "java, ast mode: only the real TODO" "$(under 'TODO' | cut -d: -f1,2)" "src/Users.java:23"
  misses "java, ast mode: no step number from the text block" 'Step number' "$out"
fi
git rm -q --cached src/Users.java && rm src/Users.java

echo "# mode line"
has "text mode says so"                  0 '^mode: text — SCAN_TEXT_ONLY is set$' env SCAN_TEXT_ONLY=1 bash "$scan" src/b.ts
has "a broken ast-grep falls back to text" 0 '^mode: text — ast-grep failed' env -u SCAN_TEXT_ONLY AST_GREP=/nonexistent/ast-grep bash "$scan" src/b.ts
has "and still counts"                   0 '^1 to judge in 1 files' env -u SCAN_TEXT_ONLY AST_GREP=/nonexistent/ast-grep bash "$scan" src/b.ts

if [ -n "${AST_GREP:-$(command -v ast-grep 2>/dev/null)}" ] && [ -z "${SCAN_TEXT_ONLY:-}" ]; then
  echo "# ast mode: comment markers in code are not comments"
  cat > src/none.ts <<'TS'
const label = " // added later ";
const days = rate
  * 2024-01-15;
const help = `
// 1. open the cart
`;
TS
  cat > src/real.tsx <<'TSX'
/* first
   second */
const x = <div>{/* TODO later */}</div>;
TSX
  echo '// go comment' > src/main.go
  git add -A
  out=$(bash "$scan" src/none.ts)
  sees "names the mode"                   '^mode: ast \(ast-grep ' "$out"
  sees "a file with no comments has none" '^0 to judge in 0 files' "$out"
  out=$(bash "$scan" src/real.tsx)
  sees "every line of a block comment and a JSX comment count" '^3 to judge in 1 files' "$out"
  eq   "the JSX TODO is located" "$(under 'TODO' | cut -d: -f1,2)" "src/real.tsx:3"
  has  "an extension without a rule is read as text" 0 '^ *1 src/main.go$' \
    env COMMENT_EXT='tsx|go' bash "$scan" src/real.tsx src/main.go
  has  "the mode line names it"   0 '^mode: ast \(ast-grep .*\); text for \.go — no ast-grep rules$' \
    env COMMENT_EXT='tsx|go' bash "$scan" src/real.tsx src/main.go
  has  "only such files is text"  0 '^mode: text — no ast-grep rules for \.go$' \
    env COMMENT_EXT='go' bash "$scan" src/main.go
else
  echo "# skip ast mode: ast-grep not installed"
fi

echo "# outside git"
mkdir -p "$tmp/plain/src" && cd "$tmp/plain"
echo '// TODO later' > src/x.js
has "falls back to find" 0 'src/x.js:1:// TODO later' env GIT_CEILING_DIRECTORIES="$tmp" bash "$scan"

finish
