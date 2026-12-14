#!/usr/bin/env bash
# Verifies that the hand-written SQL migrations exactly match the drizzle
# schema definitions in src/Data. drizzle-kit is a devDependency used ONLY for
# this verification; it never manages the schema (migrations/ + migrate.ts do).
#
# The caller provides a scratch database via DATABASE_URL (e.g. a fresh docker
# postgres). This script:
#   1. Runs the SQL migrations against it.
#   2. Runs `drizzle-kit push --force` and inspects its output.
#   3. Fails if drizzle wanted to change anything (i.e. the SQL drifted).
set -euo pipefail

cd "$(dirname "$0")/.."

# Refuses (exit 1, naming the variables to set) unless the scratch database is explicit; prints it.
# The resolved URL is handed to migrate.ts and drizzle-kit so both use exactly this target.
DATABASE_URL="$(npx tsx scripts/db-target.ts --print-url "$@")" || {
    echo "drift-check: set DATABASE_URL (or DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD) to a scratch database." >&2
    exit 1
}
export DATABASE_URL
unset MIGRATE_DATABASE_URL

echo "drift-check: applying SQL migrations..."
npx tsx scripts/migrate.ts

echo "drift-check: running drizzle-kit push against the migrated database..."
PUSH_OUTPUT=$(npx drizzle-kit push --force 2>&1) || {
    echo "$PUSH_OUTPUT"
    echo "drift-check: drizzle-kit push failed." >&2
    exit 1
}
echo "$PUSH_OUTPUT"

if echo "$PUSH_OUTPUT" | grep -qiE "(ALTER|CREATE|DROP) TABLE|apply.*changes|changes applied"; then
    echo "drift-check: FAILED - drizzle-kit wanted to modify the schema; migrations/*.sql drifted from src/Data." >&2
    exit 1
fi

if ! echo "$PUSH_OUTPUT" | grep -qiE "No changes detected|nothing to (push|migrate|do)"; then
    echo "drift-check: WARNING - could not positively confirm 'no changes'; inspect the output above." >&2
    exit 1
fi

echo "drift-check: OK - SQL migrations match the drizzle schema."
