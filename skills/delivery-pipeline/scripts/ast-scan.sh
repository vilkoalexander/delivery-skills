# shellcheck shell=bash
# Sourced by the review scan.sh scripts: runs a skill's ast-grep rules over one
# file and answers which lines each rule hit. Without ast-grep, or with no rule
# for the file's language, the caller uses its line patterns; `mode` says which,
# and `mode_line` is printed as line 2.
#
#   ast_scan FILE SGCONFIG DIR      sets mode (ast|text) and mode_line; keeps its files in DIR
#   ast_rules SRC DEST [KEY=VALUE…] copies SRC's sgconfig.yml and rules/ to DEST with each KEY
#                                   replaced by VALUE, quoted for YAML; prints DEST/sgconfig.yml
#   rule_lines RULE                 line numbers the rule hit, ascending
#   rule_text RULE [SEP] [trim]     LINE<SEP>TEXT per hit, SEP ":" as grep -n prints; trim strips TEXT
#   rule_hits RULE [SUFFIX]         NAME:LINE:TEXT per hit; with a suffix, LINE: TEXT SUFFIX
#
# The helpers every scan shares; a scan that needs another shape defines its own after sourcing this.
#
#   scan_one_file USAGE [FILE]      sets file and work, a directory removed on exit; exits 1 without a file
#   flag LABEL [LINES]              prints a finding, with the lines that caused it when there are any
#   report LABEL REGEX              flags every line of $file that matches
#   has REGEX                       true when a line of $file matches
#   check LABEL RULE REGEX          the ast-grep rule's lines as LINE:TEXT, or report with the line pattern
#   annotated_declarations          LINE<TAB>ANNOTATIONS<TAB>DECLARATION per annotated Java class, field or
#                                   method of $file; a declaration that wraps is joined up to its "{" or ";"
#
# A .ts, .mts or .cts file runs the Tsx rules as TypeScript, without those naming jsx_ kinds:
# parsed as Tsx, `<T>expr` casts break and hits are lost.
#
#   AST_GREP=<path>   ast-grep binary to use
#   SCAN_TEXT_ONLY=1  use the line patterns even with ast-grep

ast_scan() {
  _ast_file=$1
  _ast_hits=$3/ast-hits
  _ast_err=$3/ast-err
  : > "$_ast_hits"
  # Not `sg`: on Linux that name is the shadow-utils group command.
  local bin=${AST_GREP:-$(command -v ast-grep 2>/dev/null || true)}
  local config=$2 name
  name=$(basename "$1")
  case "$name" in
    *.ts | *.mts | *.cts) config=$(_ast_typescript "$2" "$3/ts") ;;
  esac
  mode=text
  if [ -n "${SCAN_TEXT_ONLY:-}" ]; then
    mode_line="mode: text — SCAN_TEXT_ONLY is set"
  elif [ -z "$bin" ]; then
    mode_line="mode: text — ast-grep not found; wrapped code and comments can give wrong flags (brew install ast-grep)"
  elif "$bin" scan -c "$config" --inspect entity --report-style short "$1" 2> "$_ast_err" \
    | awk 'match($0, /:[0-9]+:[0-9]+: [a-z]+\[[^]]+\]/) {
        hit = substr($0, RSTART + 1, RLENGTH - 1)
        split(hit, part, ":")
        rule = hit; sub(/.*\[/, "", rule); sub(/\]$/, "", rule)
        print rule "\t" part[1]
      }' | sort -u > "$_ast_hits" && [ "${PIPESTATUS[0]}" -eq 0 ]; then
    # No file line: unknown extension. An empty file is skipped before any rule applies, so it stays ast.
    if grep '^sg: entity|file|' "$_ast_err" | grep -qv 'appliedRuleCount=0$'; then
      mode=ast
      mode_line="mode: ast ($("$bin" --version 2>/dev/null))"
    else
      case "$name" in *.*) name=.${name##*.} ;; esac
      mode_line="mode: text — no ast-grep rules for $name"
    fi
  else
    mode_line="mode: text — ast-grep failed: $(grep -v '^sg: ' "$_ast_err" | head -1)"
  fi
}

