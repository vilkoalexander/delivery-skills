#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
map="$here/map.mjs"

new_repo app
mkdir -p .delivery-skills web/src

cat > .delivery-skills/verify.md <<'MD'
# Verify recipe

## Launch

```bash
npm run dev
```

- Ready when: `GET http://localhost:3000/health` answers 200
MD

cat > .delivery-skills/ui-audit.md <<'MD'
# UI audit layer

```json
{
  "viewports": [1280],
  "instances": [{"name": "local", "url": "http://localhost:3000", "shared": false}],
  "accounts": [{"role": "admin", "instance": "local", "userEnv": "UI_AUDIT_ADMIN_USER", "passwordEnv": "UI_AUDIT_ADMIN_PASSWORD"}],
  "signIn": {"url": "/login", "fill": {"#user": "$USER", "#pass": "$PASSWORD"}, "submit": "button", "ready": "nav"}
}
```
MD

cat > .delivery-skills/ui-map.json <<'JSON'
{
  "asOf": null,
  "app": "web",
  "screens": [
    {
      "id": "person",
      "area": "people",
      "route": "/people/:id",
      "params": {"id": "1"},
      "component": "src/person.component.ts",
      "roles": ["admin"],
      "states": [
        {"id": "person-page", "kind": "page", "reach": [], "write": false},
        {"id": "person-tab", "kind": "tab", "reach": [{"click": "role=tab[name=Details]"}], "write": false},
        {"id": "person-edit", "kind": "form", "reach": [{"click": "role=button[name=Edit]"}], "write": true}
      ]
    },
    {
      "id": "people-list",
      "area": "people",
      "route": "/people",
      "params": {},
      "component": "src/list.component.ts",
      "roles": ["admin"],
      "states": [
        {"id": "list-page", "kind": "page", "reach": [], "write": false},
        {"id": "list-filter", "kind": "filter", "reach": [{"fill": "#q", "value": "a"}], "write": false}
      ]
    },
    {
      "id": "prefs",
      "area": "settings",
      "route": "/settings",
      "params": {},
      "component": "src/prefs.component.ts",
      "roles": ["admin"],
      "states": [
        {"id": "prefs-page", "kind": "page", "reach": [], "write": false},
        {"id": "prefs-dialog", "kind": "dialog", "reach": [{"click": "text=Open"}], "write": false}
      ]
    }
  ]
}
JSON
echo "one" > web/src/person.component.ts
echo "one" > web/src/list.component.ts
echo "one" > web/src/prefs.component.ts
commit_all

base=.delivery-skills/ui-map.json

# variant NAME JS: copy of the base map mutated by JS (m is the parsed map)
variant() {
  node -e 'const fs=require("fs");const m=JSON.parse(fs.readFileSync(process.argv[1]));(new Function("m",process.argv[3]))(m);fs.writeFileSync(process.argv[2],JSON.stringify(m,null,2))' "$base" "$tmp/$1.json" "$2"
  echo "$tmp/$1.json"
}

echo "# check"
has "valid map is silent" 0 '' node "$map" check "$base"
has "fixture with surface field passes" 0 '' node "$map" check "$here/fixtures/ui-map.json"
has "duplicate screen id" 2 'duplicate screen' node "$map" check "$(variant dupscreen 'm.screens[1].id="person"')"
has "duplicate state id in a screen" 2 'duplicate state' node "$map" check "$(variant dupstate 'm.screens[0].states[1].id="person-page"')"
has "route param without value" 2 'no param id' node "$map" check "$(variant noparam 'm.screens[0].params={}')"
has "non-page state without reach" 2 'no reach' node "$map" check "$(variant noreach 'm.screens[0].states[1].reach=[]')"
has "unknown kind" 2 'unknown kind' node "$map" check "$(variant badkind 'm.screens[0].states[1].kind="carousel"')"
has "role not in layer" 2 'unknown role' node "$map" check "$(variant badrole 'm.screens[0].roles=["ghost"]')"

