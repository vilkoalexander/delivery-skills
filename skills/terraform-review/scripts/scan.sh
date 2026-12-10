#!/usr/bin/env bash
# Mechanical pre-scan for terraform-review. Accepts a .tf file or a module dir.
# Heuristic — flags, not a verdict. Written for the AWS provider.
#
# terraform validate checks syntax and references, not exposure, identity or
# destroy risk; nothing runs these unless the project has Trivy or Checkov.
#
# Usage: scan.sh <module-dir | file.tf>
# Env:   PUBLIC_PORTS  ports that may take 0.0.0.0/0 ingress, |-separated
#                      (default: 80|443)
set -uo pipefail

target="${1:-}"
if [ -z "$target" ]; then
  echo "usage: scan.sh <module-dir|file.tf>" >&2
  exit 1
fi
if [ -d "$target" ]; then
  list=$(find "$target" -name '*.tf' -not -path '*/.terraform/*' | sort)
elif [ -f "$target" ]; then
  list=$target
else
  echo "not found: $target" >&2
  exit 1
fi
if [ -z "$list" ]; then
  echo "no .tf files under $target" >&2
  exit 1
fi

public_ports="${PUBLIC_PORTS:-80|443}"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Blanks #, // and /* */ comments outside quotes into a copy under $work; keeps the line count.
files=()
while IFS= read -r src; do
  copy="$work/root/$src"
  mkdir -p "$(dirname "$copy")"
  awk '
    {
      out = ""; n = length($0); quote = 0
      for (i = 1; i <= n; i++) {
        c = substr($0, i, 1)
        if (in_block) {
          if (substr($0, i, 2) == "*/") { in_block = 0; i++ }
          continue
        }
        if (quote) { out = out c; if (c == "\\") { i++; out = out substr($0, i, 1) } else if (c == "\"") quote = 0; continue }
        if (c == "\"") { quote = 1; out = out c; continue }
        if (c == "#" || substr($0, i, 2) == "//") break
        if (substr($0, i, 2) == "/*") { in_block = 1; i++; continue }
        out = out c
      }
      print out
    }
  ' "$src" > "$copy"
  files+=("$copy")
done <<< "$list"

found_any=0

# Output paths as the caller passed them, not the stripped copies.
unwork() {
  sed "s|$work/root/||"
}

emit() {
  [ -z "$2" ] && return
  printf '## %s\n%s\n\n' "$1" "$2"
  found_any=1
}

# grep_flag LABEL ERE — file:line: text for every match.
grep_flag() {
  emit "$1" "$(grep -nE "$2" "${files[@]}" /dev/null | unwork)"
}

# grep_redacted LABEL ERE — file:line only: the match is the secret, and this
# output lands in transcripts and scrollback.
grep_redacted() {
  emit "$1" "$(grep -niE "$2" "${files[@]}" /dev/null | cut -d: -f1,2 | sed 's|$|: match redacted|' | unwork)"
}

# ------------------------------------------------------------------ secrets
grep_redacted "Possible hardcoded credential — generate it, keep it in a secret store, inject at runtime" \
  '(password|passwd|secret|token|api_?key|access_?key|private_?key)[a-z_]* *= *"[^"$][^"]{7,}"'
grep_redacted "AWS access key material in HCL" 'AKIA[0-9A-Z]{16}'

