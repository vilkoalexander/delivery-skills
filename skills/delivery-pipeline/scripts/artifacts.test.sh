#!/usr/bin/env bash
# Tests for artifacts.mjs.
#
#   bash skills/delivery-pipeline/scripts/artifacts.test.sh
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
art="$here/artifacts.mjs"

mkdir -p "$tmp/plain"
cd "$tmp/plain" || exit 1
has "outside a git repo"               1 "^COULD NOT RUN: not a git repository$" node "$art" get ui-map

new_repo repo
mkdir -p .delivery-skills src docs
echo '{}' > .delivery-skills/ui-map.json
echo a > src/a.ts
commit_all

echo "# put and get"
has "usage"                            2 "^usage: artifacts.mjs put" node "$art" list
has "a bad kind"                       2 "kind must match" node "$art" put UI_Map x
has "get with no record"               1 "no record of ui-map" node "$art" get ui-map
has "put of a path that is not there"  1 "gone: nope.json" node "$art" put ui-map nope.json
has "put records"                      0 "" node "$art" put ui-map .delivery-skills/ui-map.json
has "put adds its own ignore file"     0 "^\.artifacts\.json$" cat .delivery-skills/.gitignore
has "the root .gitignore is not made"   1 "" test -e .gitignore
lacks "the index is ignored"           "artifacts\.json" git status --porcelain --untracked-files=all -- .delivery-skills
commit_all ignore
has "put again"                        0 "" node "$art" put ui-map .delivery-skills/ui-map.json
eq  "the ignore line is added one time" "$(grep -c artifacts .delivery-skills/.gitignore)" 1
git add -f .delivery-skills/.artifacts.json; commit_all tracked
node "$art" put ui-map .delivery-skills/ui-map.json; node "$art" put ui-map .delivery-skills/ui-map.json
eq  "a tracked index adds no line"      "$(grep -c artifacts .delivery-skills/.gitignore)" 1
git rm -q --cached .delivery-skills/.artifacts.json; commit_all untracked
node "$art" put ui-map .delivery-skills/ui-map.json
has "get prints path and behind 0"     0 "^ARTIFACT: ui-map \.delivery-skills/ui-map\.json at .* behind 0$" node "$art" get ui-map

echo "# how old"
echo b > docs/b.md; commit_all docs
echo c > src/c.ts; commit_all src
has "behind counts each commit"        0 "behind 2$" node "$art" get ui-map
has "behind counts only the pathspec"  0 "behind 1$" node "$art" get ui-map -- src
echo d > src/d.ts
has "uncommitted change is dirty"      0 "behind 1 dirty$" node "$art" get ui-map -- src
has "another pathspec is not dirty"    0 "behind 1$" node "$art" get ui-map -- docs
eq  "a pathspec is read from the current directory" "$(cd src && node "$art" get ui-map -- . | grep -c "behind 1 dirty$")" 1

echo "# from a directory below the root, and a directory as the artifact"
mkdir -p .delivery-skills/ui-audit/one
( cd src && node "$art" put ui-capture ../.delivery-skills/ui-audit/one )
has "a directory, relative to the root" 0 "^ARTIFACT: ui-capture \.delivery-skills/ui-audit/one at " node "$art" get ui-capture
has "the other kind is kept"            0 "^ARTIFACT: ui-map " node "$art" get ui-map

echo "# find, for a Node script"
eq  "find gives the path, the file, the count and dirty" "$(cd src && node --input-type=module -e "import { find } from '$art'; const f = find('ui-map', { pathspec: ['.'] }); console.log(f.path, f.behind, f.dirty, f.file === process.cwd().replace(/src\$/, '') + f.path)")" ".delivery-skills/ui-map.json 1 true true"
eq  "find gives null with no record" "$(node --input-type=module -e "import { find } from '$art'; console.log(find('ds-scorecard'))")" "null"

rm .delivery-skills/ui-map.json
has "a path that is gone"              1 "gone: \.delivery-skills/ui-map\.json" node "$art" get ui-map

finish
