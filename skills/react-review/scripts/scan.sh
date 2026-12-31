#!/usr/bin/env bash
# Mechanical pre-scan for react-review. Catches the deterministic smells so the
# review spends judgement on the rest. Heuristic — flags, not a verdict.
#
# Every pattern here targets what a default ESLint setup often lacks: no
# react-hooks plugin, no jsx-key, no no-console, no a11y plugin. Check the
# project's real lint config (SKILL.md, "Tooling coverage") before reporting.
#
# The file is parsed with ast-grep and the rules in rules/ when ast-grep is on
# PATH; otherwise line patterns are used and the second line says so.
#
# Usage: scan.sh <path/to/Component.tsx>
#   AST_GREP=<path>   ast-grep binary to use
#   SCAN_TEXT_ONLY=1  use the line patterns even with ast-grep
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
. "$here/../../delivery-pipeline/scripts/ast-scan.sh"
scan_one_file '<component.tsx>' "${1:-}"

ast_scan "$file" "$here/sgconfig.yml" "$work"

echo "scanning: $(basename "$file")"
echo "$mode_line"
echo

# in_file RULE REGEX — true when the file has a hit
in_file() {
  if [ "$mode" = ast ]; then
    [ -n "$(rule_lines "$1")" ]
  else
    has "$2"
  fi
}

# --- styling -----------------------------------------------------------------
check "Raw hex colors — use a token / theme value" hex-color \
  '#[0-9a-fA-F]{3,8}\b'
check "Arbitrary utility values — use the project's scale" arbitrary-value \
  'className=.*-\['
if in_file class-name 'className=' && { in_file style-object 'style=\{\{' || in_file stylesheet 'StyleSheet\.create'; }; then
  flag "Mixed styling systems — className and style objects in one file"
fi

if grep -qs '"nativewind"' package.json "$(dirname "$file")/../package.json" "$(git rev-parse --show-toplevel 2>/dev/null)/package.json"; then
  report "space-x / space-y / divide on NativeWind — use gap-*; child selectors are only partly supported on native" \
    'className=.*[^a-z-](space-[xy]-|divide-[xy]?)'
fi

# --- forms and text size -----------------------------------------------------
check "Paste refused — a password manager and a code from a message cannot fill the field" paste-block \
  'onPaste=.*preventDefault|contextMenuHidden([^=]|=\{ *true)'
check "allowFontScaling={false} — the text ignores the system text size" font-scaling-off \
  'allowFontScaling=\{ *false'
check "Font size under 11 — too small to read" small-font \
  'fontSize:[[:space:]]*([0-9]|10)(\.[0-9]+)?[[:space:]]*[,}]|text-\[([0-9]|10)(\.[0-9]+)?px\]'
small_sizes=$(node "$here/theme-sizes.mjs" "$file" 2>/dev/null)
if [ -n "$small_sizes" ]; then
  report "Font size of the theme under 11 px ($(printf '%s' "$small_sizes" | awk -F'\t' '{ printf "%stext-%s is %spx", (NR > 1 ? ", " : ""), $1, $2 }')) — too small to read" \
    "(^|[^A-Za-z0-9-])text-($(printf '%s' "$small_sizes" | cut -f1 | paste -sd'|' -))([^A-Za-z0-9-]|\$)"
fi
if in_file enter-key "\.key *===? *['\"]Enter['\"]" && ! has 'isComposing'; then
  flag "Enter key handled with no isComposing check — it fires while an IME composes a word" \
    "$(grep -nE "\.key *===? *['\"]Enter['\"]" "$file")"
fi

# --- React 19 / hooks ---------------------------------------------------------
check "forwardRef — obsolete on React 19, take ref as a normal prop (skip on React 18)" forward-ref \
  'forwardRef'
check "Array index as key — breaks on reorder/insert" index-key \
  'key=\{(i|idx|index)\}'
check "useEffect — check it against the anti-pattern table in CHECKLIST §2" use-effect \
  'useEffect\('
check "Hook on the line of an if, for or while — verify rules-of-hooks by hand; a hook after an early return is not detected" \
  conditional-hook '^[[:space:]]*(if|for|while)[[:space:]]*\(.*\buse[A-Z]'

# --- typescript --------------------------------------------------------------
check "any / as any — type it or use unknown + guard" any-type \
  ':[[:space:]]*any\b|as any\b'
check "Non-null assertion — handle the null instead" non-null \
  '[]A-Za-z0-9_)]!(\.|\[)'

# --- data access -------------------------------------------------------------
if has 'getToken\(' && has '\bfetch\('; then
  flag "getToken() and fetch() in a component — go through the project's API client or query hook" "$(grep -nE 'getToken\(|\bfetch\(' "$file")"
fi

# --- hygiene -----------------------------------------------------------------
check "console.* left in" console \
  'console\.(log|warn|debug|info)'
check "Deep relative import — use the project's path alias" deep-import \
  "from ['\"]\.\./\.\./"
check "TODO/FIXME — confirm intentional (a project may mandate some TODO shapes)" todo \
  '(TODO|FIXME|XXX)'

# --- cross-cutting heuristics ------------------------------------------------
if in_file scroll-view 'ScrollView' && in_file map-call '\.map\('; then
  flag ".map() inside a ScrollView — virtualize if the list is unbounded"
fi
if in_file pressable '<(Pressable|TouchableOpacity|TouchableHighlight)' && ! in_file a11y-role 'accessibilityRole'; then
  flag "Interactive element with no accessibilityRole anywhere in the file"
fi
if in_file platform-branch "Platform\.OS *===? *['\"](ios|android)['\"]"; then
  flag "Platform.OS branch — confirm the other platform has a path too"
fi

[ "$found_any" -eq 0 ] && echo "clean — no mechanical smells"
exit 0
