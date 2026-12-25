#!/usr/bin/env bash
# Says whether a project's measurement map is whole: the four sources are
# lists or null, every entry names its app, the closed fields hold a known
# value, no placeholder is left, no path named is gone. It reads one file.
#
#   bash check.sh [root]        default: the git root of the cwd
#
# Prints one line per problem and ends with `MEASUREMENT MAP: ok — N sources`
# (exit 0), `MEASUREMENT MAP: N problems` (exit 1) or `MEASUREMENT MAP: none`
# (exit 1) when the project has no map. N counts the sources that have an entry.
set -uo pipefail

command -v jq >/dev/null 2>&1 || { echo "check: jq is required" >&2; exit 2; }
root="${1:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
if ! cd "$root" 2>/dev/null; then
  echo "check: no directory $root" >&2
  exit 2
fi
map=".delivery-skills/measurement.json"

if [ ! -f "$map" ]; then
  echo "MEASUREMENT MAP: none — no $map; the measurement-map skill writes one"
  exit 1
fi

problems=0
problem() {
  problems=$((problems + 1))
  printf '%-11s %s — %s\n' "$1" "$2" "$3"
}

if ! jq -e 'type == "object"' "$map" >/dev/null 2>&1; then
  if jq empty "$map" >/dev/null 2>&1; then
    problem SHAPE measurement.json "an object with sources, flags, release and identity"
  else
    problem SHAPE measurement.json "does not parse"
  fi
  echo "MEASUREMENT MAP: $problems problems"
  exit 1
fi

# One line per finding: KIND, where, what. PATH lines are checked against the disk below.
findings=$(jq -r '
  def placeholder: type == "string" and test("<[^<>]+>");
  def line(kind; where; what): [kind, where, what] | @tsv;
  def one_of(where; allowed):
    if . == null or placeholder then empty
    elif type == "string" and (. as $value | allowed | index($value)) then empty
    else line("VALUE"; where; "\(tojson), not one of: \(allowed | join(", "))") end;
  def boolean(where):
    if type == "boolean" then empty else line("VALUE"; where; "\(tojson), not true or false") end;
  def path(where):
    if . == null or placeholder then empty
    elif type == "string" then line("PATH"; where; .)
    else line("VALUE"; where; "\(tojson), not a path or null") end;

  ["behaviour", "facts", "errors", "performance"] as $kinds
  | (paths(placeholder) as $at
     | line("PLACEHOLDER"; ($at | map(if type == "number" then "[\(.)]" else ".\(.)" end) | join("") | ltrimstr(".")); getpath($at))),
    (if (.sources | type) != "object" then line("SHAPE"; "sources"; "an object with behaviour, facts, errors and performance")
     else
       (.sources | keys[] | select(. as $key | $kinds | index($key) | not)
        | line("SHAPE"; "sources.\(.)"; "not a source: \($kinds | join(", "))")),
       ($kinds[] as $kind
        | .sources[$kind] as $source
        | if $source == null then empty
          elif ($source | type) != "array" then line("SHAPE"; "sources.\($kind)"; "a list or null")
          else
            ($source | to_entries[]
             | "sources.\($kind)[\(.key)]" as $where
             | .value as $entry
             | if ($entry | type) != "object" or ($entry.app | type) != "string" then line("SHAPE"; $where; "no \"app\"")
               else
                 (if $kind == "behaviour" then
                    ($entry.convention | one_of("\($where).convention"; ["object_action", "Object Action", "action_object", "other"])),
                    ($entry.wrapper | path("\($where).wrapper")),
                    ($entry.events | path("\($where).events"))
                  elif $kind == "facts" then
                    ($entry.query | one_of("\($where).query"; ["sql", "bi", "none"])),
                    ($entry.schema | path("\($where).schema"))
                  else
                    ($entry.release | boolean("\($where).release"))
                  end)
               end)
          end)
     end),
    (.release | if . == null then line("VALUE"; "release"; "missing: git-tag, version-field, deploy-log or none")
                else one_of("release"; ["git-tag", "version-field", "deploy-log", "none"]) end),
    (.flags | if . == null or (type == "object" and (.tool | type) == "string") then empty
              else line("SHAPE"; "flags"; "null or an object with \"tool\"") end),
    (if (.identity | type) != "object" then line("SHAPE"; "identity"; "an object with user and group")
     else
       (.identity | to_entries[] | select(.key == "user" or .key == "group")
        | select(.value != null and (.value | type) != "string")
        | line("SHAPE"; "identity.\(.key)"; "the name of the field that holds the id, or null"))
     end)
' "$map") || { echo "check: jq failed on $map" >&2; exit 2; }

while IFS=$'\t' read -r kind where what; do
  [ -n "$kind" ] || continue
  if [ "$kind" = PATH ]; then
    [ -e "$what" ] || problem STALE "$where" "$what"
  else
    problem "$kind" "$where" "$what"
  fi
done <<< "$findings"

if [ "$problems" -gt 0 ]; then
  echo "MEASUREMENT MAP: $problems problems"
  exit 1
fi
echo "MEASUREMENT MAP: ok — $(jq '[.sources[] | select(type == "array" and length > 0)] | length' "$map") sources"
