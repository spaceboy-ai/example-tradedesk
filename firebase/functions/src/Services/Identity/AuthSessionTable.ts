import { and, eq, exists, gt, isNull, type SQL } from "drizzle-orm"
import { boolean, index, pgTable, text, timestamp } from "drizzle-orm/pg-core"
import { authRefreshTokensTable } from "../../Data/Identity/AuthRefreshToken.js"
import { identityDb } from "../../Data/IdentityDatabase.js"

/**
 * The auth_sessions table (migration 20261213T120000): one row per built-in
 * auth sign-in session (refresh-token family, the session JWT's `sid`),
 * written when a sign-in completes (after two-factor, never at the first
 * factor) and kept current on each refresh. It is what makes "a recent
 * sign-in" a property of the caller's session rather than of the account,
 * so a stale stolen session cannot ride the owner's fresh sign-in.
 *
 * Defined here in the Identity service surface rather than with baseTable in
 * Data/, like AccessTokenTable.ts: a project refreshed onto this kernel keeps
 * its own Data/, and the services must compile against it.
 * Data/Identity/AuthSession.ts re-exports it for the drift check.
 */
export const authSessionsTable = pgTable(
    "auth_sessions",
    {
        // The family id: the `sid` claim and the refresh token's prefix.
        id: text("id").primaryKey(),
        rowCreatedAt: timestamp("row_created_at", { withTimezone: true }).notNull().defaultNow(),
        rowUpdatedAt: timestamp("row_updated_at", { withTimezone: true }).notNull().defaultNow(),
        authSubject: text("auth_subject").notNull(),
        // When the sign-in that started this session completed; null for a
        // session adopted on refresh (started before this table existed).
        signedInAt: timestamp("signed_in_at", { withTimezone: true }),
        // Started by a password reset by email (a RECOVERY code or link).
        viaRecovery: boolean("via_recovery").notNull().default(false),
        // Set when that reset's one password write was used.
        passwordResetUsedAt: timestamp("password_reset_used_at", { withTimezone: true }),
        // sha256 of the family's newest refresh token: lets a password
        // change sign out every other session and keep this one.
        refreshTokenHash: text("refresh_token_hash").notNull(),
    },
    (table) => [index("auth_sessions_auth_subject_idx").on(table.authSubject)],
)

export type AuthSessionRow = typeof authSessionsTable.$inferSelect

/** How recent a session's sign-in must be for step-up actions (password, long-lived tokens). */
export const RECENT_SIGN_IN_MS = 10 * 60 * 1000

/**
 * The session is still live: its newest refresh token is not revoked. Every
 * way a session ends (sign-out, a password change elsewhere, refresh-token
 * reuse, account-takeover protection) stamps revoked_at on its refresh
 * tokens, so an ended session never counts, even inside its 10 minutes.
 */
export function authSessionIsLive(): SQL {
    return exists(
        identityDb
            .select({ id: authRefreshTokensTable.id })
            .from(authRefreshTokensTable)
            .where(
                and(
                    eq(authRefreshTokensTable.tokenHash, authSessionsTable.refreshTokenHash),
                    eq(authRefreshTokensTable.authSubject, authSessionsTable.authSubject),
                    isNull(authRefreshTokensTable.revokedAt),
                ),
            ),
    )
}

/**
 * True when `sessionId` is a live session of `authSubject` whose sign-in
 * completed within RECENT_SIGN_IN_MS. A session without a row (started
 * before this table existed, or a JWT without `sid`) is never recent, and
 * neither is one that was signed out or revoked (authSessionIsLive).
 */
export async function isRecentSignInSession(
    authSubject: string,
    sessionId: string | undefined,
): Promise<boolean> {
    if (sessionId === undefined) {
        return false
    }
    const [row] = await identityDb
        .select({ id: authSessionsTable.id })
        .from(authSessionsTable)
        .where(
            and(
                eq(authSessionsTable.id, sessionId),
                eq(authSessionsTable.authSubject, authSubject),
                gt(authSessionsTable.signedInAt, new Date(Date.now() - RECENT_SIGN_IN_MS)),
                authSessionIsLive(),
            ),
        )
    return row !== undefined
}