# Prints the config to use: SGCONFIG itself when no rule beside it is Tsx.
_ast_typescript() {
  local src rule
  src=$(dirname "$1")
  if ! grep -qx 'language: Tsx' "$src"/rules/*.yml 2>/dev/null; then
    echo "$1"
    return
  fi
  mkdir -p "$2/rules"
  cp "$1" "$2/sgconfig.yml"
  for rule in "$src"/rules/*.yml; do
    if grep -qx 'language: Tsx' "$rule"; then
      grep -q 'jsx_' "$rule" && continue
      sed 's/^language: Tsx$/language: TypeScript/' "$rule" > "$2/rules/${rule##*/}"
    else
      cp "$rule" "$2/rules/"
    fi
  done
  echo "$2/sgconfig.yml"
}

ast_rules() {
  local src=$1 dest=$2 pair rule
  shift 2
  mkdir -p "$dest"
  cp "$src/sgconfig.yml" "$dest/"
  cp -R "$src/rules" "$dest/rules"
  for pair in "$@"; do
    for rule in "$dest"/rules/*.yml; do
      KEY=${pair%%=*} VALUE=${pair#*=} awk '
        BEGIN {
          key = ENVIRON["KEY"]; rest = ENVIRON["VALUE"]; value = ""
          while ((i = index(rest, "\047")) > 0) { value = value substr(rest, 1, i) "\047"; rest = substr(rest, i + 1) }
          value = value rest
        }
        {
          line = $0; out = ""
          while ((i = index(line, key)) > 0) { out = out substr(line, 1, i - 1) value; line = substr(line, i + length(key)) }
          print out line
        }
      ' "$rule" > "$rule.filled" && mv "$rule.filled" "$rule"
    done
  done
  echo "$dest/sgconfig.yml"
}

rule_lines() {
  awk -F'\t' -v rule="$1" '$1 == rule { print $2 }' "$_ast_hits" | sort -n -u
}

rule_text() {
  HIT=$(rule_lines "$1") SEP=${2-:} TRIM=${3:-} awk '
    BEGIN { n = split(ENVIRON["HIT"], hit, "\n"); for (i = 1; i <= n; i++) want[hit[i]] = 1 }
    FNR in want {
      text = $0
      if (ENVIRON["TRIM"] != "") { sub(/^[[:space:]]+/, "", text); sub(/[[:space:]]+$/, "", text) }
      print FNR ENVIRON["SEP"] text
    }
  ' "$_ast_file"
}

rule_hits() {
  local n shown
  shown=$(basename "$_ast_file")
  rule_lines "$1" | while read -r n; do
    if [ -n "${2:-}" ]; then
      printf '%s: %s  %s\n' "$n" "$(sed -n "${n}p" "$_ast_file")" "$2"
    else
      printf '%s:%s:%s\n' "$shown" "$n" "$(sed -n "${n}p" "$_ast_file")"
    fi
  done
}

found_any=0

scan_one_file() {
  file=${2:-}
  if [ -z "$file" ]; then
    echo "usage: scan.sh $1" >&2
    exit 1
  fi
  if [ ! -f "$file" ]; then
    echo "not found: $file" >&2
    exit 1
  fi
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
}

flag() {
  printf '## %s\n' "$1"
  [ -n "${2:-}" ] && printf '%s\n' "$2"
  printf '\n'
  found_any=1
}

report() {
  local matches
  matches=$(grep -nE -- "$2" "$file")
  [ -n "$matches" ] && flag "$1" "$matches"
}

has() {
  grep -qE -- "$1" "$file"
}

check() {
  local hits
  if [ "$mode" = ast ]; then
    hits=$(rule_text "$2")
    [ -n "$hits" ] && flag "$1" "$hits"
  else
    report "$1" "$3"
  fi
}

annotated_declarations() {
  awk '
    function parens(text) { return gsub(/\(/, "(", text) - gsub(/\)/, ")", text) }
    function trimmed(text) { gsub(/^[[:space:]]+|[[:space:]]+$/, "", text); return text }
    {
      line = trimmed($0)
      if (declaration != "") {
        declaration = declaration " " line
      } else if (annotations != "" && depth > 0) {
        annotations = annotations " " line
        depth += parens(line)
        next
      } else if (line ~ /^@[A-Za-z]/ && line !~ /^@interface/) {
        annotations = annotations " " line
        depth = parens(line)
        next
      } else if (annotations == "" || line == "" || line ~ /^(\/\/|\/\*|\*)/) {
        next
      } else {
        declaration = line
        declared_at = NR
      }
      if (declaration ~ /[{;]/) {
        printf "%d\t%s\t%s\n", declared_at, trimmed(annotations), declaration
        annotations = ""
        declaration = ""
      }
    }
  ' "$file"
}
