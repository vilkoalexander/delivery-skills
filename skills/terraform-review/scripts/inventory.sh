#!/usr/bin/env bash
# Live infrastructure inventory for terraform-review: provider pins, lock file,
# backend, modules, every ingress rule with its source, IAM wildcards, secret
# plumbing, lifecycle guards and tracked .tfvars. The project layer says which
# of these are deliberate; this says what is there.
#
# Usage: scripts/inventory.sh [terraform-dir]
#   Finds the first directory with a terraform block under the repo when omitted.
# Reporting script: a grep with no match is a normal outcome, not an error.
set -uo pipefail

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

root=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
source "$(dirname "${BASH_SOURCE[0]}")/../../delivery-pipeline/scripts/lib/scope.sh"

has_tf() { compgen -G "$1/*.tf" > /dev/null; }
tf="${1:-$(scope_of "$root" has_tf)}"
if [ -z "$tf" ]; then
  first=$(grep -rlE '^terraform *\{' --include='*.tf' "$root" 2>/dev/null | grep -v '/\.terraform/' | awk '{ print length($0) "\t" $0 }' | sort -n | head -1 | cut -f2)
  [ -n "$first" ] && tf=$(dirname "$first")
fi
if [ -z "$tf" ] || [ ! -d "$tf" ]; then
  echo "no terraform root found — pass the directory" >&2
  exit 1
fi
tf=$(cd "$tf" && pwd -P)
root=$(cd "$root" && pwd -P)
rel() { sed "s|$root/||"; }

files=$(find "$tf" -name '*.tf' -not -path '*/.terraform/*' | sort)
if [ -z "$files" ]; then
  echo "no .tf files under $tf" >&2
  exit 1
fi
# shellcheck disable=SC2086
set -- $files

echo "=== root: ${tf#"$root"/}"

echo
echo "=== versions"
grep -hE 'required_version' "$@" | sed 's/^ *//' | sort -u | indent
awk '
  /required_providers *\{/ { inp = 1; depth = 1; next }
  inp {
    depth += gsub(/\{/, "{") - gsub(/\}/, "}")
    if (depth <= 0) { inp = 0; next }
    if ($0 ~ /source|version/) { sub(/^[ \t]*/, ""); print }
  }
' "$@" | sort -u | indent | cap
if git -C "$root" ls-files --error-unmatch "${tf#"$root"/}/.terraform.lock.hcl" >/dev/null 2>&1; then
  echo "  lock file: tracked"
else
  echo "  lock file: NOT tracked — provider builds are not reproducible"
fi

echo
echo "=== backend"
awk '/backend "/,/^ *\}/' "$@" | grep -E 'backend|encrypt|use_lockfile|dynamodb_table|bucket|key *=' | sed 's/^ *//' | indent

echo
echo "=== modules"
for d in $(printf '%s\n' "$@" | xargs -n1 dirname | sort -u); do
  res=$(cat "$d"/*.tf | grep -cE '^resource ')
  vars=$(cat "$d"/*.tf | grep -cE '^variable ')
  outs=$(cat "$d"/*.tf | grep -cE '^output ')
  printf '%-40s resources:%-4s vars:%-4s outputs:%s\n' "$(echo "$d" | rel)" "$res" "$vars" "$outs"
done | indent | cap

echo
echo "=== ingress rules (the source matters more than the port)"
awk '
  function out() { if (ing && n != "") printf "%s:%d %s %s-%s from %s\n", FILENAME, at, n, f, t, (src == "" ? "?" : src); ing = 0; src = ""; f = ""; t = "" }
  /^resource "/ {
    n = $2 "." $3; gsub(/"/, "", n); at = FNR; depth = 0; inner = 0
    ing = (n ~ /^aws_vpc_security_group_ingress_rule/); src = ""; f = ""; t = ""
  }
  n ~ /^aws_(security_group|security_group_rule|vpc_security_group_ingress_rule)\./ {
    if (n ~ /^aws_security_group\./ && $0 ~ /^[ \t]*ingress *\{/) { inner = depth + 1; ing = 1; at = FNR }
    if ($0 ~ /type *= *"ingress"/) ing = 1
    if ($0 ~ /from_port/) { f = $0; sub(/.*= */, "", f) }
    if ($0 ~ /to_port/) { t = $0; sub(/.*= */, "", t) }
    if ($0 ~ /cidr_blocks|cidr_ipv4|cidr_ipv6|ipv6_cidr_blocks/) { s = $0; sub(/.*= */, "cidr ", s); src = src s " " }
    if ($0 ~ /source_security_group_id|referenced_security_group_id|security_groups *=/) { s = $0; sub(/.*= */, "sg ", s); src = src s " " }
    if ($0 ~ /prefix_list_id/) { s = $0; sub(/.*= */, "prefix-list ", s); src = src s " " }
    old = depth
    depth += gsub(/\{/, "{") - gsub(/\}/, "}")
    if (inner && depth < inner) { out(); inner = 0 }
    else if (!inner && n !~ /^aws_security_group\./ && old > 0 && depth <= 0) out()
  }
' "$@" | rel | indent | cap

echo
echo "=== world-open lines (0.0.0.0/0, ::/0)"
grep -nE '0\.0\.0\.0/0|::/0' "$@" | rel | indent | cap

echo
echo "=== IAM wildcard resources — check the ACTION, not the wildcard"
grep -nE '(Resource|resources) *= *\[? *"\*"' "$@" | rel | indent | cap

echo
echo "=== identities"
grep -nE 'resource "aws_iam_(role|user|access_key|openid_connect_provider)"|githubusercontent\.com:sub' "$@" | rel | indent | cap

echo
echo "=== secret plumbing"
grep -nE 'resource "(aws_secretsmanager_secret|aws_secretsmanager_secret_version|random_password|aws_ssm_parameter|aws_kms_key)"|valueFrom|manage_master_user_password|SecureString' "$@" | rel | indent | cap

echo
echo "=== lifecycle and destroy guards (removing one changes the blast radius)"
grep -nE 'prevent_destroy|ignore_changes|create_before_destroy|deletion_protection|skip_final_snapshot|force_destroy|moved *\{' "$@" | rel | indent | cap

echo
echo "=== tracked .tfvars (only examples belong here)"
git -C "$root" ls-files '*.tfvars' '*.tfvars.json' '*.auto.tfvars' | indent
