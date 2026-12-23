#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
surface="$here/surface.mjs"
tab=$'\t'

rows() { printf '%s\n' "$1" | grep -E "^$2${tab}"; }

out=$(node "$surface" "$here/fixtures/angular" 2>&1)
code=$?
eq    "angular: exits 0" "$code" 0
eq    "angular: line 1" "$(printf '%s\n' "$out" | sed -n 1p)" "mode: ast-grep"
eq    "angular: line 2" "$(printf '%s\n' "$out" | sed -n 2p)" "stack: angular"
sees  "angular: ROUTE /people/:id joined through lazy module" "^ROUTE${tab}[^${tab}]+${tab}/people/:id\$" "$out"
sees  "angular: ROUTE /settings from loadComponent" "^ROUTE${tab}[^${tab}]+${tab}/settings\$" "$out"
sees  "angular: DIALOG names XDialogComponent" "^DIALOG${tab}[^${tab}]+${tab}.*XDialogComponent" "$out"
for kind in TAB FORM PAGINATOR TABLE FILTER; do
  sees "angular: $kind row present" "^$kind${tab}" "$out"
done

bad=$(printf '%s\n' "$out" | sed '1,2d;$d' | awk -F'\t' 'NF != 3 || $2 !~ /^[^\t]+:[0-9]+$/ {print}')
[ -n "$(printf '%s\n' "$out" | sed '1,2d;$d')" ] || bad="no rows"
eq    "angular: every row has 3 fields and file:line in field 2" "$bad" ""

last=$(printf '%s\n' "$out" | tail -n 1)
sees  "angular: last line is the candidate count" '^SURFACE: [0-9]+ candidates — a list, not a proof of completeness$' "$last"
n=$(printf '%s\n' "$out" | sed '1,2d;$d' | grep -c .)
eq    "angular: count equals row count" "$last" "SURFACE: $n candidates — a list, not a proof of completeness"

out=$(node "$surface" "$here/fixtures/react" 2>&1)
eq    "react: exits 0" "$?" 0
eq    "react: line 2" "$(printf '%s\n' "$out" | sed -n 2p)" "stack: react-router"
sees  "react: ROUTE /orders/:orderId" "^ROUTE${tab}[^${tab}]+${tab}/orders/:orderId\$" "$out"
sees  "react: DIALOG row from <dialog" "^DIALOG${tab}[^${tab}]+:[0-9]+${tab}" "$out"

mkdir -p "$tmp/empty"
out=$(node "$surface" "$tmp/empty" 2>&1)
eq    "unknown: exits 0" "$?" 0
eq    "unknown: line 2" "$(printf '%s\n' "$out" | sed -n 2p)" "stack: unknown"
eq    "unknown: last line" "$(printf '%s\n' "$out" | tail -n 1)" "SURFACE: no extractor for this stack — build the map from code"
misses "unknown: no rows" "^(ROUTE|DIALOG|TAB|FORM|TABLE|FILTER|PAGINATOR|MENU)${tab}" "$out"

out=$(node "$surface" --diff "$here/fixtures/ui-map.json" "$here/fixtures/angular" 2>&1)
eq    "diff: exits 0" "$?" 0
gone=$(rows "$out" GONE)
eq    "diff: exactly one GONE" "$(printf '%s\n' "$gone" | grep -c .)" 1
sees  "diff: GONE names the missing component" "ghost.component" "$gone"
news=$(rows "$out" NEW)
eq    "diff: NEW count is exactly the unmapped candidates" "$(printf '%s\n' "$news" | grep -c .)" 20
for want in "ROUTE${tab}[^${tab}]+${tab}/people( |\$)" "ROUTE${tab}[^${tab}]+${tab}/settings" "ROUTE${tab}[^${tab}]+${tab}/bare" "ROUTE${tab}[^${tab}]+${tab}/dynamic" "ROUTE${tab}[^${tab}]+${tab}/feat/list" \
  "DIALOG${tab}[^${tab}]+${tab}.*XDialogComponent" "DIALOG${tab}[^${tab}]+${tab}.*epDialogService" "DIALOG${tab}[^${tab}]+${tab}.*_createUnitDialogService" \
  "DIALOG${tab}[^${tab}]+${tab}.*FooDialogComponent" "DIALOG${tab}[^${tab}]+${tab}.*BarModalComponent" "DIALOG${tab}[^${tab}]+${tab}.*BazSheetComponent" "DIALOG${tab}[^${tab}]+${tab}.*someDialogService" "DIALOG${tab}[^${tab}]+${tab}.*ADialogComponent" "DIALOG${tab}[^${tab}]+${tab}.*BDialogComponent" "DIALOG${tab}[^${tab}]+${tab}.*ChainedDialogComponent" "DIALOG${tab}[^${tab}]+${tab}.*GenericDialogComponent" "DIALOG${tab}[^${tab}]+${tab}.*SameLineGenericComponent" \
  "TABLE${tab}" "FILTER${tab}" "PAGINATOR${tab}"; do
  sees "diff: NEW row $want" "^NEW${tab}$want" "$news"
