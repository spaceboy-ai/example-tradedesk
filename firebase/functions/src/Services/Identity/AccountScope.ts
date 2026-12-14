import { and, eq, getTableName, SQL, Table } from "drizzle-orm"
import { PgColumn } from "drizzle-orm/pg-core"
import { DatabaseOrTransaction, TSelectValue } from "../../Data/Utils/DrizzleUtils.js"
import { RpcError } from "../../Utils/RpcError.js"
import { Principal } from "../../Utils/Principal.js"

/**
 * Shared data (docs/adding-a-domain.md, "Shared data"): rows keyed by
 * account, shared by everyone in it. Three calls, so every domain scopes
 * the same way:
 *
 * - `accountCaller(context.principal)` in the resolver: the caller's user and
 *   account, from the server-side principal (never from arguments). The
 *   account id comes back as a `CallerAccountId`, the only type the next two
 *   calls accept.
 * - `inAccount(table, accountId)` as the list filter.
 * - `getAccountRowOrThrow(db, table, id, accountId)` for every by-id read,
 *   update and delete: NOT_FOUND unless the row is in the caller's account
 *   (the same answer whether the id exists elsewhere or not at all).
 */

declare const callerAccount: unique symbol
/**
 * An account id that came from the server-side principal. Only
 * `accountCaller` produces one, so a client-supplied string cannot be
 * passed to `inAccount` or `getAccountRowOrThrow` by mistake (the compiler
 * refuses a plain `string`). Declare service requests with this type.
 */
export type CallerAccountId = string & { readonly [callerAccount]: true }

/** A table keyed by account: it has `id` and `accountId` columns. */
export type AccountKeyedTable = Table & { id: PgColumn; accountId: PgColumn }

export function accountCaller(principal: Principal | undefined): {
    userId: string
    accountId: CallerAccountId
} {
    const userId = principal?.userId
    const accountId = principal?.accountId
    if (userId === undefined || accountId === undefined) {
        throw new RpcError("UNAUTHENTICATED", "This needs a signed-in user.")
    }
    return { userId, accountId: accountId as CallerAccountId }
}

export function inAccount(table: AccountKeyedTable, accountId: CallerAccountId): SQL {
    return eq(table.accountId, accountId)
}

export async function getAccountRowOrThrow<TTable extends AccountKeyedTable>(
    db: DatabaseOrTransaction,
    table: TTable,
    rowId: string,
    accountId: CallerAccountId,
): Promise<TSelectValue<TTable>> {
    const [row] = (await db
        .select()
        .from(table as Table)
        .where(and(eq(table.id, rowId), eq(table.accountId, accountId)))) as TSelectValue<TTable>[]
    if (row === undefined) {
        throw new RpcError("NOT_FOUND", `No row in ${getTableName(table)} with id ${rowId} in your account.`)
    }
    return row
}
