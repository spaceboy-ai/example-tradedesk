/**
 * Sets environment defaults for the test process. This module MUST be the
 * first import of test/MochaHooks.ts so it runs before any src module is
 * evaluated (ES module imports execute in import order).
 *
 * Tests run only against an explicitly configured database (DATABASE_URL, or all
 * of DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD); the run prints which one and
 * refuses to guess. ALLOW_DEFAULT_DB=1 opts in to the old default (:5433).
 */
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { guardDbTarget } from "../../src/Utils/DbTarget.js"

process.env.NODE_ENV = "test"
process.env.DATABASE_URL = guardDbTarget({
    env: process.env,
    argv: process.argv,
    defaultUrl: "postgres://postgres:postgres@127.0.0.1:5433/postgres",
    label: "tests: database",
}).url
process.env.AUTH_MODE ??= "local"
process.env.LOCAL_AUTH_SECRET ??= "aa".repeat(32)
process.env.PAYMENTS_MODE ??= "local"
process.env.STORAGE_MODE ??= "local"
process.env.JOBS_MODE ??= "local"
// Sign-in methods are enforced server-side (AuthMethodPolicy.ts); the suites
// exercise every method, a deploy offers only what it configures.
process.env.AUTH_METHODS ??= "email-code,password,anonymous"
// The default test caller (testHarnessPrincipal) is an operator, so helpers
// can seed accounts and users; tests act as an ordinary user with asUser().
process.env.OPERATOR_EMAILS ??= "harness@example.test"
process.env.ELEVENLABS_MODE ??= "local"
// Local-mode storage tests exercise real disk; keep it in a per-run temp dir
// so runs never touch .devdata or each other.
process.env.STORAGE_LOCAL_DIR ??= mkdtempSync(join(tmpdir(), "repobot-storage-test-"))

export {}
