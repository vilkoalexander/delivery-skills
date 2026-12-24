#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
out="$here/out.sh"

new_repo app
root=$(pwd -P)
today=$(date +%Y-%m-%d)

eq "no audit yet: a directory named by today's date" "$(bash "$out" 2>/dev/null)" "$root/docs/review/ui-audit/$today"
eq "the directory is made" "$([ -d "docs/review/ui-audit/$today" ] && echo yes)" "yes"
eq "the folder is in .gitignore" "$(cat .gitignore)" "docs/review/ui-audit/"
eq "the first run says what it added" "$(rm .gitignore; bash "$out" 2>&1 >/dev/null)" "OUT: added docs/review/ui-audit/ to .gitignore"
echo png > "docs/review/ui-audit/$today/a.png"
eq "git does not see the evidence" "$(git status --porcelain -- docs)" ""

eq "a second run says nothing about .gitignore" "$(bash "$out" 2>&1 >/dev/null)" ""
eq "a second run adds no second line" "$(grep -c 'ui-audit' .gitignore)" "1"

eq "a named audit" "$(bash "$out" 2031-01-05 2>/dev/null)" "$root/docs/review/ui-audit/2031-01-05"
eq "with no name: the newest audit" "$(bash "$out" 2>/dev/null)" "$root/docs/review/ui-audit/2031-01-05"

has "a name with a slash is refused" 2 'one directory name' bash "$out" a/b
has "a name that starts with a dot is refused" 2 'one directory name' bash "$out" ..

new_repo kept
printf 'node_modules' > .gitignore
bash "$out" first >/dev/null 2>&1
eq "a .gitignore with no last newline keeps its line" "$(cat .gitignore)" "node_modules
docs/review/ui-audit/"

new_repo ignored
echo 'docs/' > .gitignore
eq "an ignored parent needs no new line" "$(bash "$out" first 2>&1 >/dev/null)" ""
eq "nothing is added" "$(cat .gitignore)" "docs/"

finish
