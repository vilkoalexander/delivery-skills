#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
inventory="$here/inventory.sh"

echo "# a web client"
new_repo web
mkdir -p src/analytics src/app node_modules/dep dist prisma .delivery-skills/features
cat > package.json <<'JSON'
{ "dependencies": { "@amplitude/analytics-browser": "2.0.0", "@sentry/browser": "9.0.0", "react-segmented-control": "1.0.0" } }
JSON
echo '{ "dependencies": { "mixpanel-browser": "2.0.0" } }' > node_modules/dep/package.json
echo '{ "dependencies": { "posthog-js": "1.0.0" } }' > dist/package.json
echo "import * as amplitude from '@amplitude/analytics-browser'; amplitude.setUserId(id); amplitude.setOptOut(true);" > src/analytics/analytics.service.ts
echo "analytics.trackEvent({ type: 'order_created' });" > src/app/orders.ts
echo "analytics.trackEvent({ type: 'in a spec' });" > src/app/orders.spec.ts
echo "Sentry.init({ dsn, release: version });" > src/main.ts
printf 'model Order {\n  id Int @id\n  createdAt DateTime\n  updatedAt DateTime\n}\nmodel Tag {\n  id Int @id\n}\n' > prisma/schema.prisma
echo '# Orders' > .delivery-skills/features/orders.md
out=$(bash "$inventory")
eq     "exits 0" "$?" 0
sees   "names the root" "^root: $tmp/web$" "$out"
sees   "a behaviour tool with its manifest" '^  behaviour +@amplitude/analytics-browser +package\.json$' "$(under 'Tools')"
sees   "an errors tool" '^  errors +@sentry/browser' "$(under 'Tools')"
misses "a name that only contains a tool name" 'segmented' "$(under 'Tools')"
misses "a manifest in node_modules" 'mixpanel' "$out"
misses "a manifest in dist" 'posthog' "$out"
sees   "one file imports the SDK" '^  count: 1$' "$(under 'Behaviour SDK imports')"
sees   "the importing file is named" '^  src/analytics/analytics.service.ts$' "$(under 'Behaviour SDK imports')"
printf "import { Types } from '@amplitude/analytics-browser';\nconst key = 'mixpanel_token';\n" >> src/analytics/analytics.service.ts
echo "queue.Enqueue(job);" > src/app/jobs.ts
out=$(bash "$inventory")
sees   "two imports in one file are one file" '^  count: 1$' "$(under 'Behaviour SDK imports')"
sees   "a queue call is not an event" '^  count: 1$' "$(under 'Event call sites')"
sees   "call sites without tests" '^  count: 1$' "$(under 'Event call sites')"
sees   "identity" 'setUserId' "$(under 'Identity and opt-out')"
sees   "opt-out" 'setOptOut' "$(under 'Identity and opt-out')"
sees   "the schema file" 'prisma/schema.prisma' "$(under 'Schema')"
sees   "table and time counts" 'tables: 2 · created time: 1 · updated time: 1' "$(under 'Schema')"
sees   "release on error reports" 'release' "$(under 'Flags and release')"
sees   "the feature map" '\.delivery-skills/features: 1 files' "$(under 'Feature map')"

mkdir -p prisma/migrations/2031_init prisma/migrations/2031_tags .claude/worktrees/copy/prisma
printf 'CREATE TABLE "Order" (id int, "createdAt" timestamp);\n' > prisma/migrations/2031_init/migration.sql
printf 'CREATE TABLE "Tag" (id int);\n' > prisma/migrations/2031_tags/migration.sql
cp prisma/schema.prisma .claude/worktrees/copy/prisma/ && cp package.json .claude/worktrees/copy/
out=$(bash "$inventory")
sees   "migrations in one directory each are one location" '^  prisma/migrations/$' "$(under 'Schema')"
misses "a migration directory is not listed by itself" '2031_init' "$(under 'Schema')"
sees   "a schema file with its own migrations is counted once" 'tables: 2 · created time: 1 · updated time: 1' "$(under 'Schema')"
misses "a worktree of an agent" 'worktrees' "$out"
mkdir -p prisma/models && printf 'model Note {\n  id Int @id\n  createdAt DateTime\n}\n' > prisma/models/note.prisma
out=$(bash "$inventory")
sees   "a schema split over files is read whole" 'tables: 3 · created time: 2 · updated time: 1' "$(under 'Schema')"
sees   "each schema file is named" 'prisma/models/note.prisma' "$(under 'Schema')"

