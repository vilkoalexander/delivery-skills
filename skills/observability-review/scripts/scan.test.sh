#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
scan="$here/scan.sh"

flags()   { sees "$1" "^## $1" "$out"; }
unflags() { misses "no: $1" "^## $1" "$out"; }

mkdir -p "$tmp/app" && cd "$tmp/app"

echo "# a file with a logger"
cat > orders.service.ts <<'TS'
export class OrdersService {
  private readonly logger = new Logger();
  async place(order, tenantId) {
    this.logger.info(`placing ${order.id}`);
    this.logger.debug(JSON.stringify(order));
    this.logger.info('auth', { token: order.token });
    this.logger.warn('in', req.headers);
    try {
      await this.http.post('/pay', order);
    } catch (e) {
      order.failed = true;
    }
    try { await save(order); } catch (e) { this.logger.error('save failed'); throw e; }
    for (const line of order.lines) {
      this.logger.info('line', { id: line.id });
    }
  }
  @Cron('* * * * *')
  sweep() {}
}
TS
out=$(bash "$scan" orders.service.ts)
eq "exits 0" "$?" 0
flags "Logger without class context"
flags "String interpolation in a log call"
flags "JSON.stringify in a log call"
flags "Possible secret in a log call"
flags "Request headers or full body in a log call"
flags "Silent catch"
sees  "the silent catch is located" '^10: catch block with no log and no throw$' "$out"
misses "a catch that logs and rethrows is not silent" '^13: catch block' "$out"
flags "logger.error with a string only"
flags "Error-level log next to a rethrow"
flags "Outbound HTTP / SDK call"
flags "Timer or cron entry"
flags "Log calls present, no correlation id reference"
flags "Tenant-scoped file whose log calls never carry the tenant id"
flags "Per-item info log in a loop"
unflags "No logger in a file"
unflags "console"

echo "# a file without one"
cat > refunds.service.ts <<'TS'
export class RefundsService {
  async refund(id) {
    try { await this.stripe.refund(id); } catch (e) { console.error(e); throw e; }
  }
}
TS
out=$(bash "$scan" refunds.service.ts)
flags "console.\* — bypasses level"
flags "No logger in a file with catch blocks or external calls"
flags "Deletion, money or auth path with no log line"

echo "# a catch that logs is not silent"
cat > quiet.ts <<'TS'
try { a(); } catch (e) {
  this.logger.warn({ err: e, requestId }, 'skipped');
}
TS
out=$(bash "$scan" quiet.ts)
unflags "Silent catch"

echo "# fallbacks and lost causes, in both modes"
cat > fallbacks.ts <<'TS'
const a = await load().catch(() => []);
const b = await load().catch((e) => { this.logger.error('load', e); return []; });
load().catch(handleError);
try { x(); } catch (e) { throw new NotFoundException('gone'); }
try { x(); } catch (err) { throw new AppError('wrapped', { cause: err }); }
try { x(); } catch (e) { throw e; }
try {
  x();
} catch {
  throw new Error('no binding');
}
TS
for text_only in "" 1; do
  label=${text_only:+text}
  out=$(SCAN_TEXT_ONLY=$text_only bash "$scan" fallbacks.ts)
  fallback=$(under 'Promise .catch that returns a fallback')
  lost=$(under 'New error thrown from a catch')
  sees   "${label:-ast}: a .catch that returns []"          '^1:' "$fallback"
  misses "${label:-ast}: a .catch that logs"                '^2:' "$fallback"
  misses "${label:-ast}: a named handler"                   '^3:' "$fallback"
  sees   "${label:-ast}: a new error without the caught one" '^4:' "$lost"
  misses "${label:-ast}: a new error with the cause"        '^5:' "$lost"
  misses "${label:-ast}: a plain rethrow"                   '^6:' "$lost"
  sees   "${label:-ast}: a catch with no binding"           '^9:' "$lost"
done

echo "# outbound calls"
cat > calls.ts <<'TS'
const page = await fetch(url);
const user = await axios(config);
seen.add(1);
total = prices.add(tax);
await this.mailQueue.add('send', job);
await refetch();
await this.repo.fetch(id);
TS
out=$(bash "$scan" calls.ts)
outbound=$(under 'Outbound HTTP / SDK call')
sees   "a bare fetch"                        '^1:' "$outbound"
sees   "a bare axios"                        '^2:' "$outbound"
sees   "a queue add"                         '^5:' "$outbound"
misses "Set.add is not outbound"             '^3:' "$outbound"
misses "an add on a value is not outbound"   '^4:' "$outbound"
misses "refetch and a repository fetch"      '^[67]:' "$outbound"

echo "# project settings"
cat > audit.ts <<'TS'
audit.write('login', { pin: user.pin });
TS
has "a default scan sees nothing"       0 '^clean — no mechanical smells$' bash "$scan" audit.ts
has "LOG_CALL names the log function"   0 '^## Log calls present'          env LOG_CALL='audit\.write\(' bash "$scan" audit.ts
has "SECRETS adds field names"          0 '^## Possible secret in a log call' env LOG_CALL='audit\.write\(' SECRETS=pin bash "$scan" audit.ts

echo "# mode line"
out=$(SCAN_TEXT_ONLY=1 bash "$scan" quiet.ts)
sees "names the file" '^scanning: quiet.ts$' "$out"
sees "text mode says so" '^mode: text — SCAN_TEXT_ONLY is set$' "$out"
out=$(env -u SCAN_TEXT_ONLY AST_GREP=/nonexistent/ast-grep bash "$scan" refunds.service.ts)
sees "a broken ast-grep falls back to text" '^mode: text — ast-grep failed' "$out"
flags "console.\* — bypasses level"

if [ -n "${AST_GREP:-$(command -v ast-grep 2>/dev/null)}" ] && [ -z "${SCAN_TEXT_ONLY:-}" ]; then
  echo "# ast mode: wrapped code and comments"
  cat > auth.service.ts <<'TS'
export class AuthService {
  // tenantId is not logged on purpose
  async login(dto, id) {
    this.logger.info({
      password: dto.password,
      requestId: dto.requestId,
    });
    this.logger.error(
      `login failed for ${id}`,
    );
    for (const user of dto.users) {
      check(user);
      this.logger
        .info('checked');
    }
  }
}
TS
  out=$(bash "$scan" auth.service.ts)
  sees  "names the mode" '^mode: ast \(ast-grep ' "$out"
  flags "Possible secret in a log call"
  eq    "the wrapped secret is located" "$(under 'Possible secret' | cut -d: -f1)" 4
  flags "String interpolation in a log call"
  eq    "the wrapped interpolation is located" "$(under 'String interpolation' | cut -d: -f1)" 8
  flags "logger.error with a string only"
  unflags "Tenant-scoped file"
  flags "Per-item info log in a loop"
  sees  "the chained log and its loop are located" '^13: info-level log inside a loop \(opened line 11\)$' "$(under 'Per-item info log')"
else
  echo "# skip ast mode: ast-grep not installed"
fi

echo "# input"
has "no argument"  1 '^usage: scan.sh <backend file>$' bash "$scan"
has "missing file" 1 '^not found: nope.ts$'            bash "$scan" nope.ts

finish