echo "# --app"
site=$(variant site 'm.screens.forEach((s)=>{s.roles=["visitor"]})')
cp "$site" .delivery-skills/ui-map.site.json
echo '{"instances": [{"name": "local", "url": "http://localhost:4201", "shared": false}]}' > .delivery-skills/ui-audit.site.json
has "the map of another app fails against the default layer" 2 'unknown role visitor' node "$map" check .delivery-skills/ui-map.site.json
has "a layer with no account: a role is only a name" 0 '' node "$map" check .delivery-skills/ui-map.site.json --app site
eq "the index of artifacts keeps the map of the default app" "$(node -p 'require("./.delivery-skills/.artifacts.json")["ui-map"].path')" ".delivery-skills/ui-map.json"
has "states of the map of another app" 0 '"role":"visitor"' node "$map" states .delivery-skills/ui-map.site.json --app site --area people
has "an app with no layer file" 2 'no layer file' node "$map" check .delivery-skills/ui-map.site.json --app shop
rm .delivery-skills/ui-map.site.json .delivery-skills/ui-audit.site.json

echo "# write fails closed, safe ids, reach keys"
has "non-page state without a write flag" 2 'write' node "$map" check "$(variant nowrite 'delete m.screens[0].states[1].write')"
has "write:false state with a non-boolean write" 2 'write' node "$map" check "$(variant strwrite 'm.screens[0].states[1].write="no"')"
has "write:false click on Delete without reason" 2 'role=button\[name=Delete\]' node "$map" check "$(variant delnoreason 'm.screens[0].states[1].reach=[{click:"role=button[name=Delete]"}]')"
has "write:false click on Delete with reason" 0 '' node "$map" check "$(variant delreason 'm.screens[0].states[1].reach=[{click:"role=button[name=Delete]"}];m.screens[0].states[1].reason="opens a read-only preview"')"
has "write:true click on Delete needs no reason" 0 '' node "$map" check "$(variant delwrite 'm.screens[0].states[1].reach=[{click:"role=button[name=Delete]"}];m.screens[0].states[1].write=true')"
has "state id with a path" 2 'a/\.\./b' node "$map" check "$(variant badstateid 'm.screens[0].states[1].id="a/../b"')"
has "screen id with a path" 2 'a/\.\./b' node "$map" check "$(variant badscreenid 'm.screens[0].id="a/../b"')"
has "state id with a space" 2 'a b' node "$map" check "$(variant spacestateid 'm.screens[0].states[1].id="a b"')"
has "unknown reach step key" 2 'clik' node "$map" check "$(variant badkey 'm.screens[0].states[1].reach=[{clik:"x"}]')"
has "every known reach key passes" 0 '' node "$map" check "$(variant allkeys 'm.screens[0].states[1].reach=[{click:"#a"},{fill:"#q",value:"x"},{press:"Enter"},{wait:100},{goto:"/x"}]')"

has "page state with empty reach and no write passes" 0 '' node "$map" check "$(variant pagenowrite 'delete m.screens[0].states[0].write')"
has "states refuses a screen id with a path" 2 '\.\./x' node "$map" states "$(variant statesbadid 'm.screens[0].id="../x"')" --area people
has "states refuses a state id with a path" 2 '\.\./x' node "$map" states "$(variant statesbadstate 'm.screens[0].states[1].id="../x"')" --area people

