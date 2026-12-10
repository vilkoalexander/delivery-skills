# NestJS Service Review Checklist

Nine categories. Walk them in order. Each rule is tagged **[hard]** (always
report), **[prefer]** (report unless the file gives a reason not to) or
**[context]** (report only with a concrete consequence in this file). Name the
consequence: "this is wrong" without "because X breaks" is not a finding.

`<tenant>` below stands for the project's tenant key (`TENANT_FIELD`). Skip §1
on a single-tenant service and say so in one line.

## Before you start

### Version baseline

Read before applying §3, §4 and §7 below:

```bash
node -e 'const p=require("./package.json");for(const k of ["@nestjs/core","@nestjs/common","prisma","@prisma/client","nestjs-zod","zod","class-validator","@nestjs/swagger","jest","vitest"])console.log(k,(p.dependencies||{})[k]||(p.devDependencies||{})[k]||"-")'
```

The switches: **validation library** (`nestjs-zod` vs `class-validator`
changes §4's DTO rules); **Prisma 5+** (`$extends` replaces `$use`; §8);
**NestJS 11** (Express 5 route syntax); **NestJS 12** (ESM, Standard Schema,
Vitest) — do not recommend a version the project has not adopted.

### Tooling coverage

Do not assume what lint catches. When the dispatch handed you the static
gate's coverage lines, use them and skip the command. Otherwise run once
per review:

```bash
npx eslint --print-config <file> | grep -E '"parserOptions"|"project"|no-floating-promises|no-misused-promises|require-await|no-console|no-explicit-any'
```

If `parserOptions.project` is unset there is **no type-aware linting at all**,
and these have zero coverage — squarely this skill's job:

- `no-floating-promises` — an unawaited `prisma.*` call or `$transaction`
  silently resolves after the response is sent
- `no-misused-promises` — an async callback passed where void is expected
- `require-await` / `await-thenable`
- `no-console`

Rules at `"warn"` do not fail the build — still report. `scripts/scan.sh`
targets the commonly absent set.

For the full picture — every analyzer the repository has or lacks, and the
strict recipe for each missing one — `bash
${CLAUDE_PLUGIN_ROOT}/skills/delivery-pipeline/scripts/static-gate.sh
coverage` and its `STATIC-SETUP.md`.

## Severity floor

Always 🔴, regardless of effort:

- in a multi-tenant service, a query on a tenant-scoped model without the
  tenant key in its `where`
- anything that answers a cross-tenant miss with 403 instead of 404
- the outer Prisma client used inside a `$transaction` callback
- a Prisma call or `$transaction` that is neither awaited, returned, nor
  assigned

## 1. Tenant isolation — merge blocker

The service `where` clause is the primary defence. A global Prisma extension
or middleware that checks scoping is a backstop that throws 500, not a licence
to omit scoping.

- **[hard] Every query on a tenant-scoped model carries `<tenant>`** in its
  `where` — `findFirst`, `findMany`, `updateMany`, `deleteMany`, `count`,
  `aggregate`, `groupBy`. Creates prove tenancy through `data`. No exceptions.
  Always 🔴.
- **[hard] `<tenant>` comes from the authenticated context** — a guard-resolved
  request context, a JWT claim, a session — **never** from a route param,
  query string, or request body. A `<tenant>` field in a request DTO is itself
  the finding.
- **[hard] `findUnique` carries `<tenant>` in its `where`.** On Prisma 5 and
  later the `where` takes other fields next to the unique one:
  `{ id, <tenant> }`. Before 5 it takes unique fields only: use a compound
  unique that includes `<tenant>`, or `findFirst` with `{ id, <tenant> }`.
- **[hard] Cross-tenant miss returns 404, never 403.** A 403 confirms the id
  exists in another tenant; 404 reveals nothing. `findFirst` returning null
  covers both cases — that is the point. Always 🔴. 403 is correct only for
  *authorization* failures: no membership, wrong role.
- **[hard] Nested writes and `include` / `select` reach other models** — a
  relation traversal must not escape the tenant. Check the include tree.
- **[hard] A one-row write through a scoped `updateMany` / `deleteMany`
  checks `count`.** `count === 0` answers 404: the row is gone or belongs to
  another tenant. That branch is the race guard, not dead code.
- **[context] A new compound unique that includes `<tenant>` is registered
  with the query-time backstop**, when the project has one that decides
  whether a `findUnique` is scoped. Unregistered, a scoped lookup reads as
  unscoped and throws 500.
- **[context] Guard-time queries run before the tenant context exists.** A
  guard's own membership lookup is unscoped by design. Do not flag it; do not
  copy the pattern into a service.

## 2. Money & ledger invariants

Skip §2 when the service touches no money and no ledger, and say so.

- **[hard] Money is integer minor units** (`amountMinor`, `priceCents`). Never
  `Float`, never a `number` parsed from a decimal string. Any arithmetic that
  can produce a fraction is a bug.
- **[hard] `currency` travels with every amount** (ISO 4217) unless the model
  is single-currency by documented design.
- **[hard] Balance is never stored** where a ledger exists. It is
  `SUM(ledger.delta)`. A cached balance written back to a row is a 🔴.
- **[hard] Reversal compensates, never deletes.** Undo emits a compensating
  ledger row. Deleting or mutating a past ledger row is a 🔴.
- **[context] Idempotency** — a write a client may retry (payments, grants,
  order placement) is keyed on `(<tenant>, idempotencyKey)`: same key + same
  body replays the original, same key + different body is a 409. A new
  retryable money endpoint without this is a finding.

## 3. Transactions & async correctness

No type-aware lint here, so nothing but this review catches the following.

- **[hard] Use `tx`, not `this.prisma`, inside a `$transaction` callback.** The
  single most common Prisma bug: the outer client is not enrolled in the
  transaction, so the call blocks on locks the transaction itself holds and
  hangs until timeout. Raising the timeout only prolongs the stall. Always 🔴.
- **[hard] Unawaited promise** — a `prisma.*` call or `$transaction` without
  `await` / `return` resolves after the response is sent, so its failure
  surfaces as an unhandled rejection instead of a 500. Always 🔴.
- **[hard] Atomic multi-write** — a parent row and its child rows, or a
  business event and its ledger entries, go in ONE `$transaction`. Partial
  writes corrupt the data.
- **[hard] No network calls inside a transaction** — `fetch`, HTTP clients,
  the auth provider, a queue publish. Interactive transactions hold locks for
  their whole duration; fetch first, then open the transaction.
- **[prefer] Keep the transaction body short** — parsing, authorization checks
  and mapping belong outside it.
- **[context] Isolation level** — the default is fine for most writes. A
  stricter level (`RepeatableRead`, `Serializable`) also needs a retry path,
  because Prisma does not auto-retry `P2034` write conflicts.
- **[context] The 5s default timeout** — a transaction that loops over an
  unbounded collection will blow it. Bound the work or move it out.

## 4. Controller & contract shape

- **[hard] Controllers are thin.** Extract context / params, delegate, return.
  Any branching, Prisma access, or mapping in a controller belongs in the
  service.
- **[hard] Guard stack order matches the siblings** — an auth guard before a
  tenant guard that reads `req.user`, plus whatever interceptor sets the
  request-scoped tenant context. The project layer names the exact stack.
- **[hard] Every write route is authorized, or public on purpose.** With a
  global guard a route is covered and only the public marker opens it;
  without one, each handler or its class carries the guard or permission
  decorator. A write route bare beside decorated siblings is open, or dead
  behind a guard that refuses an unlabeled route. Always 🔴 when open.
  `scripts/scan.sh` flags the bare ones (`AUTHZ` sets the decorator regex).
- **[hard] A request body never sets a server-owned field** — owner,
  tenant, role, status, price, `createdBy`. The DTO omits it; the service
  sets it from the context.
- **[prefer] Authorization is declared, not hand-written.** A route asks for
  a permission through a guard or decorator; `if (user.role === …)` inside a
  service method drifts from the declared map. Object-level ownership checks
  in the service are a different thing and stay there.
- **[hard] Read the request context through the project's decorator**
  (`@CurrentUser()`, `@TenantCtx()`), not by reaching into `req` — the
  decorator carries the "guard must have run" assertion.
- **[hard] Response serialization on every handler** — `@ZodSerializerDto`,
  `ClassSerializerInterceptor`, or whatever the project uses. Without it the
  response shape is unvalidated and a contract drift ships silently.
- **[hard] `ParseUUIDPipe` (or `ParseIntPipe`) on every id param.**
- **[prefer] Swagger decorators match reality** — the response codes listed
  are the ones the service can actually throw. A documented 403 on an endpoint
  that returns 404 for cross-tenant is a doc bug worth flagging.
- **[prefer] The status code is the one the action has.** Nest answers a
  `@Post()` with 201 by default: a POST that creates needs no `@HttpCode`. A
  POST that creates nothing (a search, a login, an action) sets
  `@HttpCode(HttpStatus.OK)`.
- **[hard] DTOs and response types come from the shared contract package**
  when the project has one. A type redefined locally is a contract split.

## 5. Pagination & unbounded queries

- **[hard] Every list endpoint is paginated** with the project's shared helper
  (limit clamp, cursor encode/decode, keyset `where` / `orderBy`, page
  builder). Do not hand-roll offset pagination or a bare `findMany`.
- **[hard] `take: limit + 1`** — the overflow probe is how a keyset page knows
  whether a next page exists. `take: limit` breaks `nextCursor`.
- **[hard] Any `findMany` without a `take`** is an unbounded query. Includes
  nested `include` relations that can grow without limit.
- **[hard] Keyset sort is `(createdAt, id)`** or another unique pair. A
  `createdAt`-only sort skips or duplicates rows when timestamps collide.
- **[prefer] No `count()` for "has more"** — the probe row already answers it.

## 6. Errors & i18n

- **[hard] User-facing messages go through the project's i18n function** when
  it has one. A hardcoded string in a thrown exception is a finding. Guards
  that run before the locale is resolved are the documented exception.
- **[hard] Prisma error codes come from a named constant**, not string
  literals like `'P2002'`.
- **[prefer] Map known Prisma errors** — unique constraint → `ConflictException`
  with a specific message, not a bare 500.
- **[prefer] Never swallow an error** into a default return value; a caught
  error is either mapped or rethrown.
- **[context] Log level** — `logger.warn` for a caller mistake, `logger.error`
  for a server bug. Never log a token, a JWT, or a full request body.

## 7. Tests

Every new backend unit needs a spec — services **and** controllers.

- **[hard] Controller spec** — `Test.createTestingModule` with the service
  replaced by a `jest.fn()` / `vi.fn()` double and every guard overridden via
  `.overrideGuard(...).useValue({ canActivate: () => true })`. The first
  assertion is on what the handler returns or throws: the mapped result, the
  status, the rejection. An assertion that the service was called with the
  right arguments is a second assertion, never the only one (`test-review`
  §1). The project layer names the reference spec.
- **[hard] Service spec covers the invariant, not just the happy path** — the
  cross-tenant 404, the role rejection, the ledger sign, the idempotent
  replay. A spec that only proves "it calls prisma" proves nothing.
- **[prefer] Mocks come from the project's test-utils package** rather than
  being hand-built per file.
- **[prefer] Spec location follows the siblings** — `__tests__/x.service.spec.ts`
  or `x.controller.spec.ts` beside the file.
- **[context] Missing spec file** — `scripts/inventory.sh` lists them. Report
  it for the file under review only; do not turn the review into a backlog.

## 8. Structure & consistency

- **[prefer] No `any`, no `as any`, no non-null `!`** where lint does not
  own the rule (see Tooling coverage). Type the value, or use `unknown` and a
  guard; handle the null. `scripts/scan.sh` flags the lines.
- **[hard] Reinvention** — re-implements a helper, mapper, pagination
  builder, error shape or date / money function the shared package or a
  sibling module already exports. **Run `scripts/inventory.sh` before
  judging this.** Name the replacement by its real export and path, not a
  guess; a `searched: … none found` line in the implementer's Reuse block
  answers it only when the inventory agrees.
- **[hard] Module boundaries** — a service reaches other modules through their
  exported service, not by importing another module's Prisma queries.
- **[prefer] Barrel exports** — each folder has an `index.ts`; imports use it,
  not deep paths into a sibling module's internals.
- **[prefer] `Prisma.validator<...>()` for reusable include / select shapes**
  with a derived `Prisma.XGetPayload<...>` row type. A hand-written interface
  for a query result drifts from the schema.
- **[prefer] Static `toXResponse` mappers** convert rows to response types in
  one place; `Date` → `.toISOString()` at the boundary, never a raw `Date` in
  a response.
- **[hard] `$extends`, not `$use`** on Prisma 5+ — middleware is deprecated.
- **[hard] No `process.env` reads scattered through services** —
  configuration is injected (`ConfigService` or a typed config provider).
- **[prefer] Class member order matches the siblings** — constructor, public
  methods, then private and static helpers.

## 9. Comment quality

<!-- comment-rules:start — the short form of comment-cleanup/RULES.md, the same text in each checklist -->
The default is no comment; a rename, an extracted function or a type comes
first.

- **[hard] Delete comments that restate the code or describe the change** —
  "now uses", "added", "fixed", a banner, a step number, a doc comment that
  repeats the signature or the types.
- **[hard] Delete commented-out code** — git remembers it.
- **[hard] No ticket, PR, SHA, date or link in a comment** — the code does
  not know the outside world; those live in commit messages and PR bodies.
- **[prefer] A comment that stays is one line and one of four kinds** — why
  this and not the obvious alternative, an outside constraint, a warning
  about what breaks if edited, a workaround with its removal condition. On a
  constant or a field: only units, where a number comes from, a domain term,
  or what null means, and only when a rename cannot say it.
- **[context] A missing comment** is a finding only for one of those four
  kinds, with the consequence named.
- **[context] A comment the diff removed** that was still true and one of the
  four kinds — restore it.
- **[hard] A lint, type or check suppression states its reason.**
<!-- comment-rules:end -->

In this stack:

- A restated line reads like `// inject the repository` or
  `// loop over items`, or is JSDoc that repeats the parameter types.
- A query that skips the tenant scope on purpose and a call that must stay
  outside the transaction each need a comment of one of the four kinds.

---

## Do NOT report

- Anything ESLint already **errors** on in this project (see Tooling coverage above).
- Restating the project's instructions file as if it were a finding.
- **Missing e2e tests** — this skill reviews one unit. Unit + controller
  delegation spec is the ask; e2e coverage is a PR-level concern.
- Features the project has documented as deferred. Check the project layer;
  do not propose them as gaps.
- Renaming things after sprints or tickets.
- TODO shapes the project mandates.
- The not-found branch after a scoped `updateMany` / `deleteMany` count, as
  dead code.
