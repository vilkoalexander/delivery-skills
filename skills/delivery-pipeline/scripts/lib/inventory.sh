# shellcheck shell=bash
# Sourced by the inventory.sh scripts: the bounded output they share.
#
#   INVENTORY_LIMIT   lines per section (default 40)
#
#   cap               stdin, cut at the limit; the overflow is reported as a count
#   indent            stdin, two spaces deeper
#   or_none           stdin, or "  none" when it is empty
#   git_root          the top of the git repository, else the current directory
#   enter_root [DIR]  sets root to DIR, else git_root, moves there and prints it; exits 1 when it is no directory

limit="${INVENTORY_LIMIT:-40}"

cap() {
  awk -v limit="$limit" '
    NR <= limit { print; next }
    END { if (NR > limit) printf "  … +%d more lines (raise INVENTORY_LIMIT=%d to see them)\n", NR - limit, limit }
  '
}

indent() {
  sed 's/^/  /'
}

or_none() {
  awk '{ print; seen = 1 } END { if (!seen) print "  none" }'
}

git_root() {
  git rev-parse --show-toplevel 2>/dev/null || pwd
}

enter_root() {
  root="${1:-$(git_root)}"
  if [ ! -d "$root" ]; then
    echo "root not found: $root" >&2
    exit 1
  fi
  cd "$root" || exit 1
  echo "root: $root"
}
