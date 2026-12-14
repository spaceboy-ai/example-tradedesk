import { eq, ilike, inArray, sql } from "drizzle-orm"
import { accountsTable } from "../../Data/Identity/Account.js"
import { identityDb } from "../../Data/IdentityDatabase.js"
import { User, userInsertSchema, usersTable, UserStatus, userUpdateSchema } from "../../Data/Identity/User.js"
import {
    ConnectionParameters,
    getRowByIdOrThrow,
    idempotentInsertAndGet,
    listRows,
    ListRowsResult,
    orderedBatchLoadRowsByIds,
    updateRowReturning,
} from "../../Data/Utils/index.js"
import { ValueOrError } from "../../Utils/DataLoaderUtils.js"
import { RpcError } from "../../Utils/RpcError.js"
import { accountService } from "./AccountService.js"
import { Actor } from "../../Utils/Principal.js"

/**
 * users.is_test_persona (migration 20261202T120000), by column name: a
 * project refreshed onto this kernel keeps its own Data/Identity/User.ts,
 * which may not declare it yet.
 */
const isTestPersonaColumn = sql<boolean>`${usersTable}."is_test_persona"`
class UserService {
    async createUser(request: CreateUserRequest): Promise<User> {
        const newUser = userInsertSchema.parse({ ...request.fields, status: "ACTIVE" })

        // account_id has no foreign key (domains may split into separate
        // databases), so the service layer enforces referential integrity.
        await accountService.getAccountByIdOrThrow(newUser.accountId)

        return await idempotentInsertAndGet(identityDb, usersTable, newUser, request.idempotencyKey)
    }

    /**
     * Updates a user. A user may change their own display name and avatar;
     * changing someone else's row, or anyone's status, takes an operator
     * (per-resource authorization, layer 2 of docs/authorization.md).
     */
    async updateUser(request: UpdateUserRequest): Promise<User> {
        const updateValue = userUpdateSchema.parse(withoutNullProperties(request.fields))
        if (!request.actor.isOperator) {
            requireSelf(request.actor, request.objectId)
            if (updateValue.status !== undefined) {
                throw new RpcError("PERMISSION_DENIED", "Only an operator may change a user's status.")
            }
        }
        return await updateRowReturning(identityDb, usersTable, request.objectId, updateValue)
    }

    /**
     * Reads a user for a caller: their own row, or any row for an operator.
     * Internal callers that already hold an authorized id use
     * getUserByIdOrThrow.
     */
    async getUserForActor(userId: string, actor: Actor): Promise<User> {
        if (!actor.isOperator) {
            requireSelf(actor, userId)
        }
        return await this.getUserByIdOrThrow(userId)
    }

    async getUserByIdOrThrow(userId: string): Promise<User> {
        return await getRowByIdOrThrow(identityDb, usersTable, userId)
    }

    async getUserByAuthSubject(authSubject: string): Promise<User | undefined> {
        const [user] = await identityDb
            .select()
            .from(usersTable)
            .where(eq(usersTable.authSubject, authSubject))
        return user
    }

    async getUserByEmail(email: string): Promise<User | undefined> {
        const [user] = await identityDb
            .select()
            .from(usersTable)
            .where(eq(usersTable.email, email.trim().toLowerCase()))
        return user
    }

    /**
     * Links an identity-provider subject to its application user, creating the
     * user (and a personal account) on first sign-in. Used by both the local
     * dev auto-provisioning path and the built-in auth token mint path.
     */
    async linkOrCreateUserForAuthSubject(request: LinkOrCreateUserRequest): Promise<User> {
        const existingBySubject = await this.getUserByAuthSubject(request.authSubject)
        if (existingBySubject !== undefined) {
            return existingBySubject
        }

        const existingByEmail = await this.getUserByEmail(request.email)
        if (existingByEmail !== undefined) {
            if (existingByEmail.authSubject !== null) {
                throw new RpcError(
                    "FAILED_PRECONDITION",
                    `User ${existingByEmail.id} is already linked to a different auth subject.`,
                )
            }
            return await updateRowReturning(identityDb, usersTable, existingByEmail.id, {
                authSubject: request.authSubject,
            })
        }

        const displayName = request.displayName ?? request.email
        const account = await accountService.createAccount({
            idempotencyKey: `${request.idempotencyKey}:account`,
            fields: { name: request.accountName ?? displayName },
        })
        const newUser = userInsertSchema.parse({
            accountId: account.id,
            email: request.email,
            displayName,
            status: "ACTIVE",
            authSubject: request.authSubject,
            isTestPersona: request.isTestPersona === true,
        })
        const user = await idempotentInsertAndGet(
            identityDb,
            usersTable,
            newUser,
            `${request.idempotencyKey}:user`,
        )
        if (request.isTestPersona === true) {
            // By column name: a project refreshed onto this kernel may not have
            // the column in its own Data/Identity/User.ts (the migration adds it).
            await identityDb.execute(
                sql`update ${usersTable} set "is_test_persona" = true where ${usersTable.id} = ${user.id}`,
            )
        }
        return user
    }