# Blocks: variable and output, with the credential-shaped name, sensitive flag and literal default.
blocks=$(awk '
  function report() {
    if (kind == "") return
    cred = name ~ /(password|passwd|secret|token|credential|private_key|api_key|connection_string)/ && name !~ /(_arn|_name|_id|_path|_ttl|_length|_rotation[a-z_]*)$/
    if (kind == "output" && cred && !sens)
      printf "OUT %s:%d: output \"%s\" is not marked sensitive\n", FILENAME, line, name
    if (kind == "variable" && cred && literal)
      printf "DEF %s:%d: variable \"%s\" has a literal default\n", FILENAME, line, name
    else if (kind == "variable" && cred && !sens)
      printf "VAR %s:%d: variable \"%s\" is not marked sensitive\n", FILENAME, line, name
    if (kind == "variable" && world && name ~ /(cidr|allow|ingress|ssh|access|source|whitelist)/)
      printf "OPEN %s:%d: variable \"%s\" defaults to the whole internet\n", FILENAME, line, name
    kind = ""
  }
  /^(variable|output) "/ {
    kind = $1; name = $2; gsub(/"/, "", name); line = FNR
    sens = 0; literal = 0; world = 0; depth = 0
  }
  kind != "" {
    if ($0 ~ /sensitive *= *true/) sens = 1
    if ($0 ~ /default *= *"[^"$]/) literal = 1
    if ($0 ~ /0\.0\.0\.0\/0|::\/0/) world = 1
    depth += gsub(/\{/, "{") - gsub(/\}/, "}")
    if (depth <= 0) report()
  }
' "${files[@]}")
emit "Credential-shaped output without sensitive = true — it prints in plan output and CI logs" "$(grep '^OUT ' <<< "$blocks" | cut -c5- | unwork)"
emit "Credential variable with a literal default — a default is committed" "$(grep '^DEF ' <<< "$blocks" | cut -c5- | unwork)"
emit "Credential variable without sensitive = true" "$(grep '^VAR ' <<< "$blocks" | cut -c5- | unwork)"
emit "Ingress-shaped variable that defaults to 0.0.0.0/0 — fails open when a caller omits it" "$(grep '^OPEN ' <<< "$blocks" | cut -c6- | unwork)"

