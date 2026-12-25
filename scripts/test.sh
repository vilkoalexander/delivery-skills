#!/usr/bin/env bash
# Runs every script test in the repository, or the ones named.
#
#   bash scripts/test.sh              all of them
#   bash scripts/test.sh risk mark    only tests whose path contains a word
set -uo pipefail
cd "$(dirname "$0")/.."

failed=()
ran=0

wanted() {
  [ $# -eq 1 ] && return 0
  local path=$1 word
  shift
  for word in "$@"; do
    [[ $path == *"$word"* ]] && return 0
  done
  return 1
}

run() {
  local label=$1
  shift
  ran=$((ran + 1))
  if output=$("$@" 2>&1 < /dev/null); then
    echo "ok    $label"
  else
    echo "FAIL  $label"
    printf '%s\n' "$output" | grep -E '^(FAIL|not ok|       )' | sed 's/^/      /'
    failed+=("$label")
  fi
}

while IFS= read -r test_file; do
  [ -f "$test_file" ] || continue
  wanted "$test_file" "$@" && run "$test_file" bash "$test_file"
done < <(git ls-files --cached --others --exclude-standard -- '*.test.sh' | sort)

node_tests=skills/factory-floor/tests/factory-floor.test.ts
wanted "$node_tests" "$@" && run "$node_tests" node --test "$node_tests"

for ui_audit_tests in skills/ui-audit/tests/checks.test.mjs skills/ui-audit/tests/capture.test.mjs skills/ui-audit/tests/crawl.test.mjs skills/ui-audit/tests/findings.test.mjs skills/ui-audit/tests/consistency.test.mjs skills/ui-audit/tests/components.test.mjs skills/ui-audit/tests/packet.test.mjs skills/ui-audit/tests/examples.test.mjs; do
  wanted "$ui_audit_tests" "$@" && run "$ui_audit_tests" node --test "$ui_audit_tests"
done

for shared_ui_tests in skills/delivery-pipeline/scripts/lib/ui/*.test.mjs skills/design-system/tests/*.test.mjs; do
  [ -f "$shared_ui_tests" ] || continue
  wanted "$shared_ui_tests" "$@" && run "$shared_ui_tests" node --test "$shared_ui_tests"
done

if [ "${UI_AUDIT_BROWSER:-}" = 1 ]; then
  for ui_audit_browser in skills/ui-audit/tests/capture.browser.test.mjs skills/ui-audit/tests/crawl.browser.test.mjs; do
    wanted "$ui_audit_browser" "$@" && run "$ui_audit_browser" node --test "$ui_audit_browser"
  done
fi

python_tests=skills/memory-dash/tests/test_memory_dash.py
wanted "$python_tests" "$@" && run "$python_tests" python3 "$python_tests"

echo
if [ ${#failed[@]} -eq 0 ]; then
  echo "$ran test files, all passed"
else
  echo "$ran test files, ${#failed[@]} failed: ${failed[*]}"
  exit 1
fi