echo "# summary"
out=$(node "$map" summary "$base" 2>&1)
sees "summary prints reach selectors" 'role=tab\[name=Details\]' "$out"
sees "summary prints a fill selector" '#q' "$out"
eq "summary exit 0" "$(node "$map" summary "$base" > /dev/null 2>&1; echo $?)" 0
people=$(printf '%s\n' "$out" | grep -E '^ *people' | head -1)
settings=$(printf '%s\n' "$out" | grep -E '^ *settings' | head -1)
eq "one line per area" "$(printf '%s\n' "$out" | grep -cE '^ *(people|settings)')" 2
sees "people: 2 screens" '(2 screens|screens[ =:]+2)' "$people"
sees "people: 2 pages" '(2 page|page[ =:]+2)' "$people"
sees "people: 1 tab" '(1 tab|tab[ =:]+1)' "$people"
sees "people: 1 form" '(1 form|form[ =:]+1)' "$people"
sees "people: 1 filter" '(1 filter|filter[ =:]+1)' "$people"
sees "people: 1 write state" '(1 write|write[ =:]+1)' "$people"
sees "people: roles" 'admin' "$people"
sees "settings: 1 screen" '(1 screens?|screens[ =:]+1)' "$settings"
sees "settings: 1 dialog" '(1 dialog|dialog[ =:]+1)' "$settings"
sees "settings: 0 write states" '(0 write|write[ =:]+0)' "$settings"
misses "no features directory: no feature lines" '(NO FEATURE|NO AREA|features:)' "$out"
mkdir -p .delivery-skills/features
printf '# Index\n\nArea: settings\n' > .delivery-skills/features/README.md
printf '# People list\n\nFind a person.\nArea: people\n' > .delivery-skills/features/people.md
printf '# Billing\n\nArea: billing, people\n' > .delivery-skills/features/billing.md
out=$(node "$map" summary "$base" 2>&1)
sees "area lists its feature files" '^  features: billing\.md, people\.md$' "$out"
sees "area with no feature file" '^NO FEATURE: settings$' "$out"
misses "area with a feature file is not flagged" 'NO FEATURE: people' "$out"
sees "feature file naming an area the map lacks" '^NO AREA: billing \(billing\.md\)$' "$out"
eq "one line per area with features" "$(printf '%s\n' "$out" | grep -cE '^ *(people|settings)')" 2
rm -rf .delivery-skills/features

echo "# stamp and drift"
has "unstamped map" 0 'UNSTAMPED' node "$map" drift "$base"
out=$(node "$map" drift "$base" 2>&1)
eq "unstamped last line" "$(printf '%s\n' "$out" | tail -1)" 'MAP: 0 drift'
has "stamp succeeds on clean components" 0 '' node "$map" stamp "$base"
eq "stamp writes HEAD into asOf" "$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).asOf' "$base")" "$(git rev-parse HEAD)"
out=$(node "$map" drift "$base" 2>&1)
sees "no drift right after stamp" '^MAP: 0 drift$' "$out"
misses "no DRIFT line right after stamp" '^DRIFT' "$out"
echo "two" > web/src/person.component.ts
out=$(node "$map" drift "$base" 2>&1)
code=$?
eq "drift exit 0" "$code" 0
sees "uncommitted edit reported" 'DRIFT .*person\.component\.ts' "$out"
misses "untouched component not reported" 'list\.component|prefs\.component' "$out"
eq "drift last line" "$(printf '%s\n' "$out" | tail -1)" 'MAP: 1 drift'

echo "# stamp refuses a dirty component"
before=$(cksum < "$base")
has "stamp refuses" 1 'uncommitted.*person\.component\.ts' node "$map" stamp "$base"
eq "map file unchanged after refusal" "$(cksum < "$base")" "$before"
git checkout -q web/src/person.component.ts

echo "# states"
out=$(node "$map" states "$base" --area people --role admin 2>&1)
eq "states exit 0" "$(node "$map" states "$base" --area people --role admin > /dev/null 2>&1; echo $?)" 0
eq "one line per people state" "$(printf '%s\n' "$out" | grep -c .)" 5
eq "every line is JSON with the fields" "$(printf '%s\n' "$out" | node -e '
const l=require("fs").readFileSync(0,"utf8").trim().split("\n").map(JSON.parse);
const k=["screen","state","role","reach","write","url"];
console.log(l.every(r=>k.every(f=>f in r)&&Array.isArray(r.reach)))')" true
eq "area filter drops other areas" "$(printf '%s\n' "$out" | node -e '
const l=require("fs").readFileSync(0,"utf8").trim().split("\n").map(JSON.parse);
console.log(l.some(r=>r.screen==="prefs"))')" false
eq "url has params filled" "$(printf '%s\n' "$out" | node -e '
const l=require("fs").readFileSync(0,"utf8").trim().split("\n").map(JSON.parse);
console.log(l.find(r=>r.state==="person-tab").url)')" '/people/1'
eq "url without params is the route" "$(printf '%s\n' "$out" | node -e '
const l=require("fs").readFileSync(0,"utf8").trim().split("\n").map(JSON.parse);
console.log(l.find(r=>r.state==="list-page").url)')" '/people'
eq "write and role carried" "$(printf '%s\n' "$out" | node -e '
const l=require("fs").readFileSync(0,"utf8").trim().split("\n").map(JSON.parse);
const r=l.find(r=>r.state==="person-edit");console.log(r.write+" "+r.role+" "+r.screen)')" 'true admin person'
out=$(node "$map" states "$base" --role admin 2>&1)
eq "no --area keeps all areas" "$(printf '%s\n' "$out" | grep -c .)" 7

