#!/usr/bin/env bash
# Mechanical pre-scan for angular-review. Follows templateUrl / styleUrl(s) so
# the template and stylesheet are scanned with the class. Heuristic — flags,
# not a verdict; the project's API generation decides which flags matter.
#
# The class is parsed with ast-grep and the rules in rules/ when ast-grep is on
# PATH; otherwise line patterns are used and the second line says so.
# The template and styles are always read as text, without their comments.
#
# Usage: scan.sh <path/to/thing.component.ts>
#   AST_GREP=<path>   ast-grep binary to use
#   SCAN_TEXT_ONLY=1  use the line patterns even with ast-grep
set -uo pipefail

file="${1:-}"
if [ -z "$file" ]; then
  echo "usage: scan.sh <component.ts>" >&2
  exit 1
fi
if [ ! -f "$file" ]; then
  echo "not found: $file" >&2
  exit 1
fi
here=$(cd "$(dirname "$0")" && pwd)
dir=$(dirname "$file")
name=$(basename "$file")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Resolve companion files declared in the decorator.
quoted="['\"][^'\"]+['\"]"
template=()
styles=()

template_url=$(grep -oE "templateUrl:[[:space:]]*$quoted" "$file" | sed -E "s/.*['\"]([^'\"]+)['\"]/\1/")
template_url=${template_url#./}
if [ -n "$template_url" ] && [ -f "$dir/$template_url" ]; then
  template=("$dir/$template_url")
fi

style_urls=$(grep -oE "styleUrls?:[[:space:]]*\[?[^]]*" "$file" | grep -oE "$quoted" | tr -d "'\"")
while IFS= read -r style_url; do
  style_url=${style_url#./}
  [ -n "$style_url" ] && [ -f "$dir/$style_url" ] && styles+=("$dir/$style_url")
done <<< "$style_urls"

# --- parse mode ----------------------------------------------------------------
ast_grep=${AST_GREP:-$(command -v ast-grep 2>/dev/null || true)}
[ -n "${SCAN_TEXT_ONLY:-}" ] && ast_grep=
mode=text
mode_line="mode: text — ast-grep not found; wrapped code and comments can give wrong flags (brew install ast-grep)"
[ -n "${SCAN_TEXT_ONLY:-}" ] && mode_line="mode: text — SCAN_TEXT_ONLY is set"
if [ -n "$ast_grep" ]; then
  if "$ast_grep" scan -c "$here/sgconfig.yml" --report-style short "$file" > "$work/raw" 2> "$work/err"; then
    mode=ast
    mode_line="mode: ast ($("$ast_grep" --version 2>/dev/null))"
    # file:LINE:COL: note[RULE]: → RULE<tab>LINE
    awk 'match($0, /:[0-9]+:[0-9]+: [a-z]+\[[^]]+\]/) {
      hit = substr($0, RSTART + 1, RLENGTH - 1)
      split(hit, part, ":")
      rule = hit; sub(/.*\[/, "", rule); sub(/\]$/, "", rule)
      print rule "\t" part[1]
    }' "$work/raw" | sort -u > "$work/hits"
  else
    mode_line="mode: text — ast-grep failed: $(head -1 "$work/err")"
  fi
fi

# --- template and styles without comments ----------------------------------------
# Drops <!-- --> and joins each tag onto the line it opens on; the lines it
# spanned stay empty so line numbers still match the file.
normalize_html() {
  awk '
    { all = all $0 "\n" }
    END {
      n = length(all); out = ""; owed = 0; state = "text"
      for (i = 1; i <= n; i++) {
        c = substr(all, i, 1)
        if (state == "comment") {
          if (substr(all, i, 3) == "-->") { state = "text"; i += 2 }
          else if (c == "\n") owed++
          continue
        }
        if (c == "\n") {
          if (state == "text") {
            printf "%s\n", out; out = ""
            for (; owed > 0; owed--) print ""
          } else { owed++; out = out " " }
          continue
        }
        if (state == "text" && substr(all, i, 4) == "<!--") { state = "comment"; i += 3; continue }
        if (state == "text" && c == "<" && substr(all, i + 1, 1) ~ /[A-Za-z\/]/) state = "tag"
        else if (state == "tag" && (c == "\"" || c == "\047")) { state = "quote"; q = c }
        else if (state == "quote" && c == q) state = "tag"
        else if (state == "tag" && c == ">") state = "text"
        out = out c
      }
      if (out != "") printf "%s\n", out
      for (; owed > 0; owed--) print ""
    }
  ' "$1"
}

# Blanks /* */ and // comments, keeping the line count.
strip_style_comments() {
  awk '
    {
      line = $0; out = ""
      while (line != "") {
        if (in_block) {
          end = index(line, "*/")
          if (end == 0) { line = ""; break }
          line = substr(line, end + 2); in_block = 0
          continue
        }
        start = index(line, "/*")
        if (start == 0) { out = out line; break }
        out = out substr(line, 1, start - 1)
        line = substr(line, start + 2); in_block = 1
      }
      sub(/(^|[[:space:]])\/\/.*$/, "", out)
      print out
    }
  ' "$1"
}

if [ ${#template[@]} -gt 0 ]; then
  template_name=$(basename "${template[0]}")
  normalize_html "${template[0]}" > "$work/template"
fi
style_copies=()
for style in ${styles[@]+"${styles[@]}"}; do
  copy="$work/style-${#style_copies[@]}"
  strip_style_comments "$style" > "$copy"
  style_copies+=("$copy")
done

# --- output helpers ----------------------------------------------------------------
found_any=0

# flag LABEL LINES — prints a finding with the lines that caused it
flag() {
  printf '## %s\n%s\n\n' "$1" "$2"
  found_any=1
}

# lines_in REGEX SHOWN_NAME FILE — NAME:LINE:TEXT for each line of FILE that matches
lines_in() {
  grep -nE "$1" "$3" 2>/dev/null | sed "s|^|$2:|"
}

# report LABEL REGEX file... — flags every line of the files that matches
report() {
  local label=$1 regex=$2 matches
  shift 2
  matches=$(grep -nE "$regex" "$@" /dev/null 2>/dev/null | PREFIX="$dir/" awk '
    index($0, ENVIRON["PREFIX"]) == 1 { $0 = substr($0, length(ENVIRON["PREFIX"]) + 1) }
    { print }
  ')
  [ -n "$matches" ] && flag "$label" "$matches"
}

# rule_lines RULE — line numbers in the class that the ast-grep rule hit
rule_lines() {
  awk -F'\t' -v rule="$1" '$1 == rule { print $2 }' "$work/hits" | sort -n -u
}

# rule_hits RULE [SUFFIX] — NAME:LINE:TEXT for each hit, or LINE: TEXT SUFFIX with a suffix
rule_hits() {
  local n
  rule_lines "$1" | while read -r n; do
    if [ -n "${2:-}" ]; then
      printf '%s: %s  %s\n' "$n" "$(sed -n "${n}p" "$file")" "$2"
    else
      printf '%s:%s:%s\n' "$name" "$n" "$(sed -n "${n}p" "$file")"
    fi
  done
}

# check LABEL RULE REGEX — one class check: the ast-grep rule, or the line pattern
check() {
  local hits
  if [ "$mode" = ast ]; then
    hits=$(rule_hits "$2")
    [ -n "$hits" ] && flag "$1" "$hits"
  else
    report "$1" "$3" "$file"
  fi
}

# in_class RULE REGEX — true when the class has a hit
in_class() {
  if [ "$mode" = ast ]; then
    [ -n "$(rule_lines "$1")" ]
  else
    grep -qE "$2" "$file"
  fi
}

# with_template LABEL REGEX CLASS_LINES — class lines plus the template lines that match
with_template() {
  local found=$3
  if [ ${#template[@]} -gt 0 ]; then
    found=$(printf '%s\n%s' "$found" "$(lines_in "$2" "$template_name" "$work/template")" | sed '/^$/d')
  fi
  [ -n "$found" ] && flag "$1" "$found"
}

scanned="$name"
[ ${#template[@]} -gt 0 ] && scanned="$scanned + $template_name"
if [ ${#styles[@]} -gt 0 ]; then
  scanned="$scanned +"
  for style in "${styles[@]}"; do
    scanned="$scanned $(basename "$style")"
  done
fi
echo "scanning: $scanned"
echo "$mode_line"
echo

decorator_io='@(Input|Output)\('
signal_io='=[[:space:]]*(input|output|model)(\.required)?(<|\()'
old_control_flow='\*ng(If|For)'
new_control_flow='@(if|for)[[:space:]]*\('

# --- API generation markers (decide against the project's generation) --------
check "Decorator inputs/outputs — project on signals? then input()/output()/model()" \
  decorator-io "$decorator_io"
check "Constructor parameter injection — project on inject()? then migrate" \
  ctor-injection 'constructor\([^)]*(private|public|protected|readonly)[[:space:]]'
# Inline templates are strings in the class, so these read the class as text in both modes.
with_template "Structural directives — project on built-in control flow? then @if/@for/@switch" \
  '\*ng(If|For|Switch)' "$(lines_in '\*ng(If|For|Switch)' "$name" "$file")"
with_template "ngClass/ngStyle — prefer direct [class.x] / [style.x] bindings" \
  '\[ng(Class|Style)\]' "$(lines_in '\[ng(Class|Style)\]' "$name" "$file")"
check "standalone: false or NgModule declarations — on 19+ standalone is the default" \
  ngmodule 'standalone:[[:space:]]*false|declarations:[[:space:]]*\['

# Mixed generations inside ONE file are a finding on any project.
if in_class decorator-io "$decorator_io" && in_class signal-io "$signal_io"; then
  flag "Mixed input generations in one class — decorators and signal inputs together" "  pick one"
fi
if [ ${#template[@]} -gt 0 ] && grep -qE "$old_control_flow" "$work/template" && grep -qE "$new_control_flow" "$work/template"; then
  flag "Mixed control flow in one template — *ngIf/*ngFor and @if/@for together" "  pick one"
fi

# --- signals & effects --------------------------------------------------------
check "effect() — verify against CHECKLIST §2: syncing to a non-signal API only, never writing app state" \
  effect-call '\beffect\('

# Follows the braces from each effect( to its end and prints the .set( / .update( lines inside.
signal_writes_in_effects() {
  awk '
    function braces(line) { return gsub(/\{/, "{", line) - gsub(/\}/, "}", line) }
    function report_write() {
      if ($0 ~ /\.(set|update)\(/) printf "%d: %s  <- signal write inside effect\n", NR, $0
    }
    in_effect {
      report_write()
      depth += braces($0)
      if (depth <= 0) in_effect = 0
      next
    }
    /(^|[^A-Za-z_])effect\(/ {
      in_effect = 1
      depth = braces($0)
      report_write()
      if (depth <= 0) in_effect = 0
    }
  ' "$file"
}
if [ "$mode" = ast ]; then
  writes=$(rule_hits signal-write-in-effect "<- signal write inside effect")
else
  writes=$(signal_writes_in_effects)
fi
[ -n "$writes" ] && flag "Signal written inside an effect — derived state is computed(), not an effect" "$writes"

check "ngOnChanges — usually an input copied into a field; with signal inputs this is a computed()" \
  ng-on-changes 'ngOnChanges'

# --- change detection --------------------------------------------------------
if [ "$mode" = ast ]; then
  no_onpush=$(rule_lines component-without-onpush)
elif grep -q '@Component(' "$file" && ! grep -q 'ChangeDetectionStrategy.OnPush' "$file"; then
  no_onpush=yes
else
  no_onpush=
fi
[ -n "$no_onpush" ] && flag "No OnPush — Default change detection on a component (hard if siblings are OnPush)" \
  "  add changeDetection: ChangeDetectionStrategy.OnPush"
check "detectChanges()/setTimeout — forcing a render is a symptom of state mutated outside Angular" \
  force-render 'detectChanges\(\)|setTimeout\('

# --- rxjs --------------------------------------------------------------------
if [ "$mode" = ast ]; then
  subscribes=$(rule_lines subscribe | while read -r n; do printf '%s:%s\n' "$n" "$(sed -n "${n}p" "$file")"; done)
else
  subscribes=$(grep -nE '\.subscribe\(' "$file" || true)
fi
if [ -n "$subscribes" ] && ! in_class teardown 'takeUntilDestroyed|DestroyRef|take\(1\)|first\(\)'; then
  flag "Manual subscribe with no teardown anywhere in the file — takeUntilDestroyed, take(1), or the async pipe" "$subscribes"
fi

# Prints each .subscribe( that opens while an earlier one is still open.
nested_subscribes() {
  awk '
    /\.subscribe\(/ {
      if (open) printf "%d: %s  <- subscribe inside subscribe\n", NR, $0
      open = 1
      depth = 0
    }
    open {
      depth += gsub(/\{/, "{") - gsub(/\}/, "}")
      if (depth <= 0 && $0 ~ /\}\)/) open = 0
    }
  ' "$file"
}
if [ "$mode" = ast ]; then
  nested=$(rule_hits nested-subscribe "<- subscribe inside subscribe")
else
  nested=$(nested_subscribes)
fi
[ -n "$nested" ] && flag "Nested subscribe — switchMap / concatMap / exhaustMap, chosen deliberately" "$nested"

check "async ngOnInit — a rejected promise there is an unhandled rejection with no template feedback" \
  async-ng-on-init 'async ngOnInit'

# --- template ----------------------------------------------------------------
if [ ${#template[@]} -gt 0 ]; then
  t="$work/template"
  in_template() { local m; m=$(lines_in "$2" "$template_name" "$t"); [ -n "$m" ] && flag "$1" "$m"; }
  in_template "track \$index — breaks on reorder/insert/delete; track a stable id" 'track \$index'
  in_template "(click) on a div/span — needs a <button>, or role + tabindex + keyboard handler" \
    '<(div|span)[^>]*\(click\)'

  images_without_alt=$(lines_in '<img\b' "$template_name" "$t" | grep -vE '\balt=' || true)
  [ -n "$images_without_alt" ] && flag "<img> without alt" "$images_without_alt"

  unlabelled_controls=$(lines_in '<(input|select|textarea)\b' "$template_name" "$t" \
    | grep -vE 'aria-label|\bid=|type="(hidden|submit)"' || true)
  [ -n "$unlabelled_controls" ] && flag "Form control with no label hook — needs <label for>, aria-label or aria-labelledby" "$unlabelled_controls"

  in_template "ngModel — template-driven form; prefer typed reactive forms beyond a single field" '\[\(ngModel\)\]'
fi

# --- styles ------------------------------------------------------------------
in_styles() {
  local found="" i
  for i in "${!style_copies[@]}"; do
    found=$(printf '%s\n%s' "$found" "$(lines_in "$2" "$(basename "${styles[$i]}")" "${style_copies[$i]}")")
  done
  found=$(printf '%s' "$found" | sed '/^$/d')
  [ -n "$found" ] && flag "$1" "$found"
}
if [ ${#styles[@]} -gt 0 ]; then
  in_styles "::ng-deep — deprecated, leaks past encapsulation" '::ng-deep'
  in_styles "!important — a specificity fight" '!important'
  in_styles "Raw hex colors — use the project's tokens / custom properties" '#[0-9a-fA-F]{3,8}\b'
fi
check "ViewEncapsulation.None — legitimate on a layout shell / theme root, a finding on a leaf" \
  view-encapsulation-none 'ViewEncapsulation\.None'

# --- typescript / hygiene ----------------------------------------------------
check "any / as any — type it or use unknown + guard" any-type ':[[:space:]]*any\b|as any\b'
check "Non-null assertion — handle the null instead" non-null '[]A-Za-z0-9_)]!(\.|\[)'
check "console.* left in" console 'console\.(log|warn|debug|info)'
check "Deep relative import — use the project's path alias" deep-import "from ['\"]\.\./\.\./"
# TODOs live in comments, so the template is read raw here.
if [ "$mode" = ast ]; then
  todos=$(rule_hits todo)
else
  todos=$(lines_in '(TODO|FIXME|XXX)' "$name" "$file")
fi
if [ ${#template[@]} -gt 0 ]; then
  todos=$(printf '%s\n%s' "$todos" "$(lines_in '(TODO|FIXME|XXX)' "$template_name" "${template[0]}")" | sed '/^$/d')
fi
[ -n "$todos" ] && flag "TODO/FIXME — confirm intentional" "$todos"

[ "$found_any" -eq 0 ] && echo "clean — no mechanical smells"
exit 0
