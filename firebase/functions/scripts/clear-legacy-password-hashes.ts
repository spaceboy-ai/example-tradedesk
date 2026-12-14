// Lists, and with --execute clears, password hashes written before the
// 2026-11-26 auth fix.
//
// Before the fix, POST /signup with the address of an existing identity wrote
// the caller's password onto it. Nothing in a row says who chose a pre-fix
// password, so the fixed service no longer honours any hash in the pre-fix
// format ("scrypt$..."; the fixed code writes "scrypt.v2$..."). Such a hash is
// therefore dead weight at best and evidence of an attempted takeover at
// worst. This script reports them and removes them.
//
// Dry run by default: it only reads. Flags:
//   --execute          set password_hash to NULL on every listed identity
//   --revoke-sessions  with --execute: also revoke every live refresh token
//                      of the listed identities (ends sessions someone may
//                      have obtained with a planted password; the owner signs
//                      in again with an emailed code)
//
// Database: MIGRATE_DATABASE_URL, else DATABASE_URL (as scripts/migrate.ts).
//
// Reading the report: on a deploy that never offered password sign-in, every
// row listed was written through /signup by someone other than the product's
// own screens. `sessions_live` > 0 together with a recent `last_sign_in_at`
// on a row whose owner does not recognise that sign-in is a takeover that
// succeeded: revoke its sessions and review what the account did.
import path from "node:path"
import { fileURLToPath } from "node:url"
import dotenv from "dotenv"
import { guardDbTarget } from "../src/Utils/DbTarget.js"
import pg from "pg"

const functionsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
dotenv.config({ path: path.join(functionsDir, ".env.local") })

const execute = process.argv.includes("--execute")
const revokeSessions = process.argv.includes("--revoke-sessions")

const LEGACY = "password_hash IS NOT NULL AND password_hash NOT LIKE 'scrypt.v2$%'"

async function main(): Promise<void> {
    const databaseUrl = guardDbTarget({
        env: process.env,
        argv: process.argv,
        urlVars: ["MIGRATE_DATABASE_URL", "DATABASE_URL"],
        defaultUrl: "postgres://postgres:postgres@127.0.0.1:5432/postgres",
        label: "clear-legacy: database",
    }).url
    if (revokeSessions && !execute) {
        throw new Error("--revoke-sessions only applies together with --execute.")
    }
    const client = new pg.Client({ connectionString: databaseUrl })
    await client.connect()
    try {
        const listed = await client.query<{
            id: string
            email: string | null
            row_created_at: Date
            email_verified_at: Date | null
            last_sign_in_at: Date | null
            sessions_live: string
        }>(
            `SELECT i.id, i.email, i.row_created_at, i.email_verified_at, i.last_sign_in_at,
                    (SELECT count(*) FROM auth_refresh_tokens t
                      WHERE t.auth_subject = i.id AND t.revoked_at IS NULL
                        AND t.consumed_at IS NULL AND t.expires_at > now()) AS sessions_live
               FROM auth_identities i
              WHERE ${LEGACY}
              ORDER BY i.last_sign_in_at DESC NULLS LAST`,
        )
        console.log(`Identities carrying a pre-fix password hash: ${listed.rowCount}`)
        for (const row of listed.rows) {
            console.log(
                [
                    row.id,
                    row.email ?? "(no email)",
                    `created=${row.row_created_at.toISOString()}`,
                    `verified=${row.email_verified_at?.toISOString() ?? "never"}`,
                    `last_sign_in=${row.last_sign_in_at?.toISOString() ?? "never"}`,
                    `sessions_live=${row.sessions_live}`,
                ].join("  "),
            )
        }
        if (!execute) {
            console.log("Dry run: nothing changed. Re-run with --execute to clear these hashes.")
            return
        }

        await client.query("BEGIN")
        try {
            const cleared = await client.query(
                `UPDATE auth_identities
                    SET password_hash = NULL, failed_password_attempts = 0, locked_out_until = NULL
                  WHERE ${LEGACY}
              RETURNING id`,
            )
            const ids = cleared.rows.map((row: { id: string }) => row.id)
            console.log(`Cleared ${cleared.rowCount} password hash(es).`)
            if (revokeSessions && ids.length > 0) {
                const revoked = await client.query(
                    `UPDATE auth_refresh_tokens SET revoked_at = now()
                      WHERE auth_subject = ANY($1::text[]) AND revoked_at IS NULL`,
                    [ids],
                )
                console.log(`Revoked ${revoked.rowCount} refresh token(s).`)
            }
            await client.query("COMMIT")
        } catch (error) {
            await client.query("ROLLBACK")
            throw error
        }
    } finally {
        await client.end()
    }
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
})