echo "# unreadable maps"
printf 'not json' > "$tmp/notjson.json"
printf '{"asOf":null,"app":"web"}' > "$tmp/noscreens.json"
for c in "missing file:$tmp/nope.json" "non-JSON file:$tmp/notjson.json" "no screens array:$tmp/noscreens.json"; do
  label=${c%%:*}; file=${c#*:}
  out=$(node "$map" check "$file" 2>&1); code=$?
  eq "check $label exit 2" "$code" 2
  sees "check $label reason" '^MAP: ' "$out"
  misses "check $label no stack" '^ +at ' "$out"
done

echo "# invalid layer"
sed 's/"role": "admin",/"role": "admin", "password": "x",/' .delivery-skills/ui-audit.md > "$tmp/badlayer.md"
out=$(UI_AUDIT_LAYER="$tmp/badlayer.md" node "$map" check "$base" 2>&1); code=$?
eq "invalid layer exit 2" "$code" 2
sees "invalid layer reason shown" 'passwordEnv' "$out"

echo "# state roles"
has "state role not in layer" 2 'unknown role' node "$map" check "$(variant staterole 'm.screens[0].states[1].roles=["ghost"]')"

echo "# drift guards"
has "asOf not in history" 2 'not in history' node "$map" drift "$(variant badsha 'm.asOf="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"')"
gone=$(variant gone 'm.screens[2].component="src/missing.component.ts"')
head=$(git rev-parse HEAD)
node -e 'const fs=require("fs");const m=JSON.parse(fs.readFileSync(process.argv[1]));m.asOf=process.argv[2];fs.writeFileSync(process.argv[1],JSON.stringify(m,null,2))' "$gone" "$head"
out=$(node "$map" drift "$gone" 2>&1)
sees "missing component reported" '^(GONE|DRIFT) .*missing\.component\.ts' "$out"
misses "missing component is not 0 drift" '^MAP: 0 drift$' "$out"
out=$(node "$map" stamp "$gone" 2>&1); code=$?
eq "stamp refuses missing component" "$code" 1
sees "stamp names the missing path" 'missing\.component\.ts' "$out"

echo "# shared component"
shared=$(variant shared 'm.screens[1].component=m.screens[0].component')
node -e 'const fs=require("fs");const m=JSON.parse(fs.readFileSync(process.argv[1]));m.asOf=process.argv[2];fs.writeFileSync(process.argv[1],JSON.stringify(m,null,2))' "$shared" "$head"
echo "three" > web/src/person.component.ts
out=$(node "$map" drift "$shared" 2>&1)
eq "shared component reported once" "$(printf '%s\n' "$out" | grep -c '^DRIFT')" 1
eq "shared component counts once" "$(printf '%s\n' "$out" | tail -1)" 'MAP: 1 drift'
git checkout -q web/src/person.component.ts

echo "# states errors and urls"
has "unknown area" 2 'no screen in area nosuch' node "$map" states "$base" --area nosuch
has "unknown role" 2 'no state for role nosuch' node "$map" states "$base" --role nosuch
has "--area without value" 2 '--area needs a value' node "$map" states "$base" --area
out=$(node "$map" states "$(variant weird 'm.screens[0].params.id="a/b c"')" --area people 2>&1)
eq "url param is encoded" "$(printf '%s\n' "$out" | node -e '
const l=require("fs").readFileSync(0,"utf8").trim().split("\n").map(JSON.parse);
console.log(l.find(r=>r.state==="person-tab").url)')" '/people/a%2Fb%20c'

finish