done
misses "diff: mapped PersonComponent TAB is not NEW" "^NEW${tab}TAB${tab}" "$news"
misses "diff: mapped PersonComponent FORM is not NEW" "^NEW${tab}FORM${tab}" "$news"
sees  "diff: last line" '^SURFACE DIFF: [0-9]+ new, 1 gone$' "$(printf '%s\n' "$out" | tail -n 1)"

out=$(node "$surface" "$here/fixtures/angular" 2>&1)
dialogs=$(rows "$out" DIALOG)
eq    "dialog: one row per call site" "$(printf '%s\n' "$dialogs" | grep -c .)" 12
for name in XDialogComponent epDialogService _createUnitDialogService FooDialogComponent BarModalComponent BazSheetComponent someDialogService ADialogComponent BDialogComponent ChainedDialogComponent GenericDialogComponent SameLineGenericComponent; do
  eq  "dialog: exactly one row names $name" "$(printf '%s\n' "$dialogs" | grep -c -- "$name")" 1
done
sees  "dialog: multi-line open() row points at the open( line" "^DIALOG${tab}src/app/people/dialog-callers.component.ts:14${tab}.*FooDialogComponent" "$dialogs"

sees  "route: lazy target without route array" "^ROUTE${tab}[^${tab}]+${tab}/bare.*\(lazy target has no route array" "$out"
sees  "route: loadChildren without import spec" "^ROUTE${tab}[^${tab}]+${tab}/dynamic.*\(lazy target not named" "$out"

cp -R "$here/fixtures/angular" "$tmp/unreadable"
echo "export const x = 1;" > "$tmp/unreadable/src/app/secret.ts"
chmod 000 "$tmp/unreadable/src/app/secret.ts"
if [ "$(id -u)" = 0 ]; then
  echo "skip - unreadable file (running as root)"
else
  out=$(node "$surface" "$tmp/unreadable" 2>&1)
  code=$?
  eq    "unreadable: exits 1" "$code" 1
  sees  "unreadable: says it could not read" "^SURFACE: could not read " "$out"
  sees  "unreadable: names the file" "^SURFACE: could not read .*src/app/secret\\.ts" "$out"
fi

out=$(SURFACE_LIMIT=3 node "$surface" "$here/fixtures/angular" 2>&1)
body=$(printf '%s\n' "$out" | sed '1,2d' | grep -E "^(ROUTE|DIALOG|TAB|FORM|TABLE|FILTER|PAGINATOR|MENU)${tab}")
eq    "limit: at most 3 rows" "$(printf '%s\n' "$body" | grep -c .)" 3
sees  "limit: says how many rows were cut" '… \+[0-9]+ more rows \(raise SURFACE_LIMIT' "$out"
sees  "limit: last line keeps the true count" '^SURFACE: [1-9][0-9] candidates — a list, not a proof of completeness$' "$(printf '%s\n' "$out" | tail -n 1)"

cp -R "$here/fixtures/angular" "$tmp/diffapp"
echo '<mat-tab label="History"></mat-tab>' >> "$tmp/diffapp/src/app/people/person.component.html"
out=$(node "$surface" --diff "$here/fixtures/ui-map.json" "$tmp/diffapp" 2>&1)
sees  "diff: new TAB in a mapped component is NEW" "^NEW${tab}TAB${tab}src/app/people/person.component.html:[0-9]+${tab}.*History" "$out"
eq    "diff: new TAB adds exactly one TAB row" "$(rows "$out" NEW | grep -c "^NEW${tab}TAB${tab}")" 1

out=$(node "$surface" "$here/fixtures/angular" 2>&1)
form=$(rows "$out" FORM | grep "person.component.html")
eq    "form: person FORM detail is the formGroup binding" "$(printf '%s\n' "$form" | cut -f3)" '[formGroup]="form"'

node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1]));for(const s of m.screens)for(const t of s.states)delete t.surface;console.log(JSON.stringify(m))' "$here/fixtures/ui-map.json" > "$tmp/map-no-surface.json"
out=$(node "$surface" --diff "$tmp/map-no-surface.json" "$here/fixtures/angular" 2>&1)
sees  "diff: without surface lists, Details TAB is NEW" "^NEW${tab}TAB${tab}[^${tab}]*person.component.html:[0-9]+${tab}.*Details" "$out"
sees  "diff: without surface lists, person FORM is NEW" "^NEW${tab}FORM${tab}[^${tab}]*person.component.html:[0-9]+${tab}" "$out"
sees  "diff: without surface lists, last line counts them" '^SURFACE DIFF: 22 new, 1 gone$' "$(printf '%s\n' "$out" | tail -n 1)"

