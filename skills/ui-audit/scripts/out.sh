#!/usr/bin/env bash
# The directory of one audit: <git root>/.delivery-skills/ui-audit/<name>. Prints its path.
#
#   bash out.sh           the newest audit directory, or one named by today's date when there is none
#   bash out.sh <name>    that directory, made when it is not there
#   bash out.sh --app <app> [<name>]   the same for another app of the project, under .delivery-skills/ui-audit.<app>
#
# Screenshots can show the data of real users, so the directory must not reach a commit by
# accident: when git does not ignore it, the directory of the audits is added to the root .gitignore.
# The human removes that line to keep an audit in the repository.
set -euo pipefail

root=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "OUT: not in a git repository" >&2; exit 2; }
audits=.delivery-skills/ui-audit
if [ "${1:-}" = --app ]; then
  case ${2:-} in
    "" | *[!A-Za-z0-9_-]*) echo "OUT: --app needs a name of [A-Za-z0-9_-]+" >&2; exit 2 ;;
  esac
  audits="$audits.$2"
  shift 2
fi
base="$root/$audits"
name=${1:-}
case $name in
  */* | .*) echo "OUT: the name must be one directory name" >&2; exit 2 ;;
esac
if [ -z "$name" ]; then
  [ ! -d "$base" ] || name=$(ls -1 "$base" | sort | tail -1)
  [ -n "$name" ] || name=$(date +%Y-%m-%d)
fi
mkdir -p "$base/$name"
if ! git -C "$root" check-ignore -q "$base/$name/x"; then
  ignore="$root/.gitignore"
  [ ! -s "$ignore" ] || [ -z "$(tail -c 1 "$ignore")" ] || echo >> "$ignore"
  echo "$audits/" >> "$ignore"
  echo "OUT: added $audits/ to .gitignore" >&2
fi
echo "$base/$name"
