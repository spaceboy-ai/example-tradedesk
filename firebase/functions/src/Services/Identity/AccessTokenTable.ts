import crypto from "node:crypto"
import { sql } from "drizzle-orm"
import { boolean, check, index, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core"

/**
 * The auth_access_tokens and auth_access_token_events tables (migrations
 * 20261211T120000 and 20261212T120000), defined here in the Identity service surface rather than
 * with baseTable in Data/: a project refreshed onto this kernel keeps its own
 * Data/ and TablePrefix.ts, and AccessTokenService must compile against them.
 * Data/Identity/AccessToken.ts re-exports both for the drift check.
 */
export const allAccessTokenRevokedReasons = ["USER", "SESSIONS_REVOKED", "PASSWORD_CHANGED"] as const
export type AccessTokenRevokedReason = (typeof allAccessTokenRevokedReasons)[number]

export const allAccessTokenEvents = ["CREATED", "USED", "REVOKED"] as const
export type AccessTokenEventKind = (typeof allAccessTokenEvents)[number]

export const accessTokensTable = pgTable(
    "auth_access_tokens",
    {
        // `aatk_<uuid>`, like every baseTable id.
        id: text("id")
            .primaryKey()
            .$default(() => `aatk_${crypto.randomUUID()}`),
        rowCreatedAt: timestamp("row_created_at", { withTimezone: true }).notNull().defaultNow(),
        rowUpdatedAt: timestamp("row_updated_at", { withTimezone: true }).notNull().defaultNow(),
        userId: text("user_id").notNull(),
        authSubject: text("auth_subject").notNull(),
        name: text("name").notNull(),
        // sha256 (hex) of the secret; the secret itself is never stored.
        tokenHash: text("token_hash").notNull(),
        displayPrefix: text("display_prefix").notNull(),
        readOnly: boolean("read_only").notNull().default(false),
        operator: boolean("operator").notNull().default(false),
        testPersona: text("test_persona"),
        testPersonaRoles: text("test_persona_roles").array(),
        expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
        lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
        // Where the token was last used (trusted client IP and a truncated
        // User-Agent), stamped with lastUsedAt.
        lastUsedIp: text("last_used_ip"),
        lastUsedUserAgent: text("last_used_user_agent"),
        // The session (refresh-token family, the session JWT's `sid`) it was
        // minted with; null = unknown (older tokens), revoked on any reuse.
        mintedSessionId: text("minted_session_id"),
        revokedAt: timestamp("revoked_at", { withTimezone: true }),
        revokedReason: text("revoked_reason", { enum: allAccessTokenRevokedReasons }),
    },
    (table) => [
        unique("auth_access_tokens_token_hash_unique").on(table.tokenHash),
        index("auth_access_tokens_user_id_idx").on(table.userId),
        index("auth_access_tokens_auth_subject_idx").on(table.authSubject),
        index("auth_access_tokens_minted_session_id_idx").on(table.mintedSessionId),
        // Must match migrations/*.sql exactly for drift-check to stay green.
        check(
            "auth_access_tokens_revoked_reason_check",
            sql`${table.revokedReason} IN ('USER', 'SESSIONS_REVOKED', 'PASSWORD_CHANGED')`,
        ),
    ],
)

export type AccessToken = typeof accessTokensTable.$inferSelect

export const accessTokenEventsTable = pgTable(
    "auth_access_token_events",
    {
        // `aate_<uuid>`, like every baseTable id.
        id: text("id")
            .primaryKey()
            .$default(() => `aate_${crypto.randomUUID()}`),
        rowCreatedAt: timestamp("row_created_at", { withTimezone: true }).notNull().defaultNow(),
        rowUpdatedAt: timestamp("row_updated_at", { withTimezone: true }).notNull().defaultNow(),
        tokenId: text("token_id").notNull(),
        userId: text("user_id").notNull(),
        event: text("event", { enum: allAccessTokenEvents }).notNull(),
        actorUserId: text("actor_user_id"),
        detail: text("detail"),
        // The caller's trusted IP and truncated User-Agent (USED rows).
        ip: text("ip"),
        userAgent: text("user_agent"),
    },
    (table) => [
        index("auth_access_token_events_token_id_idx").on(table.tokenId, table.rowCreatedAt),
        index("auth_access_token_events_user_id_idx").on(table.userId, table.rowCreatedAt),
        check("auth_access_token_events_event_check", sql`${table.event} IN ('CREATED', 'USED', 'REVOKED')`),
    ],
)

export type AccessTokenEvent = typeof accessTokenEventsTable.$inferSelect
