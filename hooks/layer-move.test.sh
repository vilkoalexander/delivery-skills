#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../scripts/test-lib.sh"
move="$here/layer-move.sh"
hook() { jq -cn --arg cwd "$PWD" '{cwd: $cwd, hook_event_name: "SessionStart"}' | bash "$move"; }

echo "# a project set up before the move"
new_repo old
mkdir -p docs/review/features docs/review/ui-audit/2031-01-05 src
echo '{"stack": []}' > docs/review/delivery.json
printf '# Verify\n\nFeatures: docs/review/features/\n' > docs/review/verify.md
echo '# Orders' > docs/review/features/orders.md
printf 'node_modules\ndocs/review/ui-audit/\n' > .gitignore
echo 'See docs/review/verify.md' > CLAUDE.md
commit_all
echo shot > docs/review/ui-audit/2031-01-05/a.png
out=$(hook 2>&1)
sees "it says what it moved"                   '^delivery-skills: moved 4 entries from docs/review to \.delivery-skills' "$out"
eq   "the config is in the new folder"         "$(cat .delivery-skills/delivery.json)" '{"stack": []}'
eq   "a nested file came along"                "$(cat .delivery-skills/features/orders.md)" '# Orders'
eq   "a file git ignores came along"           "$(cat .delivery-skills/ui-audit/2031-01-05/a.png)" shot
eq   "the old folder is gone"                  "$([ -e docs/review ] && echo there)" ""
sees "git sees a rename, not a delete"         '^R  docs/review/delivery.json -> \.delivery-skills/delivery.json' "$(git status --porcelain)"
eq   "a moved file names the new path"         "$(grep -c 'docs/review' .delivery-skills/verify.md)" 0
eq   "the ignore line follows"                 "$(cat .gitignore)" "node_modules
.delivery-skills/ui-audit/"
sees "a file outside is named, not edited"     'still name docs/review: CLAUDE.md' "$out"
eq   "that file is as it was"                  "$(cat CLAUDE.md)" 'See docs/review/verify.md'
has  "a second run is silent"                  0 "" hook

echo "# by hand"
new_repo hand
mkdir -p docs/review && echo '# React' > docs/review/react-review.md
has  "a root as the argument"                  0 'moved 1 entries' bash "$move" "$PWD"
eq   "an untracked rubric layer moved"         "$(cat .delivery-skills/react-review.md)" '# React'

echo "# what it leaves alone"
new_repo foreign
mkdir -p docs/review && echo notes > docs/review/meeting.md
has  "a docs/review that is not ours"          0 "" hook
eq   "it stays"                                "$(cat docs/review/meeting.md)" notes
new_repo none
has  "no docs/review"                          0 "" hook
cd "$tmp" && mkdir plain && cd plain
has  "not a git repository"                    0 "" hook

echo "# a docs/review of somebody else"
new_repo theirs
mkdir -p docs/review/features && echo d > docs/review/design-review.md && echo m > docs/review/meeting.md && echo l > docs/review/features/login.md
echo '# Verify' > docs/review/verify.md
commit_all
has  "review notes with look-alike names"      0 "" hook
eq   "nothing moved"                           "$(ls docs/review | tr '\n' ' ')" "design-review.md features meeting.md verify.md "
eq   "no new folder"                           "$([ -e .delivery-skills ] && echo there)" ""

echo "# our files next to theirs"
new_repo mixed
mkdir -p docs/review .delivery-skills
echo '{}' > docs/review/delivery.json && echo n > docs/review/notes.txt
echo 'keep docs/review/x text' > .delivery-skills/mine.md
printf 'docs/reviews/tmp\ndocs/review-cache/\ndocs/review/ui-audit/\n/docs/review\n' > .gitignore
printf 'docs/reviews/x docs/reviewers.md docs/review/verify.md docs/review.\n' > docs/review/drift.checks
out=$(hook 2>&1)
sees "only our names are counted"              'moved 2 entries' "$out"
eq   "their file stays"                        "$(cat docs/review/notes.txt)" n
sees "and is named"                            'left in docs/review, not files of this plugin: notes.txt' "$out"
eq   "ignore lines of other folders are whole" "$(cat .gitignore)" "docs/reviews/tmp
docs/review-cache/
.delivery-skills/ui-audit/
/.delivery-skills"
eq   "only the whole old path is rewritten"    "$(cat .delivery-skills/drift.checks)" "docs/reviews/x docs/reviewers.md .delivery-skills/verify.md .delivery-skills."
eq   "a file that was already there is as it was" "$(cat .delivery-skills/mine.md)" 'keep docs/review/x text'

echo "# a link"
new_repo linked
mkdir -p "$tmp/shared" docs && echo '{}' > "$tmp/shared/delivery.json" && ln -s "$tmp/shared" docs/review
has  "a docs/review that is a link"            0 "" hook
eq   "its target keeps its files"              "$(cat "$tmp/shared/delivery.json")" '{}'

echo "# a recipe alone"
new_repo recipe
mkdir -p docs/review/features && cp "$here/../templates/verify.md" docs/review/verify.md && echo '# A' > docs/review/features/a.md
has  "a recipe the skill wrote is ours"        0 'moved 2 entries' hook

echo "# both folders hold the same name"
new_repo both
mkdir -p docs/review .delivery-skills
echo old > docs/review/delivery.json && echo new > .delivery-skills/delivery.json && echo '# V' > docs/review/verify.md
out=$(hook 2>&1)
sees "the clash is named"                      'left in docs/review, \.delivery-skills has the same name: delivery.json' "$out"
eq   "the new one is not overwritten"          "$(cat .delivery-skills/delivery.json)" new
eq   "the old one stays for a merge"           "$(cat docs/review/delivery.json)" old
eq   "the rest moved"                          "$(cat .delivery-skills/verify.md)" '# V'
has  "the next run says nothing about the clash" 0 "" hook

echo "# the config moved before, and a gate step it names stayed behind"
new_repo steps
mkdir -p docs/review .delivery-skills
echo '{"gate": [{"run": "bash .delivery-skills/web-lint.sh"}, {"run": "bash docs/review/web-jest.sh"}]}' > .delivery-skills/delivery.json
echo lint > docs/review/web-lint.sh
echo jest > docs/review/web-jest.sh
echo mine > docs/review/notes.md
commit_all
out=$(hook 2>&1)
sees "it moved the two steps"                  '^delivery-skills: moved 2 entries' "$out"
eq   "a step named by the new path moved"      "$(cat .delivery-skills/web-lint.sh)" lint
eq   "a step named by the old path moved"      "$(cat .delivery-skills/web-jest.sh)" jest
eq   "a file that the config does not name stays" "$(cat docs/review/notes.md)" mine

finish
