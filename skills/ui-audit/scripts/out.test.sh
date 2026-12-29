#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
out="$here/out.sh"

new_repo app
root=$(pwd -P)
today=$(date +%Y-%m-%d)

eq "no audit yet: a directory named by today's date" "$(bash "$out" 2>/dev/null)" "$root/.delivery-skills/ui-audit/$today"
eq "the directory is made" "$([ -d ".delivery-skills/ui-audit/$today" ] && echo yes)" "yes"
eq "the folder is in .gitignore" "$(cat .gitignore)" ".delivery-skills/ui-audit/"
eq "the first run says what it added" "$(rm .gitignore; bash "$out" 2>&1 >/dev/null)" "OUT: added .delivery-skills/ui-audit/ to .gitignore"
echo png > ".delivery-skills/ui-audit/$today/a.png"
eq "git does not see the evidence" "$(git status --porcelain -- docs)" ""

eq "a second run says nothing about .gitignore" "$(bash "$out" 2>&1 >/dev/null)" ""
eq "a second run adds no second line" "$(grep -c 'ui-audit' .gitignore)" "1"

eq "a named audit" "$(bash "$out" 2031-01-05 2>/dev/null)" "$root/.delivery-skills/ui-audit/2031-01-05"
eq "with no name: the newest audit" "$(bash "$out" 2>/dev/null)" "$root/.delivery-skills/ui-audit/2031-01-05"

eq "another app: its own directory" "$(bash "$out" --app site 2>/dev/null)" "$root/.delivery-skills/ui-audit.site/$today"
eq "its folder is in .gitignore" "$(tail -1 .gitignore)" ".delivery-skills/ui-audit.site/"
eq "a named audit of another app" "$(bash "$out" --app site first 2>/dev/null)" "$root/.delivery-skills/ui-audit.site/first"
eq "the newest audit of the default app is the same" "$(bash "$out" 2>/dev/null)" "$root/.delivery-skills/ui-audit/2031-01-05"
has "an app name with a slash is refused" 2 '--app needs a name' bash "$out" --app a/b
has "--app with no name is refused" 2 '--app needs a name' bash "$out" --app

has "a name with a slash is refused" 2 'one directory name' bash "$out" a/b
has "a name that starts with a dot is refused" 2 'one directory name' bash "$out" ..

new_repo kept
printf 'node_modules' > .gitignore
bash "$out" first >/dev/null 2>&1
eq "a .gitignore with no last newline keeps its line" "$(cat .gitignore)" "node_modules
.delivery-skills/ui-audit/"

new_repo ignored
echo '.delivery-skills/' > .gitignore
eq "an ignored parent needs no new line" "$(bash "$out" first 2>&1 >/dev/null)" ""
eq "nothing is added" "$(cat .gitignore)" ".delivery-skills/"

finish
