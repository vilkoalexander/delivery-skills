#!/usr/bin/env bash
# usage: browser.sh path | ensure
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
playwright=1.66.0
axe=4.14.1

config=${CLAUDE_CONFIG_DIR:-$HOME/.claude}
case "$(basename "${CLAUDE_PLUGIN_DATA:-}")" in
  delivery-skills*) data=$CLAUDE_PLUGIN_DATA ;;
  *) data=$config/plugins/data/delivery-skills-vilkoalexander ;;
esac
dir=$data/ui-audit

fail() { echo "BROWSER: $1"; exit 1; }
version() { sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$dir/node_modules/$1/package.json" 2>/dev/null | head -n 1; }
lastline() { printf '%s\n' "$1" | grep . | tail -n 1; }

case "${1:-}" in
  path) echo "$dir" ;;
  ensure)
    vet=${DEP_VET_BIN:-$here/../../delivery-pipeline/scripts/dep-vet.sh}
    vetted=$(bash "$vet" "playwright@$playwright" "@axe-core/playwright@$axe" 2>&1); code=$?
    [ -n "$vetted" ] && printf '%s\n' "$vetted"
    [ "$code" -eq 0 ] || fail "dep-vet refused the install"
    if [ "$(version playwright)" != "$playwright" ] || [ "$(version @axe-core/playwright)" != "$axe" ]; then
      mkdir -p "$dir" || fail "cannot create $dir"
      [ -f "$dir/package.json" ] || echo '{"name":"ui-audit-browser","private":true}' > "$dir/package.json" \
        || fail "cannot write $dir/package.json"
      err=$(npm install --prefix "$dir" "playwright@$playwright" "@axe-core/playwright@$axe" 2>&1 >/dev/null) \
        || fail "npm install failed: $(lastline "$err")"
    fi
    err=$(npx --prefix "$dir" playwright install chromium 2>&1 >/dev/null) \
      || fail "chromium install failed: $(lastline "$err")"
    echo "BROWSER: ready playwright@$playwright @axe-core/playwright@$axe"
    ;;
  *) echo "usage: browser.sh path | ensure" >&2; exit 2 ;;
esac
