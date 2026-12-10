#!/usr/bin/env bash
# Mechanical pre-scan for nestjs-service-review. Catches the deterministic
# smells so the review spends judgement on the rest. Heuristic — flags, not a
# verdict.
#
# Everything here is invisible to a non-type-aware ESLint setup: no
# no-floating-promises, no no-console, nothing that understands tenant scoping.
#
# The file is parsed with ast-grep and the rules in rules/ when ast-grep is on
# PATH; otherwise line patterns are used and the second line says so.
#
# Usage: scan.sh <path/to/thing.service.ts>
# Env:   TENANT_FIELD   tenant key (default: tenantId; "" = skip scoping checks)
#        EXEMPT_MODELS  Prisma model accessors deliberately unscoped, |-separated,
#                       in client-property case (user|tenant|apiToken)
#        AUTHZ          regex for a route-level authorization decorator
#                       (default: @UseGuards|@Roles|@Permissions|@Public|...;
#                       "" = skip the write-route check)
#        AST_GREP       ast-grep binary to use
#        SCAN_TEXT_ONLY=1  use the line patterns even with ast-grep
set -uo pipefail

file="${1:-}"
if [ -z "$file" ]; then
  echo "usage: scan.sh <file.ts>" >&2
  exit 1
fi
if [ ! -f "$file" ]; then
  echo "not found: $file" >&2
  exit 1
fi

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

tenant="${TENANT_FIELD-tenantId}"
exempt_models="${EXEMPT_MODELS:-__none__}"

# The tenant key and exempt models are settings, so the rules run from a filled-in copy.
. "$here/../../delivery-pipeline/scripts/ast-scan.sh"
ast_scan "$file" "$(ast_rules "$here" "$work/rules-filled" __TENANT__="$tenant" __EXEMPT__="$exempt_models")" "$work"

echo "scanning: $(basename "$file")"
echo "$mode_line"
echo

found_any=0

# flag LABEL LINES — prints a finding with the lines that caused it
flag() {
  printf '## %s\n%s\n\n' "$1" "$2"
  found_any=1
}

# report LABEL REGEX — flags every line of the file that matches
report() {
  local matches
  matches=$(grep -nE "$2" "$file")
  [ -n "$matches" ] && flag "$1" "$matches"
}

# check LABEL RULE REGEX — the ast-grep rule, or the line pattern
check() {
  local hits
  if [ "$mode" = ast ]; then
    hits=$(rule_text "$2")
    [ -n "$hits" ] && flag "$1" "$hits"
  else
    report "$1" "$3"
  fi
}

