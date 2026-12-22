#!/usr/bin/env bash
# Mechanical pre-scan for spring-service-review. Catches the deterministic
# smells so the review spends judgement on the rest. Heuristic — flags, not a
# verdict.
#
# javac and most Checkstyle setups see none of this: a proxy that never runs,
# a handler nobody authorized, a remote call that holds a database connection.
#
# The class is parsed with ast-grep and the rules in rules/ when ast-grep is on
# PATH; otherwise line patterns are used and the second line says so.
#
# Usage: scan.sh <path/to/Thing.java>
# Env:   AUTHZ        ERE for the annotations that authorize a handler
#                     (default: @PreAuthorize|@PostAuthorize|@Secured|@RolesAllowed|@PermitAll;
#                     "" = skip the check, for a project that authorizes by URL)
#        REMOTE_CALL  ERE for calls that leave the process (HTTP, object store, bot, mail)
#        AST_GREP     ast-grep binary to use
#        SCAN_TEXT_ONLY=1  use the line patterns even with ast-grep
set -uo pipefail

file="${1:-}"
if [ -z "$file" ]; then
  echo "usage: scan.sh <File.java>" >&2
  exit 1
fi
if [ ! -f "$file" ]; then
  echo "not found: $file" >&2
  exit 1
fi

authz="${AUTHZ-@PreAuthorize|@PostAuthorize|@Secured|@RolesAllowed|@PermitAll}"
remote_call="${REMOTE_CALL:-[hH]ttpClient|newCall\(|[rR]estTemplate|[rR]estClient|[wW]ebClient|[fF]eignClient|[mM]inioClient|[sS]3Client|\.putObject\(|\.getObject\(|[tT]elegram|[mM]ailSender|\.exchange\(|\.retrieve\(}"
proxied='@Transactional|@Async|@Cacheable|@CacheEvict|@CachePut|@Retryable|@PreAuthorize|@PostAuthorize'
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# AUTHZ comes from the project, so its rule is written for each run.
yaml_quote() { local q="'"; printf "'%s'" "${1//$q/$q$q}"; }
mkdir -p "$work/rules"
printf 'ruleDirs: [%s, rules]\n' "$(yaml_quote "$here/rules")" > "$work/sgconfig.yml"
if [ -n "$authz" ]; then
  cat > "$work/rules/handler-without-authz.yml" <<YAML
id: handler-without-authz
language: Java
severity: info
utils:
  authz:
    any: [{ kind: annotation }, { kind: marker_annotation }]
    regex: $(yaml_quote "$authz")
rule:
  kind: identifier
  inside:
    kind: method_declaration
    field: name
    inside: { kind: class_body }
    all:
      - has:
          kind: modifiers
          has:
            any: [{ kind: annotation }, { kind: marker_annotation }]
            has: { field: name, regex: '(^|\.)(Get|Post|Put|Patch|Delete|Request)Mapping\$' }
      - not: { has: { kind: modifiers, has: { matches: authz } } }
      - not:
          inside:
            stopBy: end
            kind: class_declaration
            has: { kind: modifiers, has: { matches: authz } }
YAML
fi

. "$here/../../delivery-pipeline/scripts/ast-scan.sh"
ast_scan "$file" "$work/sgconfig.yml" "$work"

found_any=0

# flag LABEL LINES — prints a finding with the lines that caused it
flag() {
  printf '## %s\n%s\n\n' "$1" "$2"
  found_any=1
}

# report LABEL REGEX — flags every line of the file that matches
report() {
  local matches
  matches=$(grep -nE -- "$2" "$file")
  [ -n "$matches" ] && flag "$1" "$matches"
}

# report_code LABEL REGEX — like report, but text inside string literals does not count
report_code() {
  local matches
  matches=$(REGEX=$2 awk '
    {
      code = $0
      gsub(/"([^"\\]|\\.)*"/, "\"\"", code)
      if (code ~ ENVIRON["REGEX"]) printf "%d:%s\n", NR, $0
    }
  ' "$file")
  [ -n "$matches" ] && flag "$1" "$matches"
}

has() {
  grep -qE -- "$1" "$file"
}