    /**
     * Deletes a test persona's user and, when nobody else is in it, its
     * personal account. Refuses any user that is not a test persona.
     */
    async deleteTestPersonaUser(userId: string): Promise<void> {
        const [user] = await identityDb
            .select({ accountId: usersTable.accountId, isTestPersona: isTestPersonaColumn })
            .from(usersTable)
            .where(eq(usersTable.id, userId))
        if (user === undefined) {
            return
        }
        if (user.isTestPersona !== true) {
            throw new RpcError("PERMISSION_DENIED", "Only a test persona's user can be reset.")
        }
        await identityDb.delete(usersTable).where(eq(usersTable.id, userId))
        const [remaining] = await identityDb
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(eq(usersTable.accountId, user.accountId))
            .limit(1)
        if (remaining === undefined) {
            await identityDb.delete(accountsTable).where(eq(accountsTable.id, user.accountId))
        }
    }

    async listUsers(request: ListUsersRequest): Promise<ListRowsResult<User>> {
        const filters = request.filters
        return await listRows(identityDb, usersTable, request.connection, {
            filters: [
                filters?.email ? ilike(usersTable.email, `%${filters.email}%`) : undefined,
                filters?.displayName ? ilike(usersTable.displayName, `%${filters.displayName}%`) : undefined,
                filters?.statuses && filters.statuses.length > 0
                    ? inArray(usersTable.status, filters.statuses)
                    : undefined,
                // Test personas (development test sessions) are not people:
                // left out of user lists and counts unless asked for.
                filters?.includeTestPersonas === true ? undefined : sql`${isTestPersonaColumn} = false`,
            ],
            sortColumnKeys: ["email", "displayName", "status", "rowCreatedAt"],
        })
    }

    /**
     * Batch-loads users by id preserving order, for dataloaders.
     */
    async orderedBatchLoadUsersByIds(ids: readonly string[]): Promise<ValueOrError<User>[]> {
        return await orderedBatchLoadRowsByIds(identityDb, usersTable, ids)
    }
}

function requireSelf(actor: Actor, userId: string): void {
    if (actor.userId === undefined || actor.userId !== userId) {
        throw new RpcError("PERMISSION_DENIED", "You may only read or change your own user.")
    }
}

/**
 * GraphQL optional input fields arrive as null; drop them so partial updates
 * only touch the fields the caller actually provided.
 */
function withoutNullProperties<T extends Record<string, unknown>>(value: T): Partial<T> {
    return Object.fromEntries(
        Object.entries(value).filter(([, entryValue]) => entryValue !== null && entryValue !== undefined),
    ) as Partial<T>
}

export const userService = new UserService()

export interface CreateUserRequest {
    idempotencyKey: string
    fields: {
        accountId: string
        email: string
        displayName: string
    }
}

export interface UpdateUserRequest {
    objectId: string
    idempotencyKey: string
    /** Who is asking: the user themselves, or an operator. */
    actor: Actor
    fields: {
        displayName?: string | null
        status?: UserStatus | null
        avatarUploadId?: string | null
    }
}

export interface LinkOrCreateUserRequest {
    authSubject: string
    email: string
    displayName?: string
    accountName?: string
    idempotencyKey: string
    /** A platform test persona's user (TestSession.ts): marked on the row. */
    isTestPersona?: boolean
}

export interface ListUsersRequest {
    connection: ConnectionParameters
    filters?: {
        email?: string | null
        displayName?: string | null
        statuses?: UserStatus[] | null
        /** Test persona users are left out unless this is true. */
        includeTestPersonas?: boolean | null
    } | null
}
