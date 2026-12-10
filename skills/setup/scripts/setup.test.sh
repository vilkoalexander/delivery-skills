#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
setup="$here/setup.mjs"
first_run="$here/../../../hooks/first-run.sh"

export CLAUDE_CONFIG_DIR="$tmp/config" CLAUDE_PLUGIN_DATA="$tmp/delivery-skills-test"
settings="$CLAUDE_CONFIG_DIR/settings.json"
deny() { node -e 'const s=require(process.argv[1]);console.log((s.permissions.deny||[]).join("\n"))' "$settings"; }

echo "# first run"
has "hook offers setup before it ran"  0 'delivery-skills:setup' bash "$first_run"
has "status before setup"              0 '^setup not done$' node "$setup" status

echo "# nothing off leaves settings alone"
mkdir -p "$CLAUDE_CONFIG_DIR"
printf '{"permissions":{"allow":["Read"]}}' > "$settings"
has "all stacks on" 0 '^off: none$' node "$setup" apply frontend node java go infra
eq  "settings file not rewritten" "$(cat "$settings")" '{"permissions":{"allow":["Read"]}}'
rm -rf "$CLAUDE_CONFIG_DIR" "$CLAUDE_PLUGIN_DATA"

echo "# apply with no settings file"
has "keeps the picked stacks on" 0 '^off: frontend, java, infra$' node "$setup" apply node go
out=$(deny)
sees   "denies a frontend skill"  '^Skill\(delivery-skills:react-review\)$' "$out"
sees   "denies a java skill"      '^Skill\(delivery-skills:jpa-schema-review\)$' "$out"
misses "leaves node on"           'nestjs' "$out"
has    "hook is quiet after"      0 '' bash "$first_run"
has    "status shows off"         0 '^off java: ' node "$setup" status

echo "# re-run keeps foreign rules"
node -e '
const fs=require("fs"),p=process.argv[1],s=JSON.parse(fs.readFileSync(p));
s.permissions.deny.unshift("Bash(rm -rf:*)","Skill(delivery-skills:go-service-review)");
s.model="opus";fs.writeFileSync(p,JSON.stringify(s));' "$settings"
has "switches stacks" 0 '^off: node$' node "$setup" apply frontend java go infra
out=$(deny)
sees   "foreign Bash rule stays"           '^Bash\(rm -rf:\*\)$' "$out"
sees   "user's own deny of a skill stays"  '^Skill\(delivery-skills:go-service-review\)$' "$out"
misses "frontend rules are gone"           'react-review' "$out"
sees   "node rules are added"              '^Skill\(delivery-skills:prisma-schema-review\)$' "$out"
eq     "other settings stay" "$(node -e 'console.log(require(process.argv[1]).model)' "$settings")" opus
[ -f "$settings.delivery-skills.bak" ] && ok "backs up settings" || nok "backs up settings" "no backup"

echo "# everything on"
has "no stack off" 0 '^off: none$' node "$setup" apply frontend node java go infra
eq  "only foreign rules left" "$(deny | tr '\n' ' ')" 'Bash(rm -rf:*) Skill(delivery-skills:go-service-review) '

echo "# refusals"
has "unknown stack" 1 'unknown group ruby' node "$setup" apply ruby
printf '{ broken' > "$settings"
has "broken settings untouched" 1 'not valid JSON; nothing changed' node "$setup" apply go
eq  "file left as it was" "$(cat "$settings")" '{ broken'

echo "# skip"
rm -rf "$CLAUDE_PLUGIN_DATA"
has "hook offers again after uninstall" 0 'setup' bash "$first_run"
has "skip"                     0 '' node "$setup" skip
has "hook is quiet after skip" 0 '' bash "$first_run"
has "hook quiet outside a plugin" 0 '' env -u CLAUDE_PLUGIN_DATA bash "$first_run"

echo "# another plugin's data folder"
other="$tmp/codex-openai-codex"
mkdir -p "$other"
CLAUDE_PLUGIN_DATA=$other node "$setup" skip
eq "writes nothing there" "$(ls "$other")" ""
[ -f "$CLAUDE_CONFIG_DIR/plugins/data/delivery-skills-vilkoalexander/setup-done" ] && ok "uses its own folder" || nok "uses its own folder" "no marker"

finish
