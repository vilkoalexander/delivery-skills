#!/usr/bin/env bash
# The state of the working tree at a point of the run, kept as a git tree. The
# real index is never touched, so nothing is staged and a file git does not
# track yet is in the snapshot like any other.
#
#   snapshot.sh before N [PLAN]      record the tree before chunk N (a rebuild keeps the first record).
#                                    With PLAN, a chunk of a wave: record its files from the plan also
#   snapshot.sh own N PATH...        add paths to the files of chunk N
#   snapshot.sh after N              write chunk-N.diff: what chunk N changed, and nothing of the chunks before it.
#                                    A chunk with files: nothing of the other chunks of its wave. Exit 1 and
#                                    no diff when a changed path is in the files of no chunk of the wave
#   snapshot.sh part N NAME PATH...  write chunk-N-NAME.diff: the same, for these paths only
#   snapshot.sh final                write final.diff: everything the run changed
#   snapshot.sh base N|final         print the tree a diff starts from (the gate takes it as DELIVERY_BASE)
#   snapshot.sh stat N|final         files and lines of that diff, as git --numstat
#
#   WORKSPACE   the directory of the run's files, outside the checkout
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../delivery-pipeline/scripts/lib/changes.sh"
unset DELIVERY_TREE DELIVERY_BASE

die() {
  echo "snapshot: $1" >&2
  exit 2
}

usage() {
  sed -n '2,/^set /{/^set /d;s/^# \{0,1\}//;p;}' "$0" >&2
  exit 2
}

action=${1:-}
which=${2:-}
[ -n "$action" ] || usage
[ -n "${WORKSPACE:-}" ] || die "WORKSPACE is not set: it is the directory of the run's files"
[ "$action" = final ] || [[ $which =~ ^([0-9]+|final)$ ]] || usage
mkdir -p "$WORKSPACE"
workspace=$(cd "$WORKSPACE" && pwd)
plan=""
if [ "$action" = before ] && [ -n "${3:-}" ]; then
  [ -f "$3" ] || die "no plan file: $3"
  plan="$(cd "$(dirname "$3")" && pwd)/$(basename "$3")"
fi
cd "$(git rev-parse --show-toplevel 2> /dev/null)" || die "not in a git checkout"

# A tree no ref points to is removed by git gc; the ref keeps it until the run stops.
keep() {
  printf '%s\n' "$2" > "$workspace/$1.tree"
  git update-ref "refs/delivery-skills/$1" "$2" 2> /dev/null || true
}

tree_of() {
  [ -f "$workspace/$1.tree" ] || die "no record of $1 in $workspace. Run: snapshot.sh before ${1//[^0-9]/}"
  cat "$workspace/$1.tree"
}

files_of() {
  files=()
  local path
  [ -f "$workspace/chunk-$1.paths" ] || return 0
  while IFS= read -r path; do
    [ -z "$path" ] || files+=("$path")
  done < "$workspace/chunk-$1.paths"
}

# The tree NOW with each PATH as it is in BEFORE: the diff from it to NOW holds those paths and no other.
with_paths_of() { # BEFORE NOW PATH...
  local before=$1 now=$2 index tree
  shift 2
  index=$(mktemp)
  rm -f "$index"
  tree=$(
    export GIT_INDEX_FILE=$index GIT_LITERAL_PATHSPECS=1
    git read-tree "$now" \
      && git rm -r -q -f --cached --ignore-unmatch -- "$@" > /dev/null \
      && git ls-tree -r -z "$before" -- "$@" | git update-index -z --index-info \
      && git write-tree
  ) || tree=""
  rm -f "$index" "$index.lock"
  [ -n "$tree" ] || die "cannot build the tree of these paths: $*"
  echo "$tree"
}

