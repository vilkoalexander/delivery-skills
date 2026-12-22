#!/usr/bin/env bash
# Sourced by the inventory scripts: which folder of a monorepo the files under
# review belong to. A first-match guess over apps/* picks whichever app sorts
# first, which is rarely the one the change touches.
#
#   REVIEW_FILES   space-separated paths under review, relative to the git root
#
#   scope_of ROOT TEST   the nearest folder at or above a file of REVIEW_FILES,
#                        no higher than ROOT, for which the function TEST
#                        succeeds; the first file that has one wins. Returns 1
#                        when REVIEW_FILES is empty or no file has one.

scope_of() {
  local root=$1 test=$2 path dir
  for path in ${REVIEW_FILES:-}; do
    dir=$root/${path%/*}
    [ "$path" = "${path%/*}" ] && dir=$root
    while [ -n "$dir" ]; do
      if [ -d "$dir" ] && "$test" "$dir"; then
        printf '%s\n' "$dir"
        return 0
      fi
      [ "$dir" = "$root" ] && break
      dir=${dir%/*}
    done
  done
  return 1
}