# --- inside a $transaction callback -----------------------------------------
# Follows the braces from each $transaction( and prints what must not be inside.
misuse_inside_transactions() {
  awk '
    in_transaction {
      if ($0 ~ /this\.prisma\./)
        printf "%d: %s  <- outer client inside tx\n", NR, $0
      if ($0 ~ /fetch\(|axios\.|https?\.request|httpService|\.publish\(|\.emit\(/)
        printf "%d: %s  <- network/queue call inside tx\n", NR, $0
      depth += gsub(/\{/, "{") - gsub(/\}/, "}")
      if (depth <= 0) in_transaction = 0
      next
    }
    /\$transaction\(/ {
      in_transaction = 1
      depth = gsub(/\{/, "{") - gsub(/\}/, "}")
    }
  ' "$file"
}
if [ "$mode" = ast ]; then
  in_transaction=$({
    rule_hits tx-outer-client "<- outer client inside tx"
    rule_hits tx-network "<- network/queue call inside tx"
  } | sort -n -s)
else
  in_transaction=$(misuse_inside_transactions)
fi
[ -n "$in_transaction" ] && flag "Inside a \$transaction callback — use tx, and no network calls" "$in_transaction"

# --- tenant scoping ----------------------------------------------------------
# prisma_calls_without METHODS WORD AFTER BEFORE [EXEMPT]
# Prints each Prisma call to one of METHODS (an ERE alternation) with no line matching WORD
# among the AFTER lines from the call on, or the BEFORE lines ahead of it.
# Calls on a model in EXEMPT (an ERE alternation) are left out.
prisma_calls_without() {
  awk -v methods="$1" -v word="$2" -v after="$3" -v before="$4" -v exempt="${5:-__none__}" '
    { lines[NR] = $0 }
    END {
      client = "(this\\.prisma|prisma|tx)\\."
      for (i = 1; i <= NR; i++) {
        if (lines[i] !~ (client "[a-zA-Z]+\\.(" methods ")\\(")) continue
        if (lines[i] ~ (client "(" exempt ")\\.")) continue
        found = 0
        for (j = i - before; j <= i + after && j <= NR; j++)
          if (j > 0 && lines[j] ~ word) found = 1
        if (!found) printf "%d: %s\n", i, lines[i]
      }
    }
  ' "$file"
}

# In ast mode a call counts only what its own arguments hold.
near="within 15 lines"
tenant_near="within 20 lines before or 15 after"
if [ "$mode" = ast ]; then near="in the call's arguments"; tenant_near=$near; fi

if [ -n "$tenant" ]; then
  reads_and_writes='findFirst|findMany|findUnique|updateMany|deleteMany|update|delete|count|aggregate|groupBy'
  if [ "$mode" = ast ]; then
    unscoped=$(rule_text unscoped-call ': ')
    unscoped_unique=$(rule_text unscoped-unique ': ')
  else
    unscoped=$(prisma_calls_without "$reads_and_writes" "$tenant" 15 20 "$exempt_models")
    unscoped_unique=$(prisma_calls_without 'findUnique' "$tenant" 5 0 "$exempt_models")
  fi
  [ -n "$unscoped" ] && flag "Prisma call with no $tenant $tenant_near — verify the model is genuinely non-tenant" "$unscoped"

  [ -n "$unscoped_unique" ] && flag "findUnique with no $tenant — add it to the where (Prisma 5+ takes it next to the unique field); before 5 use a compound unique or findFirst" "$unscoped_unique"
fi

if [ "$mode" = ast ]; then
  unbounded=$(rule_text unbounded-find-many ': ')
else
  unbounded=$(prisma_calls_without 'findMany' 'take:' 15 0)
fi
[ -n "$unbounded" ] && flag "findMany with no take $near — unbounded query" "$unbounded"

# --- async correctness (no type-aware lint) ----------------------------------
if [ "$mode" = ast ]; then
  floating=$(rule_text floating-prisma)
else
  floating=$(grep -nE '^[[:space:]]*(this\.prisma|tx)\.[a-zA-Z]+\.' "$file" | grep -vE 'await|return|=' || true)
fi
[ -n "$floating" ] && flag "Prisma call that is neither awaited, returned, nor assigned" "$floating"
check "async onModuleInit / onApplicationBootstrap — a rejected promise there is unhandled" async-lifecycle \
  'async (onModuleInit|onApplicationBootstrap)\('

# --- money / ledger ----------------------------------------------------------
check "Float arithmetic near money — amounts are integer minor units" float-money \
  'parseFloat|toFixed|Math\.round\(.*(Minor|Cents|amount)|/ *100|\* *100'

# Prints each line typing a money-named field as number when the name lacks Minor or Cents.
money_typed_as_plain_number() {
  awk '
    {
      rest = $0
      while (match(rest, /(amount|price|total|balance|fee|cost)[A-Za-z]*[[:space:]]*:[[:space:]]*number/)) {
        field = substr(rest, RSTART, RLENGTH)
        if (field !~ /(Minor|Cents)/) printf "%d: %s\n", NR, $0
        rest = substr(rest, RSTART + RLENGTH)
      }
    }
  ' "$file"
}
if [ "$mode" = ast ]; then
  plain_money=$(rule_text money-plain-number ': ')
else
  plain_money=$(money_typed_as_plain_number)
fi
[ -n "$plain_money" ] && flag "A money-ish field typed as plain number without a minor-unit suffix" "$plain_money"

# --- errors ------------------------------------------------------------------
check "Exception thrown with a literal string — user-facing messages go through the project's i18n / messages constant" literal-exception \
  'throw new [A-Za-z]*Exception\([[:space:]]*['"'"'\"`]'
check "Prisma error code literal — use a named constant" prisma-code-literal \
  "'P2[0-9]{3}'"

# --- hygiene -----------------------------------------------------------------
check "console.* — no no-console rule here, nothing else catches it" console \
  'console\.(log|warn|debug|info|error)'
check "process.env read — configuration should be injected" process-env \
  'process\.env'
check "any / as any — type it or use unknown + guard" any-type \
  ':[[:space:]]*any\b|as any\b'
check "Non-null assertion — handle the null instead" non-null \
  '[]A-Za-z0-9_)]!(\.|\[)'
check "\$use — Prisma middleware is deprecated on 5+; use \$extends" prisma-use \
  '\$use\('

# --- controllers -------------------------------------------------------------
if [[ $file == *.controller.ts ]]; then
  check "Prisma access in a controller — belongs in the service" prisma-access 'prisma\.'
  check "Route id param without a Parse*Pipe" id-param-without-pipe "@Param\('[a-zA-Z]*[iI]d'\)[[:space:]]*[a-zA-Z]+:"
  check "req.* read directly — use the project's param decorator" raw-request '@Req\(\)|req\.(user|tenant|org)'
fi

# A write route bare beside guarded siblings is open or dead. Judged against the
# file's own routes, so a project that relies on a global guard sees nothing.
authz="${AUTHZ-@(UseGuards|Roles|Permissions?|RequirePermissions?|Public|Authorize|CheckPolicies|Auth)\(}"
if [[ $file == *.controller.ts ]] && [ -n "$authz" ]; then
  bare=$(AUTHZ_RE="$authz" awk '
    BEGIN { authz = ENVIRON["AUTHZ_RE"] }
    { L[NR] = $0 }
    END {
      for (i = 1; i <= NR; i++) {
        if (L[i] !~ /^[[:space:]]*@(Get|Post|Patch|Put|Delete)\(/) continue
        found = 0
        for (j = i - 3; j <= i + 3; j++) if (j > 0 && L[j] ~ authz) found = 1
        if (found) guarded++
        else if (L[i] ~ /@(Post|Patch|Put|Delete)\(/) bare = bare sprintf("%d: %s\n", i, L[i])
      }
      if (guarded) printf "%s", bare
    }
  ' "$file")
  [ -n "$bare" ] && flag "Write route with no authorization decorator while its siblings have one — open, or refused by the guard" "$bare"
fi

# --- ForbiddenException in a service ----------------------------------------
if [[ $file == *.service.ts ]]; then
  if [ "$mode" = ast ]; then
    forbidden=$(rule_text forbidden-exception)
  else
    forbidden=$(grep -nE 'throw new ForbiddenException' "$file" || true)
  fi
  [ -n "$forbidden" ] && flag "ForbiddenException in a service — confirm each is an authorization failure, not a cross-tenant miss (which must be 404)" "$forbidden"
fi

# --- spec coverage -----------------------------------------------------------
unit=$(basename "$file" .ts)
dir=$(dirname "$file")
if [[ $file == *.service.ts || $file == *.controller.ts ]]; then
  if [ ! -f "$dir/$unit.spec.ts" ] && [ ! -f "$dir/__tests__/$unit.spec.ts" ]; then
    flag "No spec for this unit" "  expected $dir/$unit.spec.ts or $dir/__tests__/$unit.spec.ts"
  fi
fi

[ "$found_any" -eq 0 ] && echo "clean — no mechanical smells"
exit 0