# code_hits RULE REGEX — "LINE: text" for each hit line whose code, without strings and // comments, matches
code_hits() {
  HIT="$(rule_lines "$1")" REGEX=$2 awk '
    BEGIN { n = split(ENVIRON["HIT"], hit, "\n"); for (i = 1; i <= n; i++) wanted[hit[i]] = 1 }
    wanted[NR] {
      code = $0
      gsub(/"([^"\\]|\\.)*"/, "\"\"", code)
      sub(/\/\/.*/, "", code)
      if (code ~ ENVIRON["REGEX"]) printf "%d: %s\n", NR, $0
    }
  ' "$file"
}

# Prints one row per annotated class, field or method:
#   LINE <tab> ANNOTATIONS <tab> DECLARATION
# A declaration that wraps is joined up to its "{" or ";".
annotated_declarations() {
  awk '
    function parens(text) { return gsub(/\(/, "(", text) - gsub(/\)/, ")", text) }
    function trimmed(text) { gsub(/^[[:space:]]+|[[:space:]]+$/, "", text); return text }
    {
      line = trimmed($0)
      if (declaration != "") {
        declaration = declaration " " line
      } else if (annotations != "" && depth > 0) {
        annotations = annotations " " line
        depth += parens(line)
        next
      } else if (line ~ /^@[A-Za-z]/ && line !~ /^@interface/) {
        annotations = annotations " " line
        depth = parens(line)
        next
      } else if (annotations == "" || line == "" || line ~ /^(\/\/|\/\*|\*)/) {
        next
      } else {
        declaration = line
        declared_at = NR
      }
      if (declaration ~ /[{;]/) {
        printf "%d\t%s\t%s\n", declared_at, trimmed(annotations), declaration
        annotations = ""
        declaration = ""
      }
    }
  ' "$file"
}

# bodies_of ANNOTATION — prints "LINE: text" for every line inside a method
# whose annotations match ANNOTATION (an ERE).
bodies_of() {
  ANNOTATION=$1 awk '
    function braces(text) { return gsub(/\{/, "{", text) - gsub(/\}/, "}", text) }
    in_body {
      depth += braces($0)
      if (depth <= 0) { in_body = 0; next }
      printf "%d: %s\n", NR, $0
      next
    }
    /^[[:space:]]*@[A-Za-z]/ {
      if ($0 ~ ENVIRON["ANNOTATION"]) wanted = 1
      annotated = 1
      next
    }
    annotated && /\{[[:space:]]*$/ {
      if (wanted && $0 !~ /(class|interface|enum|record) /) { in_body = 1; depth = braces($0) }
      annotated = 0
      wanted = 0
      next
    }
    annotated && /;[[:space:]]*$/ { annotated = 0; wanted = 0 }
  ' "$file"
}

# rows_where ANNOTATIONS_MATCH [ANNOTATIONS_LACK] — rows of $declarations, as "LINE: declaration"
rows_where() {
  printf '%s\n' "$declarations" | MATCH=$1 LACK=${2:-} awk -F'\t' '
    $2 ~ ENVIRON["MATCH"] && (ENVIRON["LACK"] == "" || $2 !~ ENVIRON["LACK"]) { printf "%s: %s\n", $1, $3 }
  '
}

is_method() {
  grep -E '\(' | grep -vE '^[0-9]+: .*\b(class|interface|enum|record) '
}

declarations=$(annotated_declarations)

is_test=0
case "$file" in
  */src/test/*|*/testFixtures/*|*Test.java|*Tests.java|*IT.java) is_test=1 ;;
esac
is_controller=0
has '^@(Rest)?Controller' && is_controller=1
is_bean=0
has '^@(Service|Component|RestController|Controller|Repository|Configuration)' && is_bean=1
is_interface=0
has '^public interface ' && is_interface=1

echo "scanning: $(basename "$file")"
echo "$mode_line"
echo

# --- wrong platform ----------------------------------------------------------
report "javax.* import — Spring Boot 3 is jakarta.*; this class does not load" \
  '^import javax\.(persistence|validation|servlet|transaction|ws|mail)\.|^import javax\.annotation\.(PostConstruct|PreDestroy|Resource|security)'
report "Removed Spring Security API — use a SecurityFilterChain bean and requestMatchers" \
  'WebSecurityConfigurerAdapter|\.antMatchers\(|\.mvcMatchers\(|\.authorizeRequests\('

if [ "$is_test" = 0 ]; then
  # --- proxies that never run ------------------------------------------------
  if [ "$is_interface" = 0 ]; then
    if [ "$mode" = ast ]; then
      non_public=$(rule_text proxied-not-public ': ' trim)
      final_or_static=$(rule_text proxied-static-final ': ' trim)
    else
      non_public=$(rows_where "$proxied" | is_method | grep -vE '^[0-9]+: public ' || true)
      final_or_static=$(rows_where "$proxied" | is_method | grep -E '^[0-9]+: (public )?(static|final) ' || true)
    fi
    [ -n "$non_public" ] && flag "Proxied annotation on a method that is not public — a private method is never intercepted; a protected or package-private one only by a class-based proxy" "$non_public"

    [ -n "$final_or_static" ] && flag "Proxied annotation on a static or final method — it cannot be intercepted" "$final_or_static"
  fi

  # Calls to a proxied method of this class from inside the class go around the proxy.
  self_invocations() {
    local row line name
    while IFS=$'\t' read -r line _ declaration; do
      name=$(printf '%s' "$declaration" | sed -nE 's/^[^(]*[[:space:]]([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*\(.*/\1/p')
      [ -n "$name" ] || continue
      CALL="(^|[^.A-Za-z0-9_])$name\(|this\.$name\(" awk '
        {
          code = $0
          gsub(/"([^"\\]|\\.)*"/, "\"\"", code)
          if (code ~ ENVIRON["CALL"]) printf "%d:%s\n", NR, $0
        }
      ' "$file" \
        | grep -vE "^$line:" \
        | grep -vE "^[0-9]+:[[:space:]]*(public|protected|private)[^=]*[[:space:]]$name\(" \
        | sed "s/\$/  <- $name is proxied/"
    done < <(printf '%s\n' "$declarations" | PROXIED=$proxied awk -F'\t' '$2 ~ ENVIRON["PROXIED"] && $3 ~ /\(/ && $3 !~ /(class|interface) /')
  }
  # The name is the first "name(" on its declaration line that is not an annotation.
  ast_self_invocations() {
    local line name
    for line in $(rule_lines proxied-method); do
      name=$(sed -n "${line}p" "$file" | awk '{
        rest = $0
        gsub(/"([^"\\]|\\.)*"/, "\"\"", rest)
        while (match(rest, /[@.]?[A-Za-z_][A-Za-z0-9_]*[[:space:]]*\(/)) {
          token = substr(rest, RSTART, RLENGTH)
          rest = substr(rest, RSTART + RLENGTH)
          if (token !~ /^[@.]/) { sub(/[[:space:]]*\($/, "", token); print token; exit }
        }
      }')
      [ -n "$name" ] || continue
      HIT="$(rule_lines self-call)" DECLARED=$line NAME=$name CALL="(^|[^.A-Za-z0-9_])${name}[[:space:]]*\(|this[[:space:]]*\.[[:space:]]*${name}[[:space:]]*\(" awk '
        BEGIN { n = split(ENVIRON["HIT"], hit, "\n"); for (i = 1; i <= n; i++) wanted[hit[i]] = 1 }
        wanted[NR] && NR != ENVIRON["DECLARED"] {
          code = $0
          gsub(/"([^"\\]|\\.)*"/, "\"\"", code)
          sub(/\/\/.*/, "", code)
          if (code ~ ENVIRON["CALL"]) printf "%d:%s  <- %s is proxied\n", NR, $0, ENVIRON["NAME"]
        }
      ' "$file"
    done
  }
  if [ "$mode" = ast ]; then
    self_calls=$(ast_self_invocations | sort -t: -k1,1n -u)
  else
    self_calls=$(self_invocations | sort -t: -k1,1n -u)
  fi
  [ -n "$self_calls" ] && flag "Self-invocation of a proxied method — the call skips the proxy; verify the caller already carries what the annotation adds" "$self_calls"

  # --- transactions ----------------------------------------------------------
  if [ "$mode" = ast ]; then
    checked_without_rollback=$(rule_text tx-checked-no-rollback ': ' trim)
    remote_in_transaction=$(code_hits tx-body-code "$remote_call")
    events_in_transaction=$(code_hits tx-body-code 'publishEvent\(')
  else
    checked_without_rollback=$(rows_where '@Transactional' 'rollbackFor|readOnly[[:space:]]*=[[:space:]]*true' | grep -E '\) *throws ' || true)
    remote_in_transaction=$(bodies_of '@Transactional' | grep -E -- "$remote_call" || true)
    events_in_transaction=$(bodies_of '@Transactional' | grep -E 'publishEvent\(' || true)
  fi
  [ -n "$checked_without_rollback" ] && flag "@Transactional method throws a checked exception with no rollbackFor — a checked exception commits" "$checked_without_rollback"

  [ -n "$remote_in_transaction" ] && flag "Remote call inside a @Transactional method — the database connection is held for the round trip" "$remote_in_transaction"

  report "jakarta/javax @Transactional — use org.springframework.transaction.annotation.Transactional (readOnly, rollbackFor)" \
    '^import (jakarta|javax)\.transaction\.Transactional'

  [ -n "$events_in_transaction" ] && flag "Event published inside a transaction — a plain @EventListener runs before commit; side effects belong in @TransactionalEventListener(AFTER_COMMIT)" "$events_in_transaction"

  # --- beans -----------------------------------------------------------------
  if [ "$mode" = ast ]; then
    field_injection=$(rule_text field-injection ': ' trim)
  else
    field_injection=$(rows_where '@Autowired|@Inject|@Resource' | grep -vE '\(' || true)
  fi
  [ -n "$field_injection" ] && flag "Field injection — use constructor injection (final field, @RequiredArgsConstructor)" "$field_injection"

  if [ "$is_bean" = 1 ] && ! has '@ConfigurationProperties'; then
    if [ "$mode" = ast ]; then
      mutable=$(rule_text mutable-field)
    else
      mutable=$(grep -nE '^[[:space:]]+(private|protected|public) [^(=]*[a-z][A-Za-z0-9]*( = [^;]*)?;' "$file" \
        | grep -vE '^[0-9]+:[[:space:]]+(private|protected|public) (static |final )' || true)
    fi
    [ -n "$mutable" ] && flag "Mutable field in a singleton bean — shared by every request thread" "$mutable"
  fi

  # --- controllers -----------------------------------------------------------
  if [ "$is_controller" = 1 ]; then
    mapping='@(Get|Post|Put|Patch|Delete|Request)Mapping'
    if [ -n "$authz" ] && [ "$mode" = ast ]; then
      unauthorized=$(rule_text handler-without-authz ': ' trim)
      [ -n "$unauthorized" ] && flag "Handler with no authorization annotation — confirm the URL rules cover it, or that it is public on purpose" "$unauthorized"
    elif [ -n "$authz" ]; then
      class_level=$(rows_where "$authz" | grep -E '\bclass ' || true)
      if [ -z "$class_level" ]; then
        unauthorized=$(rows_where "$mapping" "$authz" | is_method || true)
        [ -n "$unauthorized" ] && flag "Handler with no authorization annotation — confirm the URL rules cover it, or that it is public on purpose" "$unauthorized"
      fi
    fi

    if [ "$mode" = ast ]; then
      bodies=$(rule_text body-without-valid ': ' trim)
    else
      bodies=$(rows_where "$mapping")
    fi
    unvalidated=$(printf '%s\n' "$bodies" | tr ',' '\n' | awk '
      /^[0-9]+: / { line = $1; sub(/^[0-9]+: /, "") }
      /@RequestBody/ && !/@Valid/ { print line " " $0 }
    ')
    [ -n "$unvalidated" ] && flag "@RequestBody without @Valid — the constraints on the request class never run" "$unvalidated"

    entities=$(awk '
      /^import / { next }
      {
        rest = $0
        gsub(/(Response|Http|Request)Entity/, "", rest)
        if (rest ~ /[A-Za-z0-9]Entity([^A-Za-z0-9]|$)/) printf "%d:%s\n", NR, $0
      }
    ' "$file")
    [ -n "$entities" ] && flag "Entity type in a controller — a request or response must be a DTO (over-posting, lazy fields, schema leak)" "$entities"
    report "Repository in a controller — data access belongs in the service" \
      '\b[A-Z][A-Za-z0-9]*Repository\b'
    report "@Transactional in a controller — the transaction belongs to the service method" \
      '^[[:space:]]*@Transactional'
  fi

  # --- data access from a service -------------------------------------------
  report "findAll() with no page or specification — unbounded read" \
    '\.findAll\(\)'
  report "Optional.get() / orElseThrow() with no exception — a miss is a 500, not the project's not-found error" \
    '\.(find[A-Za-z]*|get[A-Za-z]*)\([^)]*\)\.get\(\)|\.orElseThrow\(\)'
  report "Request mapped straight onto an entity — every matching property is writable by the client" \
    '\.map\([a-zA-Z]*([rR]equest|[dD]to|[bB]ody)[A-Za-z]*, *[A-Z][A-Za-z0-9]*Entity\.class\)'
fi

# --- exceptions and logging --------------------------------------------------
report "catch of Exception / Throwable — catch what the call can throw" \
  'catch \((final )?(Exception|Throwable|RuntimeException) '
if [ "$mode" = ast ]; then
  swallowed=$(rule_text swallowed-catch ': ')
else
  swallowed=$(awk '
  /catch \(/ {
    if (catch_line && !uses) printf "%d: %s\n", catch_line, catch_text
    catch_line = NR; catch_text = $0; uses = 0; next
  }
  catch_line && /^[[:space:]]*\}/ { if (!uses) printf "%d: %s\n", catch_line, catch_text; catch_line = 0; next }
  catch_line && /throw |log\.[a-z]+\(.*, *[a-zA-Z]+\)|return |\.set[A-Z]|fail\(/ { uses = 1 }
' "$file")
fi
[ -n "$swallowed" ] && flag "catch block that neither rethrows the exception nor passes it to the logger — the cause is lost" "$swallowed"

# catch_blocks KIND — follows the braces of each catch block and prints the start line
# of a fallback (returns null or an empty value, no throw) or a lost cause (throws a
# new exception without the caught one).
catch_blocks() {
  KIND=$1 awk '
    function close_block() {
      if (ENVIRON["KIND"] == "fallback" && body ~ /return[[:space:]]+(null|false|0|""|Optional\.empty\(\)|(List|Set|Map)\.of\(\)|Collections\.empty[A-Za-z]*\(\))[[:space:]]*;/ && body !~ /throw[[:space:]]/) print start
      if (ENVIRON["KIND"] == "lost-cause" && body ~ /throw[[:space:]]+new[[:space:]]/ && body !~ ("(^|[^A-Za-z0-9_])" name "([^A-Za-z0-9_]|$)")) print start
      open = 0
    }
    {
      line = $0
      if (!open && match(line, /catch[[:space:]]*\([^)]*\)[[:space:]]*\{/)) {
        start = NR
        head = substr(line, RSTART, RLENGTH)
        name = head
        sub(/\)[[:space:]]*\{$/, "", name)
        sub(/.*[[:space:]]/, "", name)
        line = substr(line, RSTART + RLENGTH - 1)
        depth = 0
        body = ""
        open = 1
      }
      if (open) {
        body = body "\n" line
        depth += gsub(/\{/, "{", line) - gsub(/\}/, "}", line)
        if (depth <= 0) close_block()
      }
    }
  ' "$file"
}
if [ "$mode" = ast ]; then
  fallback=$(rule_lines catch-fallback)
  lost_cause=$(rule_lines catch-lost-cause)
else
  fallback=$(catch_blocks fallback)
  lost_cause=$(catch_blocks lost-cause)
fi
[ -n "$fallback" ] && flag "catch block that returns null or an empty value — the caller cannot tell none from failed" "$(printf '%s\n' "$fallback" | sed 's/$/: returns a fallback/')"
[ -n "$lost_cause" ] && flag "New exception thrown from a catch without the caught one — stack and cause lost" "$(printf '%s\n' "$lost_cause" | sed 's/$/: throw new … without the cause/')"
report "printStackTrace / System.out — use the logger" \
  'printStackTrace\(|System\.(out|err)\.'
report "String concatenation in a log call — use {} placeholders" \
  '\blog(ger)?\.(trace|debug|info|warn|error)\(.*" *\+'
report_code "Secret-looking value in a log call" \
  '(^|[^A-Za-z])log(ger)?\.(trace|debug|info|warn|error)\(.*([pP]assword|[tT]oken|[sS]ecret|[aA]uthorization|getCredentials)'
report "@SneakyThrows — hides a checked exception from every caller and from rollback rules" \
  '@SneakyThrows'

# --- core Java ---------------------------------------------------------------
report "String compared with == or != — use equals" \
  '(==|!=) *"|" *(==|!=)'
report "java.util.Date / Calendar / SimpleDateFormat — use java.time" \
  'new Date\(|Calendar\.getInstance|SimpleDateFormat'
[ "$is_test" = 0 ] && report "now() with no Clock or zone — depends on the server time zone and cannot be tested" \
  '(LocalDate|LocalDateTime|LocalTime|ZonedDateTime)\.now\(\)'
report "BigDecimal from a double literal, or compared with equals — use a String constructor and compareTo" \
  'new BigDecimal\([0-9]+\.[0-9]+\)|\.equals\(BigDecimal\.|BigDecimal\.[A-Z]+\.equals\('
report "Money-looking value as double or float — use BigDecimal or integer minor units" \
  '\b(double|float|Double|Float) [a-zA-Z]*([aA]mount|[pP]rice|[tT]otal|[bB]alance|[fF]ee|[cC]ost)[A-Za-z]*\b'
report "Thread.sleep / new Thread — use the scheduler or an executor bean" \
  'Thread\.sleep\(|new Thread\('

# --- tests -------------------------------------------------------------------
if [ "$is_test" = 1 ]; then
  if [ "$mode" = ast ]; then
    no_assertion=$(rule_text test-without-assertion ': ')
  else
    no_assertion=$(awk '
    function braces(text) { return gsub(/\{/, "{", text) - gsub(/\}/, "}", text) }
    in_test {
      depth += braces($0)
      if ($0 ~ /assert|verify\(|andExpect|expect\(|\.should|fail\(|then\(/) asserted = 1
      if (depth <= 0) { if (!asserted) printf "%d: %s\n", test_line, test_text; in_test = 0 }
      next
    }
    /^[[:space:]]*@(Test|ParameterizedTest|RepeatedTest)([^A-Za-z]|$)/ { pending = 1; next }
    pending && /^[[:space:]]*[a-z].*\).*\{[[:space:]]*$/ { in_test = 1; depth = braces($0); asserted = 0; test_line = NR; test_text = $0; pending = 0 }
  ' "$file")
  fi
  [ -n "$no_assertion" ] && flag "Test with no assertion — it passes whatever the code does" "$no_assertion"
  report "@Disabled with no reason" '@Disabled[[:space:]]*$'
  report "@DirtiesContext — rebuilds the Spring context; fix the shared state instead" '@DirtiesContext'
  report "@MockBean / @SpyBean — each distinct set builds a new Spring context" '@(MockBean|SpyBean)'
  report "H2 in a test — it does not behave like PostgreSQL; use the project's Testcontainers base" 'jdbc:h2:|org\.h2\.|EmbeddedDatabase'
fi

# --- test coverage -----------------------------------------------------------
unit=$(basename "$file" .java)
if [ "$is_test" = 0 ] && [[ $unit =~ (Controller|ServiceImpl|Service)$ ]] && [ "$is_interface" = 0 ]; then
  root=$(git -C "$(dirname "$file")" rev-parse --show-toplevel 2>/dev/null || dirname "$file")
  tests=$(git -C "$root" ls-files --cached --others --exclude-standard -- '*.java' 2>/dev/null \
    | grep -E "/(${unit}|${unit%Impl})(Test|Tests|IT|IntegrationTest)\.java$" || true)
  [ -n "$tests" ] || flag "No test class for this unit" "  expected ${unit%Impl}Test.java under src/test"
fi

[ "$found_any" -eq 0 ] && echo "clean — no mechanical smells"
exit 0
