#!/usr/bin/env bash
# Moves the project files of this plugin from docs/review, where they lived before, to
# .delivery-skills at the git root. Registered on session start, on each prompt and before a
# skill starts, so a project is moved before any skill reads it. Every path out is exit 0.
#
#   bash layer-move.sh [root]     by hand; as a hook it takes the project from "cwd" on stdin
#
# docs/review is a common name, so it moves only the names this plugin writes, and only when
# one of them could not be anybody else's. It leaves a name that .delivery-skills already has,
# and a docs/review that is a link. Tracked entries go through git mv. The old path is
# rewritten inside the entries it moved and in the root .gitignore; other files are only named.
# It prints only on a run that moved something.
set -uo pipefail

project=${1:-}
if [ -z "$project" ] && [ ! -t 0 ]; then
  input=$(cat)
  [[ $input =~ \"cwd\":\"([^\"]*)\" ]] && project=${BASH_REMATCH[1]}
fi
[ -n "$project" ] || project="${CLAUDE_PROJECT_DIR:-$PWD}"
root=$(git -C "$project" rev-parse --show-toplevel 2>/dev/null) || exit 0
old="$root/docs/review"
new="$root/.delivery-skills"
[ -d "$old" ] && [ ! -L "$old" ] || exit 0

rubrics="angular-review api-contract-review go-service-review htmx-review jpa-schema-review nestjs-service-review
  observability-review prisma-schema-review react-review react-screen-authoring security-review spring-service-review
  terraform-review test-review"
names=(delivery.json drift.checks ui-audit.json ui-map.json ui-audit.md ui-audit verify.md features)
for rubric in $rubrics; do names+=("$rubric.md"); done
# A step of the gate is a file of the project with a name of its own: the config names it, in the old or in the new folder.
named=()
for config in "$old/delivery.json" "$new/delivery.json"; do
  [ -f "$config" ] || continue
  while IFS= read -r name; do
    [ -n "$name" ] && [ -e "$old/$name" ] && named+=("$name")
  done < <(grep -oE '(docs/review|\.delivery-skills)/[A-Za-z0-9_.-]+' "$config" | sed -E 's#^(docs/review|\.delivery-skills)/##' | sort -u)
done
[ ${#named[@]} -eq 0 ] || names+=("${named[@]}")

# verify.md and features/ are names anybody could pick: they count only when the recipe is ours.
ours=""
for name in "${names[@]}"; do
  case $name in
    features) continue ;;
    verify.md) grep -q 'verify-recipe' "$old/verify.md" 2>/dev/null || continue ;;
  esac
  [ -e "$old/$name" ] && ours=1 && break
done
[ ${#named[@]} -eq 0 ] || ours=1
[ -n "$ours" ] || exit 0

mkdir -p "$new"
moved=()
kept=()
for name in "${names[@]}"; do
  entry="$old/$name"
  [ -e "$entry" ] && [ ! -L "$entry" ] || continue
  if [ -e "$new/$name" ]; then
    kept+=("$name")
    continue
  fi
  if [ -n "$(git -C "$root" ls-files -- "docs/review/$name" | head -1)" ]; then
    git -C "$root" mv -k -- "docs/review/$name" ".delivery-skills/$name" 2>/dev/null
  fi
  # git mv -k leaves what git does not track, and an entry with no tracked file is not its business.
  if [ -e "$entry" ]; then
    if [ -d "$new/$name" ]; then cp -R "$entry/." "$new/$name/" && rm -rf "$entry"; else mv "$entry" "$new/$name"; fi
  fi
  [ -e "$new/$name" ] && moved+=("$name")
done
[ "${#moved[@]}" -gt 0 ] || exit 0

# Only the whole old path: docs/reviews and docs/review-cache are other folders.
rewrite() {
  grep -q 'docs/review' "$1" 2>/dev/null || return 0
  sed -E -i.layer-bak 's#docs/review(/|[^A-Za-z0-9_.-]|\.?$)#.delivery-skills\1#g' "$1" && rm -f "$1.layer-bak"
}
for name in "${moved[@]}"; do
  [ "$name" = ui-audit ] && continue
  while IFS= read -r file; do
    rewrite "$file"
  done < <(grep -rlI 'docs/review' "$new/$name" 2>/dev/null)
done
rewrite "$root/.gitignore"

others=$(ls -A "$old" 2>/dev/null | tr '\n' ' ')
for name in ${kept[@]+"${kept[@]}"}; do others=${others//"$name "/}; done
rmdir "$old" 2>/dev/null

echo "delivery-skills: moved ${#moved[@]} entries from docs/review to .delivery-skills. Read it: git status"
if [ "${#kept[@]}" -gt 0 ]; then
  echo "delivery-skills: left in docs/review, .delivery-skills has the same name: ${kept[*]}. Merge by hand."
fi
[ -z "$others" ] || echo "delivery-skills: left in docs/review, not files of this plugin: ${others% }"
mentions=$(git -C "$root" grep -lI -E 'docs/review(/|[^A-Za-z0-9_.-]|$)' -- . ':!.delivery-skills' ':!docs/review' 2>/dev/null | head -20 | tr '\n' ' ')
[ -z "$mentions" ] || echo "delivery-skills: these files still name docs/review: ${mentions% }"
exit 0