sees  "dialog: chained call row points at the .open( line" "^DIALOG${tab}src/app/people/dialog-callers.component.ts:30${tab}.*someDialogService" "$(node "$surface" "$here/fixtures/angular" 2>&1)"
eq    "dialog: two calls on one line give two rows" "$(rows "$(node "$surface" "$here/fixtures/angular" 2>&1)" DIALOG | grep -c 'dialog-callers.component.ts:34')" 2

node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1]));m.screens.push({id:"bare",area:"misc",route:"/bare",params:{},component:"src/app/bare/bare.module.ts",roles:["admin"],states:[{id:"bare-page",kind:"page",reach:[],write:false}]});console.log(JSON.stringify(m))' "$here/fixtures/ui-map.json" > "$tmp/map-bare.json"
out=$(node "$surface" --diff "$tmp/map-bare.json" "$here/fixtures/angular" 2>&1)
misses "diff: mapped /bare route is not NEW despite its note" "^NEW${tab}ROUTE${tab}[^${tab}]+${tab}/bare" "$out"
sees   "diff: other routes stay NEW when /bare is mapped" "^NEW${tab}ROUTE${tab}[^${tab}]+${tab}/dynamic" "$out"

out=$(node "$surface" "$here/fixtures/angular" 2>&1)
sees  "dialog: chained call with a class names the class, not the receiver" "^DIALOG${tab}src/app/people/dialog-callers.component.ts:[0-9]+${tab}ChainedDialogComponent" "$out"
misses "dialog: chained call with a class does not name the receiver" "^DIALOG${tab}[^${tab}]+${tab}dialog\$" "$out"

out=$(node "$surface" --diff "$here/fixtures/ui-map.json" "$tmp/empty" 2>&1)
eq    "diff on unknown stack: exits 0" "$?" 0
sees  "diff on unknown stack: GONE for each missing component" "^GONE${tab}.*person.component.ts" "$out"
sees  "diff on unknown stack: GONE for the ghost component" "^GONE${tab}.*ghost.component.ts" "$out"
sees  "diff on unknown stack: last line" '^SURFACE DIFF: 0 new, [0-9]+ gone$' "$(printf '%s\n' "$out" | tail -n 1)"

cp -R "$here/fixtures/angular" "$tmp/app (copy)+1"
out=$(node "$surface" "$tmp/app (copy)+1" 2>&1)
sees  "odd path: ROUTE row is relative to the app root" "^ROUTE${tab}src/app/app\\.routes\\.ts:[0-9]+${tab}" "$out"
absolute=$(printf '%s\n' "$out" | sed '1,2d;$d' | awk -F'\t' '$2 !~ /^src\// {print}')
eq    "odd path: every row is relative to the app root" "$absolute" ""

head30=$(sed -n '1,30p' "$surface")
sees  "header lists the JSX limit" "JSX" "$head30"

out=$(node "$surface" "$here/fixtures/angular" 2>&1)
generic_line=$(grep -n '\.open<FooDialogComponent' "$here/fixtures/angular/src/app/people/dialog-callers.component.ts" | cut -d: -f1)
sees  "dialog: generic chained open names the first argument" "^DIALOG${tab}src/app/people/dialog-callers.component.ts:$generic_line${tab}GenericDialogComponent\$" "$out"
eq    "dialog: generic chained open does not name a type argument" "$(rows "$out" DIALOG | grep -c "dialog-callers.component.ts:$generic_line${tab}FooDialogComponent")" 0
sees  "dialog: same-line generic open names the first argument" "^DIALOG${tab}[^${tab}]+${tab}SameLineGenericComponent\$" "$out"

out=$(node "$surface" "$here/fixtures/angular" 2>&1)
sees  "route: tsconfig path alias resolves the lazy target" "^ROUTE${tab}[^${tab}]+${tab}/feat/list\$" "$out"

node_dir=$(dirname "$(command -v node)")
bare_path="/usr/bin:/bin:$node_dir"
if PATH="$bare_path" command -v ast-grep > /dev/null 2>&1 || PATH="$bare_path" command -v sg > /dev/null 2>&1; then
  echo "skip - ast-grep is on the minimal PATH"
else
  out=$(env PATH="$bare_path" AST_GREP=/nonexistent node "$surface" "$here/fixtures/angular" 2>&1)
  code=$?
  eq    "no ast-grep: exits 1" "$code" 1
  sees  "no ast-grep: says so" "^SURFACE: ast-grep not found" "$out"
fi

finish