echo "# a JVM service"
new_repo service
printf 'dependencies {\n  implementation "io.sentry:sentry-spring-boot-starter"\n  implementation "io.micrometer:micrometer-registry-prometheus"\n  implementation platform("org.flywaydb:flyway-core:10.0.0")\n}\n' > build.gradle
mkdir -p src/main/resources/db/migration
echo 'CREATE TABLE orders (id bigint, created_at timestamp);' > src/main/resources/db/migration/V1__orders.sql
out=$(bash "$inventory")
sees "a Gradle errors tool" '^  errors +io\.sentry:sentry-spring-boot-starter +build\.gradle$' "$(under 'Tools')"
sees "a Gradle performance tool" '^  performance +io\.micrometer' "$(under 'Tools')"
sees "a Gradle facts tool with a version" '^  facts +org\.flywaydb:flyway-core' "$(under 'Tools')"
sees "a migration directory" 'db/migration' "$(under 'Schema')"
sees "its table" 'tables: 1 · created time: 1 · updated time: 0' "$(under 'Schema')"
mkdir -p bin/main/db/migration .github/actions/x && cp src/main/resources/db/migration/V1__orders.sql bin/main/db/migration/
printf 'CREATE TABLE notes (\n  id bigint,\n  created timestamp,\n  created_by bigint,\n  updated timestamp,\n  last_modified_date timestamp\n);\n' > src/main/resources/db/migration/V2__notes.sql
echo '{ "dependencies": { "mixpanel": "1.0.0" } }' > .github/actions/x/package.json
printf 'on:\n  release:\n    types: [published]\n' > .github/release.yml
out=$(bash "$inventory")
sees   "bare column names count, a copy under bin does not" 'tables: 2 · created time: 2 · updated time: 2' "$(under 'Schema')"
misses "a build copy of the migrations" 'bin/main' "$(under 'Schema')"
misses "a manifest of a CI action" 'mixpanel' "$out"
misses "a workflow file is no release marker" 'release.yml' "$(under 'Flags and release')"

new_repo maven
printf '<project><dependencies><dependency>\n<groupId>io.sentry</groupId>\n<artifactId>sentry-logback</artifactId>\n</dependency></dependencies></project>\n' > pom.xml
out=$(bash "$inventory")
sees "a Maven errors tool" '^  errors +io\.sentry:sentry-logback +pom\.xml$' "$(under 'Tools')"

echo "# a Go service"
new_repo gomod
printf 'module x\nrequire (\n\tgithub.com/getsentry/sentry-go v0.30.0\n\tgithub.com/prometheus/client_golang v1.20.0\n)\n' > go.mod
out=$(bash "$inventory")
sees "a Go errors tool" '^  errors +github\.com/getsentry/sentry-go' "$(under 'Tools')"
sees "a Go performance tool" '^  performance +github\.com/prometheus/client_golang' "$(under 'Tools')"

mkdir -p 'R&D/h#sh'
printf 'module y\nrequire (\n\tgithub.com/DataDog/zstd v1.5.0\n\tgithub.com/DataDog/dd-trace-go/v2 v2.0.0\n)\n' > 'R&D/h#sh/go.mod'
out=$(bash "$inventory")
sees   "a manifest path with sed characters" '^  performance +github\.com/DataDog/dd-trace-go/v2 +R&D/h#sh/go\.mod$' "$(under 'Tools')"
misses "a library of a vendor that measures nothing" 'zstd' "$(under 'Tools')"

echo "# nothing to find"
new_repo empty
out=$(bash "$inventory")
eq   "no manifest still exits 0" "$?" 0
sees "no tools" '^  none$' "$(under 'Tools')"
sees "no call sites" '^  count: 0$' "$(under 'Event call sites')"
sees "no schema" '^  none$' "$(under 'Schema')"
sees "no feature map" '^  none$' "$(under 'Feature map')"

echo "# limits and errors"
new_repo many
echo '{}' > package.json && mkdir src
for n in 1 2 3; do echo "analytics.trackEvent({ type: 'e$n' });" > "src/e$n.ts"; done
out=$(INVENTORY_LIMIT=1 bash "$inventory")
sees "the count is whole when the list is capped" '^  count: 3$' "$(under 'Event call sites')"
sees "the cap says how many are hidden" '\+2 more lines' "$(under 'Event call sites')"
has  "a root that is not there" 1 'root not found' bash "$inventory" "$tmp/nowhere"

finish
