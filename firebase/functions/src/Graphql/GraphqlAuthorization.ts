import { credentialMayActAsOperator } from "../Services/Identity/AccessTokenService.js"
import { operatorService } from "../Services/Identity/OperatorService.js"
import { Principal } from "../Utils/Principal.js"
import { RpcError } from "../Utils/RpcError.js"

/**
 * Root-field authorization rules (docs/authorization.md).
 *
 * Every root Query and Mutation field declares who may call it. The gate in
 * GraphqlServer.ts enforces the declaration before any resolver runs and
 * refuses a field that has none, so a field added without a rule is closed
 * to everyone, and test/Graphql/RootFieldAuthorizationTest.ts fails the
 * build for it.
 *
 * A domain declares its rules next to its resolvers
 * (`export const xyzAuthorization: RootFieldAuthorization`) and registers
 * them in GraphqlResolvers.ts, with one of the constructors below:
 *
 * - publicField(reason): no sign-in. Only for data that is safe for anyone
 *   on the internet.
 * - ownData(...): signed-in; the resolver takes the user from
 *   `context.principal` and the service returns or changes only that user's
 *   own rows.
 * - accountData(...): signed-in; the resolver takes the account from
 *   `context.principal.accountId` and the service returns or changes only
 *   that account's rows. Everyone in the account (the team) shares them.
 * - memberOnly(check, ...): signed-in; the field names a resource by id and
 *   the service method named in `check` refuses callers who are not a member
 *   (or lack the role) of that resource.
 * - stateless(...): signed-in; returns no stored data (for example a create
 *   form's schema).
 * - workspaceShared(reason, ...): APP-WIDE. Every signed-in user of the app
 *   (anyone on the internet who signs up) sees and changes the same rows.
 *   Never for a person's, family's or team's data: that is accountData().
 *   Only for data that really belongs to the whole app (a public catalog,
 *   the app's one integration). WORKSPACE_SHARED_ACCESS=operators closes
 *   these fields to everyone but operators.
 * - operatorOnly(): the app's operators (OPERATOR_EMAILS); nobody by default.
 *   The only rule for a field that reads across users or accounts.
 *
 * Guests (anonymous sessions) pass only rules declared with `guests: true`.
 */
export type RootFieldAccess = "public" | "signed-in" | "operator"
export type RootFieldScope = "public" | "own" | "account" | "member" | "stateless" | "workspace" | "all"

export interface RootFieldRule {
    access: RootFieldAccess
    /** What the caller can reach through the field once the gate lets them in. */
    scope: RootFieldScope
    /** Whether an anonymous (guest) session may call the field. */
    guests: boolean
    /** Why the rule is right: the reason, or the service check that enforces it. */
    note: string
}

export interface RootFieldAuthorization {
    Query?: Record<string, RootFieldRule>
    Mutation?: Record<string, RootFieldRule>
}

interface GuestOption {
    guests?: boolean
}

export function publicField(reason: string): RootFieldRule {
    return { access: "public", scope: "public", guests: true, note: reason }
}

export function ownData(options?: GuestOption): RootFieldRule {
    return {
        access: "signed-in",
        scope: "own",
        guests: options?.guests ?? false,
        note: "Scoped to the caller's own rows from context.principal.",
    }
}

export function accountData(options?: GuestOption): RootFieldRule {
    return {
        access: "signed-in",
        scope: "account",
        guests: options?.guests ?? false,
        note: "Scoped to the caller's account (the team) from context.principal.accountId.",
    }
}

export function memberOnly(check: string, options?: GuestOption): RootFieldRule {
    return { access: "signed-in", scope: "member", guests: options?.guests ?? false, note: check }
}

export function stateless(options?: GuestOption): RootFieldRule {
    return {
        access: "signed-in",
        scope: "stateless",
        guests: options?.guests ?? false,
        note: "Returns no stored data.",
    }
}

/**
 * APP-WIDE: every signed-in user of the app sees this. Not for team data
 * (accountData() and Services/Identity/AccountScope.ts); see the rule list above.
 */
export function workspaceShared(reason: string, options?: GuestOption): RootFieldRule {
    return { access: "signed-in", scope: "workspace", guests: options?.guests ?? false, note: reason }
}

export function operatorOnly(): RootFieldRule {
    return {
        access: "operator",
        scope: "all",
        guests: false,
        note: "Reads or writes across users or accounts.",
    }
}

/** Introspection is public; these never reach a resolver of ours. */
const introspectionRootFields = new Set<string>(["__schema", "__type"])

export type RootOperationType = "Query" | "Mutation"

function ruleFor(
    authorization: RootFieldAuthorization,
    operationType: RootOperationType,
    fieldName: string,
): RootFieldRule | undefined {
    const rules = authorization[operationType]
    return rules !== undefined && Object.hasOwn(rules, fieldName) ? rules[fieldName] : undefined
}

/**
 * Whether every selected root field is public, so the operation may run
 * with no principal at all. One protected field makes the whole operation
 * protected: a public field can never smuggle another through.
 */
export function isPublicSelection(
    authorization: RootFieldAuthorization,
    operationType: RootOperationType,
    fieldNames: Iterable<string>,
): boolean {
    for (const fieldName of fieldNames) {
        if (operationType === "Query" && introspectionRootFields.has(fieldName)) {
            continue
        }
        if (ruleFor(authorization, operationType, fieldName)?.access !== "public") {
            return false
        }
    }
    return true
}

/**
 * Enforces the declared rule of every selected root field for a signed-in
 * caller. Throws request-level PERMISSION_DENIED (HTTP 403) on the first
 * field the caller may not reach. `isOperator` is resolved lazily: only
 * operations that select an operator-gated field pay for the lookup.
 */
export async function authorizeRootFields(request: {
    authorization: RootFieldAuthorization
    operationType: RootOperationType
    fieldNames: Iterable<string>
    principal: Principal
    isOperator?: () => Promise<boolean>
}): Promise<void> {
    const isOperator = request.isOperator ?? (() => operatorService.isOperator(request.principal))
    for (const fieldName of request.fieldNames) {
        if (request.operationType === "Query" && introspectionRootFields.has(fieldName)) {
            continue
        }
        const rule = ruleFor(request.authorization, request.operationType, fieldName)
        if (rule === undefined) {
            // Fail closed: an undeclared field is reachable by nobody.
            throw denied(
                `${request.operationType}.${fieldName} has no declared authorization rule, so it is closed. ` +
                    "Declare one next to its resolver (docs/authorization.md).",
            )
        }
        if (rule.access === "public") {
            continue
        }
        if (request.principal.isGuest === true && !rule.guests) {
            throw denied(`${fieldName} is not available to guest sessions. Sign in with an account.`)
        }
        const operatorsOnly =
            rule.access === "operator" ||
            (rule.scope === "workspace" && process.env.WORKSPACE_SHARED_ACCESS === "operators")
        // A personal access token without `operator: true` is never an
        // operator, whatever OperatorService says (belt and braces for a
        // project that customised it).
        if (operatorsOnly && (!credentialMayActAsOperator(request.principal) || !(await isOperator()))) {
            throw denied(`${fieldName} is available to this app's operators only.`)
        }
    }
}

function denied(message: string): RpcError {
    return new RpcError("PERMISSION_DENIED", message, { requestLevel: true })
}
