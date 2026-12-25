#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
check="$here/check.sh"

new_repo none
has "no file" 1 '^MEASUREMENT MAP: none' bash "$check"
has "a root that is not there" 2 'check: no directory' bash "$check" "$tmp/nowhere"

echo "# the example"
new_repo good
mkdir -p .delivery-skills
cp "$here/../examples/measurement.json" .delivery-skills/measurement.json
while IFS= read -r path; do
  mkdir -p "$(dirname "$path")" && : > "$path"
done < <(jq -r '.sources[] | select(. != null) | .[] | (.wrapper, .events, .schema) // empty' .delivery-skills/measurement.json)
has "the example passes" 0 '^MEASUREMENT MAP: ok — 4 sources$' bash "$check"
has "a root as the argument" 0 'ok — 4 sources' bash -c "cd / && bash '$check' '$tmp/good'"

set_json() { jq "$1" .delivery-skills/measurement.json > m.tmp && mv m.tmp .delivery-skills/measurement.json; }

echo "# paths"
set_json '.sources.behaviour[0].wrapper = "src/my app/gone.ts"'
has "a path that is gone, with a space" 1 '^STALE +sources.behaviour\[0\].wrapper — src/my app/gone.ts$' bash "$check"
has "the count of problems" 1 '^MEASUREMENT MAP: 1 problems$' bash "$check"
mkdir -p "src/my app" && : > "src/my app/gone.ts"
has "the same path once it exists" 0 'ok' bash "$check"
set_json '.sources.facts[0].schema = "api/prisma"'
has "a directory is a path too" 0 'ok' bash "$check"

echo "# closed values"
set_json '.sources.behaviour[0].convention = "camel"'
has "a convention outside the set" 1 '^VALUE +sources.behaviour\[0\].convention — "camel"' bash "$check"
set_json '.sources.behaviour[0].convention = "object_action" | .sources.facts[0].query = "psql"'
has "a query outside the set" 1 '^VALUE +sources.facts\[0\].query' bash "$check"
set_json '.sources.facts[0].query = "sql" | .release = "friday"'
has "a release marker outside the set" 1 '^VALUE +release — "friday"' bash "$check"
set_json '.release = "none" | .sources.errors[0].release = "yes"'
has "release on a source must be a boolean" 1 '^VALUE +sources.errors\[0\].release' bash "$check"
set_json '.sources.errors[0].release = true | .flags = "yes"'
has "flags is an object or null" 1 '^SHAPE +flags' bash "$check"
set_json '.flags = {"tool": "openfeature"} | .identity = "userId"'
has "identity is an object" 1 '^SHAPE +identity ' bash "$check"
set_json '.identity = {"user": "userId", "group": null}'
has "all of it valid again" 0 'ok — 4 sources' bash "$check"

set_json '.sources.behaviour[0].convention = ["object_action"]'
has "a closed value inside a list" 1 '^VALUE +sources.behaviour\[0\].convention' bash "$check"
set_json '.sources.behaviour[0].convention = "other" | .release = ["none"]'
has "a release marker inside a list" 1 '^VALUE +release' bash "$check"
set_json '.release = "none" | .sources.behaviour[0].wrapper = 5'
has "a path that is not text" 1 '^VALUE +sources.behaviour\[0\].wrapper — 5, not a path or null' bash "$check"
set_json '.sources.behaviour[0].wrapper = null | .identity = {"user": null, "group": null}'
has "no user id and no wrapper yet is a valid map" 0 'ok — 4 sources' bash "$check"
set_json '.identity.group = 5'
has "a group that is not text" 1 '^SHAPE +identity.group' bash "$check"
set_json '.identity = {"user": "userId", "group": null}'

echo "# shape"
set_json '.sources.facts = {"store": "x"}'
has "a source that is an object" 1 '^SHAPE +sources.facts — a list or null$' bash "$check"
set_json '.sources.facts = [{"store": "x", "query": "sql"}]'
has "an entry with no app" 1 '^SHAPE +sources.facts\[0\] — no "app"$' bash "$check"
set_json '.sources.facts = [3] | .sources.errors = ["x"]'
has "an entry that is not an object" 1 '^SHAPE +sources.facts\[0\] — no "app"$' bash "$check"
set_json '.sources.errors = [{"app": "web", "tool": "sentry", "release": true}] | .sources.facts = null | .sources.extra = []'
has "an unknown source" 1 '^SHAPE +sources.extra' bash "$check"
set_json 'del(.sources.extra) | .sources.performance = []'
has "an empty list counts as none" 0 'ok — 2 sources' bash "$check"
set_json 'del(.sources)'
has "no sources at all" 1 '^SHAPE +sources' bash "$check"
cp "$here/../../../templates/measurement.json" .delivery-skills/measurement.json
has "the template is not a finished file" 1 '^PLACEHOLDER +sources.behaviour\[0\].tool' bash "$check"
lacks "a placeholder is not also a missing path" '^STALE' bash "$check"
echo '{' > .delivery-skills/measurement.json
has "a file that does not parse" 1 '^SHAPE +measurement.json — does not parse$' bash "$check"
echo '[]' > .delivery-skills/measurement.json
has "a file that is not an object" 1 '^SHAPE' bash "$check"

finish
