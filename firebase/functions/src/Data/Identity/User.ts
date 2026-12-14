import { sql } from "drizzle-orm"
import { boolean, check, text, unique } from "drizzle-orm/pg-core"
import { createInsertSchema } from "drizzle-zod"
import { z } from "zod"
import { baseTable } from "../BaseTable.js"

export const allUserStatuses = ["ACTIVE", "DISABLED"] as const
export type UserStatus = (typeof allUserStatuses)[number]

/** The user's role in their account (the team); see Services/Identity/TeamService.ts. */
export const allAccountRoles = ["OWNER", "MEMBER"] as const

export const usersTable = baseTable(
    "users",
    {
        // References accounts.id by convention only. There is no cross-database
        // foreign key because Identity tables may move to their own database;
        // UserService validates account existence at write time instead.
        accountId: text("account_id").notNull(),
        email: text("email").notNull(),
        displayName: text("display_name").notNull(),
        status: text("status", { enum: allUserStatuses }).notNull(),
        // The identity provider subject (auth_identities id, or the fixed
        // local dev subject). Null until the user first signs in.
        authSubject: text("auth_subject"),
        // References uploads.id by convention only (storage kernel). Set by
        // the Settings avatar flow; null until the user picks an avatar.
        avatarUploadId: text("avatar_upload_id"),
        // True for the app user of a platform test persona (development test
        // sessions; Services/Identity/TestSession.ts). Left out of user lists
        // by default; deleted by `spaceboy app personas reset`.
        isTestPersona: boolean("is_test_persona").notNull().default(false),
        // The user's role in their account (the team). The person who signs
        // up is the OWNER of their own account; invited people join as the
        // invitation says (migration 20261209T120000).
        accountRole: text("account_role", { enum: allAccountRoles }).notNull().default("OWNER"),
    },
    (table) => [
        unique("users_email_unique").on(table.email),
        unique("users_auth_subject_unique").on(table.authSubject),
        // Must match migrations/*.sql exactly for drift-check to stay green.
        check("users_status_check", sql`${table.status} IN ('ACTIVE', 'DISABLED')`),
        check("users_account_role_check", sql`${table.accountRole} IN ('OWNER', 'MEMBER')`),
    ],
)

export type User = typeof usersTable.$inferSelect
export type NewUser = typeof usersTable.$inferInsert

export const userInsertSchema = createInsertSchema(usersTable, {
    email: (schema) => schema.trim().toLowerCase().pipe(z.string().email()),
    displayName: (schema) => schema.trim().min(1),
}).omit({ id: true, rowCreatedAt: true, rowUpdatedAt: true })

export const userUpdateSchema = userInsertSchema
    .pick({ displayName: true, status: true, avatarUploadId: true })
    .partial()
