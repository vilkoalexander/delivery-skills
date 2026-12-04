#!/usr/bin/env bash
# Mechanical pre-scan for comment-cleanup. Counts comment lines per file and
# flags the comments RULES.md deletes on sight. Heuristic — flags, not a
# verdict: a line can be flagged and stay, and most "what" comments are not
# flagged at all.
#
# Comments are found with ast-grep and the rules in rules/ when ast-grep is on
# PATH; otherwise, and for extensions it has no rule for, a line pattern is
# used, and the second line says which.
#
# Usage: scan.sh [path…]        default: every tracked file
#   COMMENT_EXT   extensions to scan, as a regex alternation
#                 (default ts|tsx|js|jsx|mjs|cjs|java)
#   COMMENT_TOP   rows in the per-file table (default 30)
#   AST_GREP      ast-grep binary to use
#   SCAN_TEXT_ONLY=1  use the line pattern even with ast-grep
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
extensions="${COMMENT_EXT:-ts|tsx|js|jsx|mjs|cjs|java}"
ast_extensions='ts|tsx|js|jsx|mjs|cjs|mts|cts|java'
table_rows="${COMMENT_TOP:-30}"
not_source='(^|/)(node_modules|dist|build|coverage|vendor|generated|__generated__|__snapshots__)/|\.(min|gen|generated)\.|\.d\.ts$'

if git rev-parse --is-inside-work-tree > /dev/null 2>&1; then
  candidates=$(git -c core.quotePath=false ls-files -- "$@")
else
  candidates=$(find "${@:-.}" -type f)
fi
files=$(printf '%s\n' "$candidates" | grep -E "\.($extensions)$" | grep -vE "$not_source")
if [ -z "$files" ]; then
  echo "no source files in scope"
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
all_comments=$work/all
for_tools=$work/tools
for_humans=$work/humans

# A full-line comment, a block-comment body line, a JSX comment, or a trailing
# `//` that is not the tail of a URL scheme.
comment_line='^[[:space:]]*(//|/\*|\*)|\{/\*|[^:"'"'"'`/]//[[:space:]]'

grep_comments() {
  [ -n "$1" ] && printf '%s\n' "$1" | tr '\n' '\0' | xargs -0 grep -HnE "$comment_line" 2> /dev/null
}

# A key like "file":" cannot occur inside a JSON string value: its quotes would be escaped.
comment_spans() {
  awk '
    function after(text, key,   at) { at = index(text, key); return at ? substr(text, at + length(key)) : "" }
    {
      range = after($0, "\"range\":{")
      first = after(range, "\"start\":{\"line\":") + 0
      last = after(range, "\"end\":{\"line\":") + 0
      rest = after($0, "\"file\":\""); name = ""
      for (i = 1; i <= length(rest); i++) {
        c = substr(rest, i, 1)
        if (c == "\\") { i++; c = substr(rest, i, 1) } else if (c == "\"") break
        name = name c
      }
      for (n = first + 1; n <= last + 1; n++) print name "\t" n
    }
  '
}

# print_lines SPANS — FILE:LINE:TEXT, as grep -Hn prints it, for the listed files on stdin
print_lines() {
  awk -F'\t' '
    NR == FNR { want[$1, $2] = 1; next }
    {
      name = $0
      while (substr(name, 1, 2) == "./") name = substr(name, 3)
      n = 0
      while ((getline text < $0) > 0) { n++; if ((name, n) in want) print $0 ":" n ":" text }
      close($0)
    }
  ' "$1" -
}

ast_files=$(printf '%s\n' "$files" | grep -E "\.($ast_extensions)$")
text_files=$(printf '%s\n' "$files" | grep -vE "\.($ast_extensions)$")
text_extensions=$(printf '%s\n' "$text_files" | sed -n 's/.*\(\.[^./]*\)$/\1/p' | sort -u | paste -sd, - | sed 's/,/, /g')
# Not `sg`: on Linux that name is the shadow-utils group command.
bin=${AST_GREP:-$(command -v ast-grep 2>/dev/null || true)}
mode=text
if [ -n "${SCAN_TEXT_ONLY:-}" ]; then
  mode_line="mode: text — SCAN_TEXT_ONLY is set"
elif [ -z "$bin" ]; then
  mode_line="mode: text — ast-grep not found; comment markers in strings and template literals count as comments (brew install ast-grep)"
elif [ -z "$ast_files" ]; then
  mode_line="mode: text — no ast-grep rules for $text_extensions"
elif printf '%s\n' "$ast_files" | tr '\n' '\0' \
  | xargs -0 "$bin" scan -c "$here/sgconfig.yml" --json=stream -- > "$work/ast" 2> "$work/ast-err"; then
  mode=ast
  mode_line="mode: ast ($("$bin" --version 2>/dev/null))"
  [ -n "$text_files" ] && mode_line="$mode_line; text for $text_extensions — no ast-grep rules"
else
  mode_line="mode: text — ast-grep failed: $(head -1 "$work/ast-err")"
fi

