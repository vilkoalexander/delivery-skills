#!/usr/bin/env bash
# The script under test must honour DEP_VET_BIN (default <plugin>/skills/delivery-pipeline/scripts/dep-vet.sh).
# Not DEP_VET: test-lib.sh and dep-vet.sh already use that name for on/off.
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
browser="$here/browser.sh"

bin="$tmp/bin"
log="$tmp/calls.log"
mkdir -p "$bin" "$tmp/home"
for tool in npm npx; do
  cat > "$bin/$tool" <<STUB
#!/usr/bin/env bash
echo "$tool \$*" >> "$log"
if [ "$tool" = npm ] && [ "\${STUB_NPM_EXIT:-0}" != 0 ]; then echo "npm ERR! boom" >&2; exit "\${STUB_NPM_EXIT}"; fi
exit "\${STUB_NPX_EXIT:-0}"
STUB
done
cat > "$bin/dep-vet" <<STUB
#!/usr/bin/env bash
echo "dep-vet \$*" >> "$log"
[ -n "\${STUB_VET_OUT:-}" ] && echo "\$STUB_VET_OUT"
exit "\${STUB_VET_EXIT:-0}"
STUB
chmod +x "$bin"/*
export PATH="$bin:$PATH" DEP_VET_BIN="$bin/dep-vet" HOME="$tmp/home"
unset CLAUDE_PLUGIN_DATA CLAUDE_CONFIG_DIR STUB_VET_EXIT STUB_VET_OUT STUB_NPM_EXIT STUB_NPX_EXIT

has "path: data dir of this plugin" 0 '^/x/delivery-skills-foo/ui-audit$' \
  env CLAUDE_PLUGIN_DATA=/x/delivery-skills-foo bash "$browser" path
has "path: another plugin's data dir is ignored" 0 "^$tmp/cfg/plugins/data/delivery-skills-vilkoalexander/ui-audit\$" \
  env CLAUDE_PLUGIN_DATA=/x/other-plugin CLAUDE_CONFIG_DIR="$tmp/cfg" bash "$browser" path
has "unknown command" 2 'usage' bash "$browser" nope

data="$tmp/data/delivery-skills-t"
dir="$data/ui-audit"
export CLAUDE_PLUGIN_DATA="$data"

: > "$log"
out=$(bash "$browser" ensure 2>&1); code=$?
eq "ensure exits 0" "$code" 0
eq "last line is ready" "$(printf '%s\n' "$out" | tail -n 1 | cut -c1-14)" "BROWSER: ready"
calls=$(cat "$log")
sees "dep-vet gets both pins" '^dep-vet playwright@1\.66\.0 @axe-core/playwright@4\.14\.1$' "$calls"
sees "npm installs under the dir" "^npm .*--prefix $dir" "$calls"
sees "npx installs chromium" '^npx .*playwright install chromium' "$calls"
eq "dep-vet runs before npm" "$(grep -n '^dep-vet' "$log" | head -n 1 | cut -d: -f1)" 1
eq "npm runs after dep-vet" "$(grep -n '^npm' "$log" | head -n 1 | cut -d: -f1)" 2

: > "$log"
out=$(STUB_VET_EXIT=1 STUB_VET_OUT='BLOCK playwright@1.66.0 published 2 days ago' bash "$browser" ensure 2>&1); code=$?
eq "blocked: exit 1" "$code" 1
sees "blocked: BLOCK line shown" '^BLOCK playwright' "$out"
misses "blocked: npm never called" '^npm' "$(cat "$log")"
misses "blocked: npx never called" '^npx' "$(cat "$log")"

rm -rf "$data"
mkdir -p "$dir/node_modules/playwright" "$dir/node_modules/@axe-core/playwright"
echo '{"version":"1.66.0"}' > "$dir/node_modules/playwright/package.json"
echo '{"version":"4.14.1"}' > "$dir/node_modules/@axe-core/playwright/package.json"
: > "$log"
out=$(bash "$browser" ensure 2>&1); code=$?
eq "installed: exit 0" "$code" 0
sees "installed: ready" '^BROWSER: ready' "$(printf '%s\n' "$out" | tail -n 1)"
misses "installed: npm not called" '^npm' "$(cat "$log")"
sees "installed: npx still installs chromium" '^npx .*playwright install chromium' "$(cat "$log")"

: > "$log"
out=$(STUB_NPX_EXIT=1 bash "$browser" ensure 2>&1); code=$?
eq "installed, npx fails: exit 1" "$code" 1
sees "installed, npx fails: BROWSER reason line" '^BROWSER: [^r]' "$out"
misses "installed, npx fails: not ready" 'BROWSER: ready' "$out"

for line in 'SKIP registry did not answer' 'FLAG playwright runs an install script'; do
  out=$(STUB_VET_OUT="$line" bash "$browser" ensure 2>&1); code=$?
  eq "vet warning exit 0: $line" "$code" 0
  sees "vet warning shown: $line" "^$line" "$out"
done

rm -rf "$data"
: > "$log"
out=$(STUB_NPM_EXIT=1 bash "$browser" ensure 2>&1); code=$?
eq "npm fails: exit 1" "$code" 1
sees "npm fails: BROWSER reason line" '^BROWSER: [^r]' "$out"
sees "npm fails: reason has npm stderr" 'npm ERR! boom' "$out"
misses "npm fails: not ready" 'BROWSER: ready' "$out"

finish
