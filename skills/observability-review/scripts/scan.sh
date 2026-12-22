#!/usr/bin/env bash
# Mechanical pre-scan for observability-review. Catches the deterministic
# smells so the review spends judgement on whether the path is debuggable.
# Heuristic — flags, not a verdict.
#
# Nothing in lint knows whether a catch logs, whether a log carries the
# request id, or whether a secret is in a log field. This does, roughly.
#
# The file is parsed with ast-grep and the rules in rules/ when ast-grep is on
# PATH; otherwise line patterns are used and the second line says so.
#
# Usage: scan.sh <path/to/thing.service.ts>
# Env:   LOG_CALL   regex for the project's log call (default: matches
#                   logger.<level>( / log.<level>( / this.logger.<level>()
#        SECRETS    extra |-separated field names that must never be logged
#        AST_GREP   ast-grep binary to use
#        SCAN_TEXT_ONLY=1  use the line patterns even with ast-grep
set -uo pipefail

file="${1:-}"
if [ -z "$file" ]; then
  echo "usage: scan.sh <backend file>" >&2
  exit 1
fi
if [ ! -f "$file" ]; then
  echo "not found: $file" >&2
  exit 1
fi

log_call="${LOG_CALL:-(this\.)?(logger|log)\.(fatal|error|warn|info|debug|trace|log|verbose)\(}"
error_call='(this\.)?(logger|log)\.error\('
secret_names="password|passwd|secret|token|apiKey|api_key|authorization|cookie|set-cookie|ssn|cardNumber|card_number|cvv|pan|privateKey|private_key${SECRETS:+|$SECRETS}"
tenant_names='tenantId|tenant_id|organizationId|orgId|workspaceId'
if [ -n "${LOG_CALL:-}" ]; then
  log_function=${LOG_CALL%\\(}
  log_function="(?:$log_function)\$"
else
  log_function='^(this\s*\.\s*)?(logger|log)\s*\.\s*(fatal|error|warn|info|debug|trace|log|verbose)$'
fi

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The log call and secret names are settings, so the rules run from a filled-in copy.
. "$here/../../delivery-pipeline/scripts/ast-scan.sh"
ast_scan "$file" "$(ast_rules "$here" "$work/rules-filled" __LOG_FN__="$log_function" __SECRETS__="$secret_names")" "$work"

echo "scanning: $(basename "$file")"
echo "$mode_line"
echo

found_any=0

# flag LABEL [LINES] — prints a finding, with the lines that caused it when there are any
flag() {
  printf '## %s\n' "$1"
  [ -n "${2:-}" ] && printf '%s\n' "$2"
  printf '\n'
  found_any=1
}

# report LABEL REGEX — flags every line of the file that matches
report() {
  local matches
  matches=$(grep -nE "$2" "$file")
  [ -n "$matches" ] && flag "$1" "$matches"
}

has() {
  grep -qE "$1" "$file"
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

# has_code RULE REGEX — true when the rule hit, or a line matches the pattern
has_code() {
  if [ "$mode" = ast ]; then
    [ -n "$(rule_lines "$1")" ]
  else
    has "$2"
  fi
}

# --- the logger ---------------------------------------------------------------
check "console.* — bypasses level, redaction and request id" console \
  'console\.(log|error|warn|info|debug|trace)\('

has_risky_path='catch|await .*\.(post|get|put|patch|delete|send|publish|add|emit|request)\('
declares_logger='new Logger\(|private (readonly )?(logger|log)\b|@InjectPinoLogger|PinoLogger'
if has_code risky-path "$has_risky_path" && ! has_code log-call "$log_call" && ! has "$declares_logger"; then
  flag "No logger in a file with catch blocks or external calls"
fi

check "Logger without class context — new Logger() with no name" logger-without-context \
  'new Logger\(\)'
check "String interpolation in a log call — fields cannot be filtered" log-interpolation \
  "${log_call}[^)]*\\\$\\{"
check "JSON.stringify in a log call — whole object, whatever is in it" log-stringify \
  "${log_call}[^)]*JSON\\.stringify"

# --- secrets ------------------------------------------------------------------
check "Possible secret in a log call" log-secret \
  "($log_call|console\\.[a-z]+\\()[^)]*\\b($secret_names)\\b"
check "Request headers or full body in a log call" log-request-data \
  "${log_call}[^)]*(req\\.headers|request\\.headers|req\\.body|request\\.body|headers\\[)"

# --- error paths --------------------------------------------------------------
# Follows the braces of each catch block and prints the ones that neither log nor pass the error on.
silent_catches() {
  LOG_CALL_REGEX=$log_call awk '
    BEGIN { log_call = ENVIRON["LOG_CALL_REGEX"] }
    /catch[[:space:]]*(\([^)]*\))?[[:space:]]*\{/ {
      start = NR
      depth = 0
      body = ""
      in_catch = 1
    }
    in_catch {
      body = body "\n" $0
      depth += gsub(/\{/, "{") - gsub(/\}/, "}")
      if (depth <= 0 && NR > start) {
        passes_on = (body ~ /throw|rethrow|next\(|reject\(|captureException|Sentry/)
        if (body !~ log_call && !passes_on) printf "%d: catch block with no log and no throw\n", start
        in_catch = 0
      }
    }
  ' "$file"
}
if [ "$mode" = ast ]; then
  silent=$(rule_lines silent-catch | sed 's/$/: catch block with no log and no throw/')
else
  silent=$(silent_catches)
fi
[ -n "$silent" ] && flag "Silent catch — swallowed error" "$silent"

check "Promise .catch that returns a fallback — the failure reads as empty data" promise-catch-swallow \
  "\\.catch\\([[:space:]]*(\\([^)]*\\)|[A-Za-z_\$][A-Za-z0-9_\$]*)?[[:space:]]*=>[[:space:]]*(\\[\\]|\\{[[:space:]]*\\}|null|undefined|false|0|''|\"\")[[:space:]]*\\)"

# Prints each catch block that throws a new error without naming the caught one.
lost_causes() {
  awk '
    function close_block() {
      if (body ~ /throw[[:space:]]+new[[:space:]]/ && (name == "" || body !~ ("(^|[^A-Za-z0-9_$])" name "([^A-Za-z0-9_$]|$)"))) printf "%d\n", start
      in_catch = 0
    }
    {
      line = $0
      if (!in_catch && match(line, /catch[[:space:]]*(\([^)]*\))?[[:space:]]*\{/)) {
        start = NR
        name = ""
        head = substr(line, RSTART, RLENGTH)
        if (match(head, /\([[:space:]]*[A-Za-z_$][A-Za-z0-9_$]*/)) {
          name = substr(head, RSTART + 1, RLENGTH - 1)
          gsub(/[[:space:]]/, "", name)
        }
        line = substr(line, index(line, head) + length(head) - 1)
        depth = 0
        body = ""
        in_catch = 1
      }
      if (in_catch) {
        body = body "\n" line
        depth += gsub(/\{/, "{", line) - gsub(/\}/, "}", line)
        if (depth <= 0) close_block()
      }
    }
  ' "$file"
}
if [ "$mode" = ast ]; then
  lost=$(rule_lines lost-cause)
else
  lost=$(lost_causes)
fi
[ -n "$lost" ] && flag "New error thrown from a catch without the caught one — stack and cause lost" "$(printf '%s\n' "$lost" | sed 's/$/: throw new … without { cause }/')"

check "logger.error with a string only — no error object, no stack" error-string-only \
  "${error_call}[[:space:]]*(\`[^\`]*\`|'[^']*'|\"[^\"]*\")[[:space:]]*\\)"
check "Error-level log next to a rethrow — check the boundary does not log it again" error-log-rethrow \
  "$error_call.*;[[:space:]]*throw|throw .*(logger|log)\\.error"

# --- external calls -----------------------------------------------------------
check "Outbound HTTP / SDK call — needs an outcome log or span with the remote id" outbound-call \
  '(^|[^.A-Za-z0-9_$])(fetch|axios|got)\(|\b(axios|got|httpService|this\.http)\.(get|post|put|patch|delete|request)\(|\.(send|publish|sendMessage)\(|[qQ]ueue\.add\('
check "Timer or cron entry — start/end counts?" timer-entry \
  '@Cron\(|@Interval\(|@Process\(|@Processor\(|@OnQueueActive|@EventPattern\(|@MessagePattern\('

# --- correlation --------------------------------------------------------------
correlation_names='reqId|requestId|correlationId|traceId|trace_id|request_id|ClsService|AsyncLocalStorage|cls\.get'
if has_code log-call "$log_call" && ! has_code correlation "$correlation_names"; then
  flag "Log calls present, no correlation id reference in the file — verify the logger adds it automatically"
fi
if has_code log-call "$log_call" && has_code tenant-mention "$tenant_names" && ! has_code tenant-log "${log_call}[^)]*($tenant_names)"; then
  flag "Tenant-scoped file whose log calls never carry the tenant id"
fi

# --- volume -------------------------------------------------------------------
# Prints info-level log calls within 12 lines of a loop opening.
info_logs_in_loops() {
  LOG_CALL_REGEX=$log_call awk '
    BEGIN { log_call = ENVIRON["LOG_CALL_REGEX"] }
    /^[[:space:]]*(for|while)[[:space:]]*\(|\.(forEach|map)\(/ { loop_line = NR }
    $0 ~ log_call && $0 ~ /\.(info|log)\(/ && loop_line && NR - loop_line <= 12 {
      printf "%d: info-level log inside a loop (opened line %d)\n", NR, loop_line
    }
  ' "$file"
}
# Names the nearest loop that opens above the log line.
info_logs_in_loops_ast() {
  local n loop_line
  rule_lines info-log-in-loop | while read -r n; do
    loop_line=$(rule_lines loop | awk -v n="$n" '$1 <= n { line = $1 } END { print line }')
    printf '%s: info-level log inside a loop (opened line %s)\n' "$n" "$loop_line"
  done
}
if [ "$mode" = ast ]; then
  in_loops=$(info_logs_in_loops_ast)
else
  in_loops=$(info_logs_in_loops)
fi
[ -n "$in_loops" ] && flag "Per-item info log in a loop — debug, or one summary line" "$in_loops"

# --- money / delete / auth without a log --------------------------------------
sensitive_path='\.(delete|deleteMany|softDelete|remove)\(|refund|charge|payout|transfer|capture\(|canActivate|authorize|permission'
if has "$sensitive_path" && ! has_code log-call "$log_call"; then
  flag "Deletion, money or auth path with no log line in the file"
fi

[ "$found_any" -eq 0 ] && echo "clean — no mechanical smells"
exit 0