base_of() {
  local before now
  if [ "$1" = final ]; then
    if [ -f "$workspace/run-before.tree" ]; then cat "$workspace/run-before.tree"; else changes_base; fi
    return
  fi
  before=$(tree_of "chunk-$1-before") || exit 2
  files_of "$1"
  if [ ${#files[@]} -eq 0 ]; then
    echo "$before"
    return
  fi
  now=$(worktree_tree) || exit 2
  with_paths_of "$before" "$now" "${files[@]}"
}

# The changed paths that the files of no chunk of the wave of chunk N hold. The chunks of a wave have
# files and one before record. After a later chunk started, the wave is over and nothing is named.
outside_of() { # N NOW
  local before record number last=$1 union=() rest
  before=$(tree_of "chunk-$1-before") || exit 2
  for record in "$workspace"/chunk-*.paths; do
    [ -f "$record" ] || continue
    number=${record##*/chunk-}
    number=${number%.paths}
    [ "$(cat "$workspace/chunk-$number-before.tree" 2> /dev/null)" = "$before" ] || continue
    files_of "$number"
    union+=(${files[@]+"${files[@]}"})
    [ "$number" -le "$last" ] || last=$number
  done
  for record in "$workspace"/chunk-*-before.tree; do
    number=${record##*/chunk-}
    number=${number%-before.tree}
    [[ $number =~ ^[0-9]+$ ]] && [ "$number" -gt "$last" ] && return 0
  done
  rest=$(with_paths_of "$before" "$2" "${union[@]}") || exit 2
  git -c core.quotePath=false diff --name-only --no-renames "$before" "$rest"
}

write_diff() { # NAME BASE [PATH...]
  local name=$1 base=$2 now
  shift 2
  now=$(worktree_tree) || exit 2
  keep "$name" "$now"
  git -c core.quotePath=false diff --no-color --no-ext-diff "$base" "$now" -- "$@" > "$workspace/$name.diff"
  echo "$workspace/$name.diff: $(git diff --shortstat "$base" "$now" -- "$@" | sed 's/^ //;s/^$/no change/')"
}

case $action in
  before)
    [ "$which" != final ] || usage
    tree=$(worktree_tree) || exit 2
    [ -f "$workspace/run-before.tree" ] || keep run-before "$tree"
    if [ -f "$workspace/chunk-$which-before.tree" ]; then
      echo "chunk $which already has a before record; it is kept"
    else
      listed=""
      if [ -n "$plan" ]; then
        listed=$(node "$here/waves.mjs" "$plan" files "$which") || exit 2
        [ -n "$listed" ] || die "chunk $which has no files in $plan: build it alone, with no plan here"
        printf '%s\n' "$listed" > "$workspace/chunk-$which.paths"
      fi
      keep "chunk-$which-before" "$tree"
      echo "recorded the tree before chunk $which${listed:+ and its $(printf '%s\n' "$listed" | wc -l | tr -d ' ') files}"
    fi
    ;;
  own)
    [ "$which" != final ] && [ $# -gt 2 ] || usage
    shift 2
    tree_of "chunk-$which-before" > /dev/null || exit 2
    files_of "$which"
    [ ${#files[@]} -gt 0 ] || die "chunk $which has no files record: its diff holds each changed path already"
    printf '%s\n' "${files[@]}" "$@" | awk '!seen[$0]++' > "$workspace/chunk-$which.paths"
    echo "chunk $which has $(wc -l < "$workspace/chunk-$which.paths" | tr -d ' ') paths"
    ;;
  after)
    DELIVERY_TREE=$(worktree_tree) || exit 2
    files_of "$which"
    if [ ${#files[@]} -gt 0 ]; then
      outside=$(outside_of "$which" "$DELIVERY_TREE") || exit 2
      if [ -n "$outside" ]; then
        printf '%s\n' "$outside" | sed 's/^/outside: /'
        echo "snapshot: a changed path is in the files of no chunk of this wave. Give it to the chunk that wrote it: snapshot.sh own N <path>" >&2
        exit 1
      fi
    fi
    base=$(base_of "$which") || exit 2
    write_diff "chunk-$which" "$base"
    ;;
  part)
    name=${3:-}
    [[ $name =~ ^[a-z0-9-]+$ ]] && [ $# -gt 3 ] || usage
    shift 3
    base=$(base_of "$which") || exit 2
    write_diff "chunk-$which-$name" "$base" "$@"
    ;;
  final) write_diff final "$(base_of final)" ;;
  base) base_of "$which" ;;
  stat)
    base=$(base_of "$which") || exit 2
    now=$(worktree_tree) || exit 2
    git -c core.quotePath=false diff --numstat --no-renames "$base" "$now"
    ;;
  *) usage ;;
esac