# A secret-named entry passed as a plain value, not through valueFrom.
envsecret=$(awk '
  /name *= *"[A-Za-z0-9_]*(PASSWORD|SECRET|TOKEN|API_KEY|APIKEY|PRIVATE_KEY|DATABASE_URL|CONNECTION_STRING)[A-Za-z0-9_]*"/ { at = FNR; f = FILENAME; n = $0 }
  /value *=/ && $0 !~ /valueFrom/ && f == FILENAME && FNR - at <= 2 && at > 0 {
    sub(/^.*name *= *"/, "", n); sub(/".*/, "", n)
    printf "%s:%d: %s is passed as a plain value\n", FILENAME, at, n; at = 0
  }
' "${files[@]}")
emit "Secret-named container variable under environment — use secrets with valueFrom" "$(unwork <<< "$envsecret")"

# --------------------------------------------------------- network exposure
# World-open ingress: aws_security_group_rule, aws_vpc_security_group_ingress_rule, and inline ingress blocks.
world=$(awk -v public="^($public_ports)$" '
  function check() {
    if (open && ingress && !(from == to && from ~ public))
      printf "%s:%d: %s %s ingress %s-%s is open to the internet\n", FILENAME, at, rtype, rname, (from == "" ? "all" : from), (to == "" ? "all" : to)
    open = 0; from = ""; to = ""; ingress = 0
  }
  /^resource "/ {
    rtype = $2; gsub(/"/, "", rtype); rname = $3; gsub(/"/, "", rname)
    depth = 0; inner = 0; at = FNR; open = 0; from = ""; to = ""
    ingress = (rtype == "aws_vpc_security_group_ingress_rule")
  }
  rtype ~ /^aws_(security_group|security_group_rule|vpc_security_group_ingress_rule)$/ {
    if (rtype == "aws_security_group" && $0 ~ /^[ \t]*ingress *\{/) { inner = depth + 1; ingress = 1; at = FNR; open = 0; from = ""; to = "" }
    if ($0 ~ /type *= *"ingress"/) ingress = 1
    if ($0 ~ /0\.0\.0\.0\/0|::\/0/) open = 1
    if ($0 ~ /from_port *=/) { from = $0; sub(/.*from_port *= */, "", from); gsub(/[^0-9-]/, "", from) }
    if ($0 ~ /to_port *=/) { to = $0; sub(/.*to_port *= */, "", to); gsub(/[^0-9-]/, "", to) }
    old = depth
    depth += gsub(/\{/, "{") - gsub(/\}/, "}")
    if (inner && depth < inner) { check(); inner = 0 }
    else if (!inner && rtype != "aws_security_group" && old > 0 && depth <= 0) check()
  }
' "${files[@]}")
emit "World-open ingress on a port not in PUBLIC_PORTS ($public_ports)" "$(unwork <<< "$world")"

grep_flag "Data store exposed to the internet" 'publicly_accessible *= *true'
grep_flag "Encryption at rest switched off" '(storage_encrypted|encrypted|at_rest_encryption_enabled) *= *false'
grep_flag "S3 public access opened" '(block_public_acls|block_public_policy|ignore_public_acls|restrict_public_buckets) *= *false|acl *= *"public-read'
pubip=$(awk '
  /^resource "aws_subnet"/ { n = $3; gsub(/"/, "", n) }
  /^resource "/ && $0 !~ /aws_subnet/ { n = "" }
  n != "" && /map_public_ip_on_launch *= *true/ && n !~ /public/ {
    printf "%s:%d: subnet %s hands out public IPs\n", FILENAME, FNR, n
  }
' "${files[@]}")
emit "Public IP on launch in a subnet not named public — confirm it is meant to be reachable" "$(unwork <<< "$pubip")"

# ---------------------------------------------------------------------- IAM
grep_flag "Admin-level IAM grant" '"iam:\*"|AdministratorAccess|"\*:\*"|(Action|actions) *= *\[? *"\*"'

# Per statement: a wildcard resource beside a mutating or service-wide action.
wild=$(awk '
  function check() {
    if (wildres && acts ~ /:(Create|Delete|Put|Update|Attach|Detach|Run|Modify|Terminate|Set|Pass|Start|Stop|Add|Remove|Replace|Associate|Disassociate|Invoke|Publish|Send|Write|Restore|Reboot)|:\*"/)
      printf "%s:%d: mutating action on Resource \"*\"\n", FILENAME, at
    wildres = 0; acts = ""; at = FNR
  }
  FNR == 1 { if (prev != "") { f = FILENAME; FILENAME = prev; check(); FILENAME = f } at = 1; prev = FILENAME }
  /Effect *=|"Effect" *:|statement *\{|Sid *=|"Sid" *:/ { check() }
  /"[a-z0-9-]+:[A-Za-z*]+"/ { acts = acts $0 }
  /(Resource|resources|"Resource") *[=:] *\[? *"\*" *\]?/ { wildres = 1 }
  END { check() }
' "${files[@]}")
emit "IAM wildcard resource on a mutating action — scope it to an ARN" "$(unwork <<< "$wild")"

grep_flag "iam:PassRole — check it is scoped to the roles it must pass" '"iam:PassRole"|"iam:Pass\*"'
grep_flag "Long-lived IAM user or access key — prefer a role assumed through OIDC" 'resource "aws_iam_(user|access_key|user_policy_attachment|user_policy)"'

oidc=$(awk '
  FNR == 1 { if (gh && !sub_) printf "%s: GitHub OIDC trust with no sub condition\n", last; gh = 0; sub_ = 0 }
  { last = FILENAME }
  /token\.actions\.githubusercontent\.com/ { gh = 1 }
  /token\.actions\.githubusercontent\.com:sub/ { sub_ = 1 }
  /"repo:\*/ { printf "%s:%d: trust accepts any repository\n", FILENAME, FNR }
  END { if (gh && !sub_) printf "%s: GitHub OIDC trust with no sub condition\n", last }
' "${files[@]}")
emit "OIDC trust policy does not pin the repository" "$(unwork <<< "$oidc")"

# ------------------------------------------------------------- destroy risk
grep_flag "Deletion protection off or final snapshot skipped — confirm the environment is disposable" \
  'deletion_protection *= *false|skip_final_snapshot *= *true|prevent_destroy *= *false'
grep_flag "force_destroy — say why in a comment" 'force_destroy *= *true'
grep_flag "Provisioner — runs once, untracked in state, diverges silently" 'provisioner "(local|remote)-exec"'

# ------------------------------------------------------------- operability
loggrp=$(awk '
  function check() { if (n != "" && !ret) printf "%s:%d: log group %s has no retention_in_days\n", FILENAME, at, n; n = "" }
  /^resource "aws_cloudwatch_log_group"/ { n = $3; gsub(/"/, "", n); ret = 0; at = FNR; depth = 0 }
  n != "" {
    if ($0 ~ /retention_in_days/) ret = 1
    depth += gsub(/\{/, "{") - gsub(/\}/, "}")
    if (depth <= 0) check()
  }
' "${files[@]}")
emit "Log group without retention — logs bill forever" "$(unwork <<< "$loggrp")"

grep_flag "Literal account id — use data.aws_caller_identity" 'arn:aws[a-z-]*:[a-z0-9-]*:[a-z0-9-]*:[0-9]{12}:|account_id *= *"[0-9]{12}"'

region=$(awk '
  /^[a-z]/ { top = $1 }
  top !~ /^(variable|provider|terraform|locals)$/ && /"(us|eu|ap|sa|ca|me|af|il|mx)-(east|west|central|north|south|northeast|southeast|northwest|southwest)-[0-9]"/ {
    printf "%s:%d: %s\n", FILENAME, FNR, $0
  }
' "${files[@]}")
emit "Region literal in a resource — use a variable or data.aws_region" "$(unwork <<< "$region")"

# ---------------------------------------------------- state and providers
unpinned=$(awk '
  /required_providers *\{/ { inp = 1; depth = 1; next }
  inp {
    depth += gsub(/\{/, "{") - gsub(/\}/, "}")
    if (depth <= 0) { inp = 0; n = ""; next }
    if ($0 ~ /^[ \t]*[a-z0-9_-]+ *= *\{/) { n = $1; has = 0; at = FNR; if ($0 ~ /\}/) { if ($0 !~ /version/) printf "%s:%d: provider %s has no version constraint\n", FILENAME, at, n; n = "" } ; next }
    if ($0 ~ /version/) has = 1
    if ($0 ~ /^[ \t]*\}/ && n != "") { if (!has) printf "%s:%d: provider %s has no version constraint\n", FILENAME, at, n; n = "" }
  }
' "${files[@]}")
emit "Provider without a version constraint — floats to the latest major on the next init" "$(unwork <<< "$unpinned")"

backend=$(awk '
  function check() {
    if (b == "") return
    if (!enc) printf "%s:%d: s3 backend without encrypt = true\n", FILENAME, at
    if (!lock) printf "%s:%d: s3 backend without use_lockfile or dynamodb_table — no state lock\n", FILENAME, at
    b = ""
  }
  /backend "s3"/ { b = "s3"; enc = 0; lock = 0; at = FNR; depth = 0 }
  b != "" {
    if ($0 ~ /encrypt *= *true/) enc = 1
    if ($0 ~ /use_lockfile *= *true|dynamodb_table *=/) lock = 1
    depth += gsub(/\{/, "{") - gsub(/\}/, "}")
    if (depth <= 0) check()
  }
' "${files[@]}")
emit "State backend not encrypted or not locked" "$(unwork <<< "$backend")"

# --------------------------------------------------------------- formatting
if command -v terraform >/dev/null 2>&1; then
  fmt=$(terraform fmt -check -list=true -recursive "$target" 2>/dev/null)
  emit "terraform fmt would rewrite these" "$fmt"
fi

[ "$found_any" -eq 0 ] && echo "clean — no mechanical smells"
exit 0
