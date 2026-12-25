#!/usr/bin/env bash
# Tests for skill-parts.mjs and the skills key of config.mjs.
#
#   bash skills/delivery-pipeline/scripts/skill-parts.test.sh
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
parts="$here/skill-parts.mjs"; cfg="$here/config.mjs"
export CLAUDE_CONFIG_DIR="$tmp/claude"
write() { mkdir -p .delivery-skills; cat > .delivery-skills/delivery.json; }
config() { cat .delivery-skills/delivery.json; }

new_repo repo
repo=$(pwd -P)
echo '{"workspaces":{".":{}}}' | write

mkdir -p .claude/skills/team-review "$CLAUDE_CONFIG_DIR/skills/qa-kit/references"
printf '# Team review\n' > .claude/skills/team-review/SKILL.md
printf 'one\ntwo\n' > .claude/skills/team-review/checklist.md
printf '# QA kit\n' > "$CLAUDE_CONFIG_DIR/skills/qa-kit/SKILL.md"
printf 'rule\n' > "$CLAUDE_CONFIG_DIR/skills/qa-kit/references/rules.md"

mkdir -p "$tmp/cache/a/skills/shared" "$tmp/cache/b/skills/shared" "$tmp/cache/other/skills/shared"
for d in a b other; do printf '# shared\n' > "$tmp/cache/$d/skills/shared/SKILL.md"; done
mkdir -p "$CLAUDE_CONFIG_DIR/plugins"
cat > "$CLAUDE_CONFIG_DIR/plugins/installed_plugins.json" <<JSON
{ "version": 2, "plugins": {
  "alpha@m": [{ "scope": "user", "installPath": "$tmp/cache/a" }],
  "beta@m":  [{ "scope": "user", "installPath": "$tmp/cache/b" }],
  "gamma@m": [{ "scope": "project", "projectPath": "/somewhere/else", "installPath": "$tmp/cache/other" }]
} }
JSON

echo "# config: the skills key"
echo '{"workspaces":{".":{}},"skills":{"deploy":{"skill":"x","use":["a"]}}}' | write
has "unknown step names the steps"        2 'skills.deploy is not a step \(known: plan, tests' node "$cfg" check
echo '{"workspaces":{".":{}},"skills":{"review":{"skill":"x y","use":["a"]}}}' | write
has "skill must be a name"                2 'skills.review.skill must be a skill name' node "$cfg" check
echo '{"workspaces":{".":{}},"skills":{"review":{"skill":"x","use":[]}}}' | write
has "use must list a file"                2 'use must list at least one file' node "$cfg" check
echo '{"workspaces":{".":{}},"skills":{"review":{"skill":"x","use":["../secret"]}}}' | write
has "use stays inside the skill"          2 'must be a path inside the skill directory' node "$cfg" check
echo '{"workspaces":{".":{}},"skills":{"review":{"skill":"x","use":["a"],"run":"report"}}}' | write
has "no other key in an entry"            2 'unknown key "run"' node "$cfg" check
echo '{"workspaces":{".":{}},"skills":{"review":{"skill":"x","hash":"nope","use":["a"]}}}' | write
has "hash is what set writes"             2 'hash must be the 12 hex digits' node "$cfg" check
echo '{"workspaces":{".":{}},"skills":{"review":[{"skill":"x","use":["a"]},{"skill":"p:y","use":["b/c.md"]}]}}' | write
has "a list of entries is valid"          0 "" node "$cfg" check
echo '{"workspaces":{".":{}}}' | write
has "no skills key: check says none"      0 '^SKILLS: none$' node "$parts" check
has "no skills key: paths is silent"      0 "" node "$parts" paths review

echo "# find"
has "project skill first"                 0 "^dir: $repo/.claude/skills/team-review$" node "$parts" find team-review
has "find lists files with line counts"   0 $'2\tchecklist.md' node "$parts" find team-review
has "user skill"                          0 "^dir: $CLAUDE_CONFIG_DIR/skills/qa-kit$" node "$parts" find qa-kit
has "two plugins: names both"             2 'more than one plugin; name one: alpha:shared, beta:shared' node "$parts" find shared
has "plugin:skill picks one"              0 "^dir: $tmp/cache/b/skills/shared$" node "$parts" find beta:shared
has "other project's install is unseen"   2 'no skill gamma:shared' node "$parts" find gamma:shared
has "unknown skill"                       2 'no skill nope in' node "$parts" find nope

echo "# set, paths, check"
has "set refuses a file the skill lacks"  2 'team-review has no file nope.md' node "$parts" set review team-review nope.md
has "set refuses an unknown step"         2 'deploy is not a step' node "$parts" set deploy team-review checklist.md
has "set pins the hash"                   0 '^review: team-review [0-9a-f]{12} — checklist.md$' node "$parts" set review team-review checklist.md
node "$parts" set verify qa-kit references/rules.md > /dev/null
node "$parts" set verify beta:shared SKILL.md > /dev/null
has "config stays valid"                  0 "" node "$cfg" check
sees "a second skill makes a list"        '"skill": "beta:shared"' "$(config)"
has "paths gives absolute files"          0 "^$repo/.claude/skills/team-review/checklist.md$" node "$parts" paths review
has "paths of a two-skill step"           0 "$tmp/cache/b/skills/shared/SKILL.md" node "$parts" paths verify
has "all pinned: ok"                      0 '^SKILLS: ok$' node "$parts" check

printf 'three\n' >> .claude/skills/team-review/checklist.md
has "a changed skill is DRIFT"            0 '^DRIFT +review team-review' node "$parts" check
has "drift counts in the last line"       0 '^SKILLS: 1 to review' node "$parts" check
rm "$CLAUDE_CONFIG_DIR/skills/qa-kit/references/rules.md"
has "a gone file is MISSING"              0 '^MISSING +verify qa-kit: references/rules.md' node "$parts" check
has "paths refuses a gone file"           2 'qa-kit has no file references/rules.md' node "$parts" paths verify

node "$parts" unset verify qa-kit
sees "unset one skill keeps the other"    '"skill": "beta:shared"' "$(config)"
misses "unset one skill drops it"         'qa-kit' "$(config)"
node "$parts" unset verify
misses "unset a step drops it"            '"verify"' "$(config)"

echo '{"workspaces":{".":{}},"skills":{"review":{"skill":"team-review","use":["checklist.md"]}}}' | write
has "no hash is UNPINNED"                 0 '^UNPINNED +review team-review' node "$parts" check

finish
