#!/usr/bin/env bash
# Live measurement inventory for measurement-map. Prints what a repository can
# already count — product-analytics events, database facts, error reports,
# latency numbers, flags — so the skill judges against what the project has.
# tools.json, next to this file, maps a dependency name to the kind of source.
#
# Usage: scripts/inventory.sh [root]
# Reporting script: a grep with no match is a normal outcome, not an error.
set -uo pipefail

# The same order on every machine.
export LC_ALL=C
limit="${INVENTORY_LIMIT:-40}"
tools="$(cd "$(dirname "$0")" && pwd)/tools.json"
command -v jq >/dev/null 2>&1 || { echo "inventory: jq is required" >&2; exit 2; }

root="${1:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
if [ ! -d "$root" ]; then
  echo "root not found: $root" >&2
  exit 1
fi
cd "$root" || exit 1
echo "root: $(pwd -P)"

pruned=(node_modules .git .github .claude .worktrees .idea .vscode dist build bin .gradle target vendor .next .angular .nx coverage out)

cap() {
  awk -v limit="$limit" '
    NR <= limit { print; next }
    END { if (NR > limit) printf "  … +%d more lines (raise INVENTORY_LIMIT=%d to see them)\n", NR - limit, limit }
  '
}

# Prints the lines, or "  none" when there are none.
or_none() {
  awk '{ print; seen = 1 } END { if (!seen) print "  none" }'
}

pattern() {
  jq -r "$1 // empty" "$tools"
}

found() {
  local prune=() dir
  for dir in "${pruned[@]}"; do prune+=(-name "$dir" -o); done
  find . \( "${prune[@]}" -false \) -prune -o "$@" -print 2>/dev/null | sed 's#^\./##' | sort
}

# One "name<TAB>manifest" line per dependency a manifest names.
dependencies() {
  local manifest
  while IFS= read -r manifest; do
    case ${manifest##*/} in
      package.json)
        jq -r '[.dependencies, .devDependencies, .peerDependencies, .optionalDependencies] | map(select(type == "object") | keys) | add // [] | .[]' "$manifest" 2>/dev/null ;;
      build.gradle | build.gradle.kts)
        grep -oE "[\"'][A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+(:[^\"']*)?[\"']" "$manifest" | tr -d "\"'" | cut -d: -f1,2 ;;
      pom.xml)
        awk '
          match($0, /<groupId>[^<]+<\/groupId>/) { group = substr($0, RSTART + 9, RLENGTH - 19) }
          match($0, /<artifactId>[^<]+<\/artifactId>/) { if (group != "") print group ":" substr($0, RSTART + 12, RLENGTH - 25) }
        ' "$manifest" ;;
      go.mod)
        grep -oE '^[[:space:]]*(require[[:space:]]+)?[a-z0-9.-]+\.[a-z]+/[^[:space:]]+' "$manifest" | awk '{ print $NF }' ;;
    esac | sort -u | MANIFEST=$manifest awk '{ print $0 "\t" ENVIRON["MANIFEST"] }'
  done < <(found -type f \( -name package.json -o -name build.gradle -o -name build.gradle.kts -o -name pom.xml -o -name go.mod \))
}

# Source lines that match, without vendored, built or test files. Extra arguments are more --include globs.
lines() {
  local regex=$1 excludes=() includes=() dir glob
  shift
  [ -n "$regex" ] || return 0
  for dir in "${pruned[@]}"; do excludes+=("--exclude-dir=$dir"); done
  for glob in '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.java' '*.kt' '*.go' "$@"; do includes+=("--include=$glob"); done
  grep -rnE "$regex" "${excludes[@]}" "${includes[@]}" . 2>/dev/null \
    | sed 's#^\./##' \
    | grep -vE '^[^:]*(\.spec\.|\.test\.|_test\.go|(^|/)tests?/|__tests__|\.stories\.)' \
    | sort
}

listed() {
  sed 's/^/  /' | cap | or_none
}

counted() {
  local found_lines
  found_lines=$(cat)
  echo "  count: $(printf '%s' "$found_lines" | grep -c .)"
  [ -z "$found_lines" ] || printf '%s\n' "$found_lines" | sed 's/^/  /' | cap
}

echo
echo "## Tools"
names=$(dependencies)
for kind in behaviour errors performance facts flags; do
  KIND=$kind RE="^($(jq -r ".$kind.packages | join(\"|\")" "$tools"))\$" awk -F'\t' '
    $1 ~ ENVIRON["RE"] { printf "  %-11s %s  %s\n", ENVIRON["KIND"], $1, $2 }
  ' <<< "$names"
done | cap | or_none

echo
echo "## Behaviour SDK imports"
lines "$(pattern .behaviour.imports)" | cut -d: -f1 | sort -u | counted

echo
echo "## Event call sites"
lines "$(pattern .behaviour.calls)" | counted

echo
echo "## Identity and opt-out"
lines "$(pattern .behaviour.identify)|$(pattern .behaviour.optOut)" | listed

echo
echo "## Schema"
schemas=$(found -type f -name '*.prisma')
sql=$(found -type f -name '*.sql' | grep -E '(^|/)(migrations?|changelog)/')
migrations=$(sed -E 's#((^|/)(migrations?|changelog))/.*#\1/#' <<< "$sql" | sort -u)
if [ -z "$schemas$sql" ]; then
  echo "  none"
else
  [ -z "$schemas" ] || printf '%s\n' "$schemas" | sed 's/^/  /' | cap
  [ -z "$sql" ] || printf '%s\n' "$migrations" | sed 's/^/  /' | cap
  # A schema file already declares what its migrations build: counting both doubles every table.
  counted_files=${schemas:-$sql}
  schema_text=$(while IFS= read -r file; do cat "$file"; done <<< "$counted_files")
  count() { grep -ciE "$1" <<< "$schema_text"; }
  # A column named for the moment, not for who did it: created_by is not a time.
  created='(^|[^a-z_])(created|creation|inserted)(_?(at|on|date|time|ts))?([^a-z_]|$)'
  updated='(^|[^a-z_])(last_?)?(updated|modified)(_?(at|on|date|time|ts))?([^a-z_]|$)'
  echo "  tables: $(count '^[[:space:]]*(create table|model )') · created time: $(count "$created") · updated time: $(count "$updated")"
fi

echo
echo "## Flags and release"
{
  lines "$(pattern .flags.calls)"
  lines "$(pattern .errors.release)" '*.yml' '*.yaml' '*.properties'
} | listed

echo
echo "## Feature map"
features=$(find .delivery-skills/features -type f -name '*.md' ! -name README.md 2>/dev/null | grep -c .)
if [ "$features" -gt 0 ]; then echo "  .delivery-skills/features: $features files"; else echo "  none"; fi
