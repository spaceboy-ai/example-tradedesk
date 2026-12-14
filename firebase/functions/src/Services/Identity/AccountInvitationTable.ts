import crypto from "node:crypto"
import { sql } from "drizzle-orm"
import { check, index, pgTable, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core"

/**
 * The account_invitations table (migration 20261209T120000), defined here in
 * the Identity service surface rather than with baseTable in Data/: a project
 * refreshed onto this kernel keeps its own Data/ and TablePrefix.ts, and
 * TeamService must compile against them. Data/Identity/AccountInvitation.ts
 * re-exports it for the drift check. Accepting always joins as MEMBER, so an
 * invitation carries no role.
 */
export const allAccountRoles = ["OWNER", "MEMBER"] as const
export type AccountRole = (typeof allAccountRoles)[number]

export const allAccountInvitationStatuses = ["PENDING", "ACCEPTED", "REVOKED"] as const
export type AccountInvitationStatus = (typeof allAccountInvitationStatuses)[number]

export const accountInvitationsTable = pgTable(
    "account_invitations",
    {
        // `ainv_<uuid>`, like every baseTable id.
        id: text("id")
            .primaryKey()
            .$default(() => `ainv_${crypto.randomUUID()}`),
        rowCreatedAt: timestamp("row_created_at", { withTimezone: true }).notNull().defaultNow(),
        rowUpdatedAt: timestamp("row_updated_at", { withTimezone: true }).notNull().defaultNow(),
        accountId: text("account_id").notNull(),
        // Lowercased (checked), so the pending index below is case-blind.
        email: text("email").notNull(),
        invitedByUserId: text("invited_by_user_id").notNull(),
        // sha256 of the link's token; the token itself is never stored.
        tokenHash: text("token_hash").notNull(),
        expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
        status: text("status", { enum: allAccountInvitationStatuses }).notNull(),
        acceptedByUserId: text("accepted_by_user_id"),
    },
    (table) => [
        unique("account_invitations_token_hash_unique").on(table.tokenHash),
        index("account_invitations_account_id_idx").on(table.accountId),
        // The daily limits (TeamService) count by inviter and by address.
        index("account_invitations_invited_by_idx").on(table.invitedByUserId, table.rowCreatedAt),
        index("account_invitations_email_idx").on(table.email, table.rowCreatedAt),
        // At most one pending invitation per address per account.
        uniqueIndex("account_invitations_pending_email_unique")
            .on(table.accountId, table.email)
            .where(sql`status = 'PENDING'::text`),
        // Must match migrations/*.sql exactly for drift-check to stay green.
        check("account_invitations_email_lowercase_check", sql`${table.email} = lower(${table.email})`),
        check("account_invitations_status_check", sql`${table.status} IN ('PENDING', 'ACCEPTED', 'REVOKED')`),
    ],
)

export type AccountInvitation = typeof accountInvitationsTable.$inferSelect
