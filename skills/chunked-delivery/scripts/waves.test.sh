#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
script="$here/waves.mjs"

plan() { printf '%s\n' "$1" > "$tmp/plan.json"; }
w() { node "$script" "$tmp/plan.json" "$@"; }
line() { w "$@" | sed 's/   (ended.*//' | tr '\n' ';'; }

echo "# bad input"
has "no plan prints usage"            2 "usage: waves.mjs <plan.json>"       node "$script"
has "a plan that is not there"        2 "cannot read the plan"               node "$script" "$tmp/none.json"
plan '{"chunks": [{"files": ["a.ts"]'
has "a plan that is not JSON"         2 "cannot read the plan"               w
plan '{"tasks": []}'
has "a plan with no chunks"           2 "has no chunks"                      w
plan '[{"files": "a.ts"}]'
has "files that are not a list"       2 "chunk 1: files must be a list of strings" w
plan '[{"id": "a", "files": ["a.ts"]}, {"id": "a", "files": ["b.ts"]}]'
has "one id two times"                2 "chunks 1 and 2 have the same id: a" w
plan '[{"files": ["a.ts"], "after": ["tokens"]}]'
has "after names no chunk"            2 "after names tokens, and no chunk has that id" w
plan '[{"id": "a", "files": ["a.ts"], "after": ["b"]}, {"id": "b", "files": ["b.ts"]}]'
has "after names a later chunk"       2 "chunk 1 must come after chunk 2"    w
plan '[{"files": ["a.ts"]}, {"files": ["b.ts"]}]'
has "a bad maximum"                   2 "must be a whole number above 0"     w --max 0
has "a bad maximum from the environment" 2 "must be a whole number above 0"  env WAVE_MAX=many node "$script" "$tmp/plan.json"
has "an unknown command"              2 "unknown command 'list'"             w list
has "a chunk the plan does not have"  2 "the plan has chunks 1 to 2 \(got '3'\)" w files 3

echo "# no file lists"
plan '{"chunks": [{"name": "one"}, {"name": "two", "files": []}, {"name": "three"}]}'
eq  "one chunk in each wave"          "$(line)" "wave 1: 1;wave 2: 2;wave 3: 3;"
has "and the reason"                  0 "^wave 1: 1   \(ended: chunk 2 names no files\)$" w

echo "# chunks that share nothing"
plan '{"chunks": [
  {"id": "button", "files": ["./src/button/button.ts", "src/button/button.stories.ts"]},
  {"id": "card", "files": ["src/card/card.ts"]},
  {"id": "badge", "files": ["src/badge/badge.ts"]},
  {"id": "chip", "files": ["src/chip/chip.ts"]},
  {"id": "tag", "files": ["src/tag/tag.ts"]}]}'
eq  "are one wave, to the maximum"    "$(line)" "wave 1: 1 2 3 4;wave 2: 5;"
has "the reason is the maximum"       0 "^wave 1: 1 2 3 4   \(ended: 4 chunks at most\)$" w
eq  "--max sets the maximum"          "$(line --max 2)" "wave 1: 1 2;wave 2: 3 4;wave 3: 5;"
eq  "and so does WAVE_MAX"            "$(WAVE_MAX=8 line)" "wave 1: 1 2 3 4 5;"
eq  "--max wins"                      "$(WAVE_MAX=8 line --max 1)" "wave 1: 1;wave 2: 2;wave 3: 3;wave 4: 4;wave 5: 5;"
eq  "the last wave has no reason"     "$(w | tail -1)" "wave 2: 5"
eq  "files prints the files of a chunk" "$(w files 1 | tr '\n' ' ')" "src/button/button.ts src/button/button.stories.ts "

echo "# chunks that depend on each other"
plan '[{"files": ["src/a.ts", "src/index.ts"]}, {"files": ["src/b.ts", "src/index.ts"]}, {"files": ["src/c.ts"]}]'
eq  "a shared file ends the wave"     "$(line)" "wave 1: 1;wave 2: 2 3;"
has "and is named"                    0 "chunk 2 waits for chunk 1: both name src/index.ts" w
plan '[{"files": ["src/ui/"]}, {"files": ["src/ui/button.ts"]}, {"files": ["src/ui"]}, {"files": ["src/ui-kit/a.ts"]}]'
eq  "a directory holds its files"     "$(line)" "wave 1: 1;wave 2: 2;wave 3: 3 4;"
plan '[{"id": "tokens:color", "files": ["src/tokens.css"]}, {"id": "button", "files": ["src/button.ts"], "after": ["tokens:color"]}, {"files": ["src/card.ts"]}]'
eq  "after ends the wave"             "$(line)" "wave 1: 1;wave 2: 2 3;"
has "and is the reason"               0 "chunk 2 waits for chunk 1: after" w
plan '[{"files": ["src/a.ts"]}, {"files": ["src/b.ts"]}, {"files": ["src/c.ts"], "after": ["1"]}]'
eq  "a chunk with no id has its number" "$(line)" "wave 1: 1 2;wave 2: 3;"
plan '[{"files": ["src/field.ts"]}, {"files": ["src/form.ts"], "does": ["Use the component of src/field.ts in the form."]}, {"files": ["src/x.ts"], "does": ["Not lib/src/field.ts here."]}]'
eq  "a task line that names a file of the other" "$(line)" "wave 1: 1;wave 2: 2 3;"
has "is the reason"                   0 "a task line names src/field.ts" w
plan '[{"files": ["src/a.ts"], "does": ["Then delete src/b.ts."]}, {"files": ["src/b.ts"]}]'
eq  "in the earlier chunk also"       "$(line)" "wave 1: 1;wave 2: 2;"

echo "# chunks that are a wave alone"
plan '[{"files": ["src/a.ts"]}, {"files": ["web/package.json", "src/b.ts"]}, {"files": ["src/c.ts"]}, {"files": ["src/d.ts"]}]'
eq  "a dependency file"               "$(line)" "wave 1: 1;wave 2: 2;wave 3: 3 4;"
has "is named"                        0 "^wave 1: 1   \(ended: chunk 2 changes web/package.json\)$" w
has "and ends its own wave"           0 "^wave 2: 2   \(ended: chunk 2 changes web/package.json\)$" w
plan '[{"files": ["src/a.ts"], "stop": true}, {"files": ["src/b.ts"]}, {"files": ["src/c.ts"], "alone": true}, {"files": ["src/d.ts"]}]'
eq  "alone or stop"                   "$(line)" "wave 1: 1;wave 2: 2;wave 3: 3;wave 4: 4;"

finish