if [ "$mode" = ast ]; then
  comment_spans < "$work/ast" > "$work/spans"
  printf '%s\n' "$ast_files" | print_lines "$work/spans" > "$all_comments"
  grep_comments "$text_files" >> "$all_comments"
else
  grep_comments "$files" > "$all_comments"
fi

# Comments a tool reads. RULES.md "Never touched".
directive='eslint-(disable|enable)|@ts-(expect-error|ignore|nocheck|check)|prettier-ignore|biome-ignore|(istanbul|c8|v8) ignore|webpack[A-Z]|@vite-ignore|<reference |@(jest|vitest)-environment|sourceMappingURL|@license|@preserve|Copyright|SPDX-|@deprecated|@internal|@public|@inheritDoc|NOSONAR|noinspection|CHECKSTYLE:(OFF|ON)|@formatter:(off|on)|spotless:(off|on)'
grep -E "$directive" "$all_comments" > "$for_tools"
grep -vE "$directive" "$all_comments" > "$for_humans"

count_lines() {
  wc -l | tr -d ' '
}

comments_to_judge=$(count_lines < "$for_humans")
files_to_judge=$(cut -d: -f1 "$for_humans" | sort -u | count_lines)
comments_for_tools=$(count_lines < "$for_tools")

echo "scanning: $(printf '%s\n' "$files" | count_lines) files"
echo "$mode_line"
echo
echo "## Comment lines"
echo "$comments_to_judge to judge in $files_to_judge files; $comments_for_tools lines a tool reads, left alone"
echo
echo "## Per file, densest first (top $table_rows)"
cut -d: -f1 "$for_humans" | sort | uniq -c | sort -rn | head -n "$table_rows"
echo

section() {
  [ -n "$2" ] && printf '## %s\n%s\n\n' "$1" "$2"
}

# flag LABEL REGEX [cs] — the regex is matched against the comment text only, never the
# path. "cs" makes the match case-sensitive; the default lowercases the text first.
flag() {
  local matches
  matches=$(REGEX=$2 CASE_SENSITIVE=${3:-} awk '
    {
      text = $0
      sub(/^[^:]*:[0-9]+:/, "", text)
      if (ENVIRON["CASE_SENSITIVE"] == "") text = tolower(text)
      if (text ~ ENVIRON["REGEX"]) print
    }
  ' "$for_humans")
  section "$1" "$matches"
}

flag "Describes the change, not the code — delete" \
  '^[[:space:]]*(\/\/|\/?\*+)[[:space:]]*(added|removed|changed|fixed|refactored|updated|moved|renamed|replaced|migrated|now|new:|old:)[ :]|no longer|previously|used to be|as requested|per (the )?(plan|task|spec|review)|instead of the old'
flag "Names the outside world: ticket, PR, date, link — delete the reference" \
  'https?:\/\/|(^|[^A-Za-z0-9&])#[0-9]+([^0-9A-Za-z]|$)|(^|[^A-Za-z])(PR|pr|issue|ticket|Issue|Ticket)[ #-]*[0-9]+|(^|[^A-Za-z0-9])[A-Z][A-Z]+-[0-9][0-9]+|20[0-9][0-9]-[01][0-9]-[0-3][0-9]' cs
# Written out, not {4,}: older mawk has no interval expressions.
flag "Banner, divider or region marker — delete" \
  '[-=#~_][-=#~_][-=#~_][-=#~_]|\*\*\*\*\*|#(end)?region'
flag "Step number — delete, or extract a named function" \
  '^[[:space:]]*(\/\/|\*)[[:space:]]*(step[[:space:]]*)?[0-9]+[.):][[:space:]]'
flag "Looks like commented-out code — delete" \
  '^[[:space:]]*\/\/[[:space:]]*((const|let|var|import|export|return|await|function|class|if|for|while)[ (]|[})\]]|<\/?[a-z])|^[[:space:]]*\/\/.*[;{][[:space:]]*$'

suppression='eslint-disable|@ts-(ignore|expect-error|nocheck)|NOSONAR|noinspection|CHECKSTYLE:OFF|@formatter:off|spotless:off'
# noinspection and CHECKSTYLE:OFF: are followed by a check name, which is not a reason.
with_a_reason='--|(@ts-(ignore|expect-error|nocheck)|NOSONAR|@formatter:off|spotless:off)[[:space:]:-]+[A-Za-z]|noinspection[[:space:]]+[A-Za-z_,]+[[:space:]:-]+[A-Za-z]|CHECKSTYLE:OFF(:[[:space:]]*[A-Za-z]+)?[[:space:]-]+[A-Za-z]'
section "Suppression with no reason — report, do not edit" \
  "$(grep -E "$suppression" "$for_tools" | grep -vE -- "$with_a_reason")"

flag "TODO / FIXME — list in the report, do not edit" \
  '(^|[^a-z])(todo|fixme|xxx|hack)([^a-z]|$)'

section "JSDoc repeating TypeScript types — delete the tag" \
  "$(grep -E '^[^:]*\.tsx?:' "$for_humans" | grep -E '@(param|returns?|type)[[:space:]]*\{')"
exit 0
