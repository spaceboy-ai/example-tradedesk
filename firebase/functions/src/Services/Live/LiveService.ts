import { createHash } from "node:crypto"
import { DocumentNode, Kind, OperationTypeNode, parse, SelectionNode } from "graphql"
import type { BaseApolloServer } from "../../Graphql/GraphqlServer.js"
import { getLiveRelayWrapper } from "../../DependencyWrappers/LiveRelayWrapper/index.js"
import { Actor, Principal } from "../../Utils/Principal.js"
import { RpcError } from "../../Utils/RpcError.js"
import { credentialMayActAsOperator } from "../Identity/AccessTokenService.js"
import { userService } from "../Identity/UserService.js"
import { LiveConfig, liveConfig } from "./LiveConfig.js"
import {
    LIVE_TICKET_LIFETIME_SECONDS,
    LIVE_TICKET_MAX_LENGTH,
    LIVE_TICKET_MAX_TOPICS,
    isPageOrigin,
    isRelayTopicName,
    isRelayUserId,
    newLiveTicketId,
    signLiveTicket,
} from "./LiveTicketSigner.js"
import {
    LIVE_TOPIC_ID_PATTERN,
    LIVE_TOPIC_KEY_PATTERN,
    LiveTopicRegistry,
    LiveTopicRule,
} from "./LiveTopicRules.js"
import { liveTopics } from "./LiveTopics.js"

/** The relay's data limit per message; larger results go out as "changed". */
export const LIVE_MAX_DATA_BYTES = 16 * 1024

/** A topic as a page asks for it: a declared key, and a resource id for memberOnly topics. */
export interface LiveTopicRequest {
    key: string
    resourceId?: string | null
}

/**
 * A topic as server code publishes to it: the declared key and the id its
 * rule is scoped by (userId for ownData, accountId for accountData,
 * resourceId for memberOnly, none for app-wide topics).
 */
export interface LiveTopicRef {
    key: string
    userId?: string
    accountId?: string
    resourceId?: string
}

export interface LiveTopicGrant {
    key: string
    resourceId?: string
    /** The relay topic name, as the stream's events carry it. */
    topic: string
}

export interface LiveTicketResult {
    /** The relay stream to open (EventSource), ticket included. */
    url: string
    ticket: string
    expiresTime: Date
    topics: LiveTopicGrant[]
}

let registryOverride: LiveTopicRegistry | undefined

/** Test-only: replaces the app's registry (pass undefined to restore it). */
export function setLiveTopicsForTests(registry: LiveTopicRegistry | undefined): void {
    registryOverride = registry
}

function registry(): LiveTopicRegistry {
    return registryOverride ?? liveTopics
}

function declaredRule(key: string): LiveTopicRule {
    if (!LIVE_TOPIC_KEY_PATTERN.test(key)) {
        throw new RpcError(
            "INVALID_ARGUMENT",
            'A live topic key is a lowercase letter, then letters, digits or "-".',
        )
    }
    const topics = registry()
    if (!Object.hasOwn(topics, key)) {
        throw new RpcError(
            "PERMISSION_DENIED",
            `"${key}" is not a declared live topic. Declare it in Services/Live/LiveTopics.ts (docs/live.md).`,
        )
    }
    return topics[key]!
}

function requireTopicId(value: string | undefined | null, what: string): string {
    if (typeof value !== "string" || !LIVE_TOPIC_ID_PATTERN.test(value)) {
        throw new RpcError("INVALID_ARGUMENT", `${what} must be 1 to 100 letters, digits, "_" or "-".`)
    }
    return value
}

/** The relay topic name for a key and the id its rule is scoped by. */
function topicName(
    key: string,
    rule: LiveTopicRule,
    ids: { userId?: string; accountId?: string; resourceId?: string },
): string {
    let name: string
    switch (rule.kind) {
        case "ownData":
            name = `${key}:u:${requireTopicId(ids.userId, "The user id")}`
            break
        case "accountData":
            name = `${key}:a:${requireTopicId(ids.accountId, "The account id")}`
            break
        case "memberOnly":
            name = `${key}:r:${requireTopicId(ids.resourceId, "The resource id")}`
            break
        case "operatorOnly":
            name = `${key}:op:${operatorConfigTag()}`
            break
        case "workspaceShared":
            name = workspaceSharedIsOperatorsOnly() ? `${key}:op:${operatorConfigTag()}` : `${key}:app`
            break
        default:
            name = `${key}:app`
    }
    if (!isRelayTopicName(name)) {
        throw new RpcError("INVALID_ARGUMENT", "That live topic name is too long.")
    }
    return name
}

/** Only the id the rule is scoped by may be given; anything else is a mistake worth failing loudly on. */
function assertOnlyScopeId(ref: LiveTopicRef, rule: LiveTopicRule): void {
    const given = (["userId", "accountId", "resourceId"] as const).filter((field) => ref[field] !== undefined)
    const expected =
        rule.kind === "ownData"
            ? "userId"
            : rule.kind === "accountData"
              ? "accountId"
              : rule.kind === "memberOnly"
                ? "resourceId"
                : undefined
    const wrong = given.filter((field) => field !== expected)
    if (wrong.length > 0) {
        throw new RpcError(
            "INVALID_ARGUMENT",
            `Live topic "${ref.key}" is ${rule.kind}; it takes ${expected ?? "no id"}, not ${wrong.join(", ")}.`,
        )
    }
}

/**
 * A short hash of OPERATOR_EMAILS. Operator topics (and workspaceShared ones
 * while WORKSPACE_SHARED_ACCESS=operators) carry it in their name, so after
 * the operator list or the access mode changes (a redeploy), publishes go to
 * a new name and streams opened under the old configuration receive nothing.
 */
function operatorConfigTag(): string {
    const emails = (process.env.OPERATOR_EMAILS ?? "")
        .split(",")
        .map((email) => email.trim().toLowerCase())
        .filter((email) => email !== "")
        .sort()
    return createHash("sha256").update(emails.join(",")).digest("hex").slice(0, 12)
}

function workspaceSharedIsOperatorsOnly(): boolean {
    return process.env.WORKSPACE_SHARED_ACCESS === "operators"
}

/**
 * The live kernel (docs/live.md): tickets for pages to follow declared
 * topics, and publishes after writes commit. Off and inert unless the
 * platform staged LIVE_URL, LIVE_PUBLISH_KEY and LIVE_TICKET_KEY (the LIVE
 * capability): then liveTicket answers null and every publish and
 * disconnect returns at once.
 */
class LiveService {
    /** Whether live updates are on for this environment. */
    isEnabled(): boolean {
        return liveConfig() !== undefined
    }

    /**
     * Checks every requested topic against its declared rule for this caller
     * and signs one ticket for all of them. Refuses the whole request if any
     * topic is refused. Null when live updates are off (after the checks, so
     * the sandbox reports the same mistakes a deploy would).
     *
     * `origin` is the request's Origin header. A browser always sends one;
     * the ticket is bound to it. A request without one gets a native ticket
     * (`o: null`), which the relay opens only for a request that also has no
     * Origin, and only a signed-in application user may get one.
     */
    async mintTicket(request: {
        principal: Principal | undefined
        actor: () => Promise<Actor>
        origin: string | undefined
        topics: readonly LiveTopicRequest[]
    }): Promise<LiveTicketResult | null> {
        const { principal } = request
        const origin = ticketOrigin(principal, request.origin)
        if (request.topics.length === 0 || request.topics.length > LIVE_TICKET_MAX_TOPICS) {
            throw new RpcError("INVALID_ARGUMENT", `Ask for 1 to ${LIVE_TICKET_MAX_TOPICS} live topics.`)
        }
        const isOperator = async (): Promise<boolean> =>
            principal !== undefined &&
            credentialMayActAsOperator(principal) &&
            (await request.actor()).isOperator
        const grants = new Map<string, LiveTopicGrant>()
        for (const asked of request.topics) {
            const rule = declaredRule(asked.key)
            const resourceId = asked.resourceId ?? undefined
            if (rule.kind !== "memberOnly" && resourceId !== undefined) {
                throw new RpcError("INVALID_ARGUMENT", `Live topic "${asked.key}" takes no resourceId.`)
            }
            await this.admit({
                key: asked.key,
                rule,
                principal,
                resourceId,
                isOperator,
                actor: request.actor,
            })
            const topic = topicName(asked.key, rule, {
                userId: principal?.userId,
                accountId: principal?.accountId,
                resourceId,
            })
            grants.set(topic, { key: asked.key, resourceId, topic })
        }
        const config = liveConfig()
        if (config === undefined) {
            return null
        }
        const userId = principal?.userId ?? ""
        if (!isRelayUserId(userId)) {
            throw new RpcError("FAILED_PRECONDITION", "This user id cannot be used for live updates.")
        }
        const expiresAtSeconds = Math.floor(Date.now() / 1000) + LIVE_TICKET_LIFETIME_SECONDS
        const ticket = signLiveTicket(config.ticketKey, {
            deploySlug: config.deploySlug,
            userId,
            topics: [...grants.keys()],
            origin,
            expiresAtSeconds,
            ticketId: newLiveTicketId(),
        })
        if (ticket.length > LIVE_TICKET_MAX_LENGTH) {
            throw new RpcError("INVALID_ARGUMENT", "Too many live topics in one ticket; ask for fewer.")
        }
        return {
            url: `${config.url}/subscribe?ticket=${encodeURIComponent(ticket)}`,
            ticket,
            expiresTime: new Date(expiresAtSeconds * 1000),
            topics: [...grants.values()],
        }
    }

    /** The topic's declared rule for this caller (throws to refuse). */
    private async admit(request: {
        key: string
        rule: LiveTopicRule
        principal: Principal | undefined
        resourceId: string | undefined
        isOperator: () => Promise<boolean>
        actor: () => Promise<Actor>
    }): Promise<void> {
        const { key, rule, principal } = request
        if (rule.kind === "publicField") {
            return
        }
        if (principal === undefined) {
            throw new RpcError("UNAUTHENTICATED", `Sign in to follow "${key}".`)
        }
        if (principal.isGuest === true && !rule.guests) {
            throw new RpcError(
                "PERMISSION_DENIED",
                `"${key}" is not available to guest sessions. Sign in with an account.`,
            )
        }
        const operatorsOnly =
            rule.kind === "operatorOnly" ||
            (rule.kind === "workspaceShared" && workspaceSharedIsOperatorsOnly())
        if (operatorsOnly && !(await request.isOperator())) {
            throw new RpcError("PERMISSION_DENIED", `"${key}" is available to this app's operators only.`)
        }
        switch (rule.kind) {
            case "ownData":
                if (principal.userId === undefined) {
                    throw new RpcError("UNAUTHENTICATED", `Following "${key}" needs an application user.`)
                }
                return
            case "accountData":
                if (principal.accountId === undefined) {
                    throw new RpcError("UNAUTHENTICATED", `Following "${key}" needs an account.`)
                }
                return
            case "memberOnly": {
                const resourceId = requireTopicId(request.resourceId, `The resourceId for "${key}"`)
                let admitted: unknown
                try {
                    admitted = await rule.check!({ resourceId, principal, actor: await request.actor() })
                } catch (error) {
                    if (!(error instanceof RpcError)) {
                        console.error(`[Live] the check for "${key}" failed`, error)
                    }
                    admitted = false
                }
                if (admitted !== true) {
                    // The same answer whether or not the resource exists.
                    throw new RpcError("PERMISSION_DENIED", `You cannot follow "${key}" for that resource.`)
                }
                return
            }
            default:
                return
        }
    }

    /**
     * Tells everyone following the topic that it changed; their pages
     * refetch through the GraphQL gate. Call it after the write commits.
     * Throws only for a programming mistake (an undeclared key, or the wrong
     * id for the topic's rule), never for the relay.
     */
    async publish(ref: LiveTopicRef): Promise<void> {
        const rule = declaredRule(ref.key)
        assertOnlyScopeId(ref, rule)
        const topic = topicName(ref.key, rule, ref)
        const config = liveConfig()
        if (config === undefined) {
            return
        }
        await getLiveRelayWrapper().publish(relayTarget(config), { topic })
    }

    /**
     * Runs a GraphQL query through the gate and sends its result with the
     * change, so followers need not refetch. Rows go out only where every
     * follower may read them (docs/live.md):
     *
     * - publicField / workspaceShared topics: every root field app-wide (only
     *   publicField for a publicField topic), no arguments or variables, and
     *   run as a NEUTRAL caller (no session, or no user, account, email or
     *   operator role, a guest when the topic admits guests), never as the
     *   publisher, so caller-dependent fields fail and fall back;
     * - ownData topics: the caller is the topic's user, no operator-only fields.
     *
     * Everything else (team, member, operator and signal topics, another
     * user's topic, a failed or oversized result, a mutation) goes out as
     * "changed".
     */
    async publishQuery(
        context: { readonly principal: Principal | undefined },
        ref: LiveTopicRef,
        query: string,
        variables: Record<string, unknown> = {},
    ): Promise<void> {
        const rule = declaredRule(ref.key)
        assertOnlyScopeId(ref, rule)
        const topic = topicName(ref.key, rule, ref)
        const config = liveConfig()
        if (config === undefined) {
            return
        }
        const data = await rowsFor({ rule, ref, principal: context.principal, query, variables })
        await getLiveRelayWrapper().publish(
            relayTarget(config),
            data === undefined ? { topic } : { topic, data },
        )
    }

    /**
     * Closes the user's live streams in this environment (sign-out, session
     * revocation, a team or membership change), so every page reconnects
     * through liveTicket and its rules again. Never throws.
     */
    async disconnectUser(userId: string): Promise<void> {
        const config = liveConfig()
        if (config === undefined || userId === "" || !isRelayUserId(userId)) {
            return
        }
        await getLiveRelayWrapper().disconnectUser(relayTarget(config), userId)
    }

    /** disconnectUser for the application user of a sign-in identity. Never throws. */
    async disconnectAuthSubject(authSubject: string): Promise<void> {
        if (!this.isEnabled()) {
            return
        }
        try {
            const user = await userService.getUserByAuthSubject(authSubject)
            if (user !== undefined) {
                await this.disconnectUser(user.id)
            }
        } catch (error) {
            console.warn(
                `[Live] could not close a signed-out user's streams: ${error instanceof Error ? error.message : String(error)}`,
            )
        }
    }
}

function relayTarget(config: LiveConfig): { url: string; publishKey: string } {
    return { url: config.url, publishKey: config.publishKey }
}

function ticketOrigin(principal: Principal | undefined, origin: string | undefined): string | null {
    if (origin !== undefined) {
        if (!isPageOrigin(origin)) {
            throw new RpcError(
                "INVALID_ARGUMENT",
                "Live tickets are issued only to a page origin (https://host).",
            )
        }
        return origin
    }
    // No Origin header: a native app. Never for guests or anonymous callers,
    // and never a wildcard.
    if (principal?.userId === undefined || principal.isGuest === true) {
        throw new RpcError(
            "PERMISSION_DENIED",
            "Live tickets without an Origin header are issued only to signed-in native apps.",
        )
    }
    return null
}

/** The result to send with the change, or undefined to send "changed". */
async function rowsFor(request: {
    rule: LiveTopicRule
    ref: LiveTopicRef
    principal: Principal | undefined
    query: string
    variables: Record<string, unknown>
}): Promise<unknown> {
    const { rule, principal } = request
    const key = request.ref.key
    const changedOnly = (why: string): undefined => {
        console.warn(`[Live] publishQuery for "${key}" ${why}; sent "changed"`)
        return undefined
    }
    if (rule.kind === "ownData") {
        if (principal?.userId === undefined || principal.userId !== request.ref.userId) {
            return undefined
        }
    } else if (rule.kind !== "publicField" && rule.kind !== "workspaceShared") {
        return undefined
    }
    const shape = queryShape(request.query)
    if (shape === undefined) {
        return changedOnly("needs one query operation")
    }
    const { getRootFieldAuthorization } = await import("../../Graphql/GraphqlResolvers.js")
    const rules = getRootFieldAuthorization().Query ?? {}
    const scopeOf = (field: string): string | undefined =>
        Object.hasOwn(rules, field) ? rules[field]!.scope : undefined
    let runAs: Principal | undefined
    if (rule.kind === "ownData") {
        // Rows reach every stream of this user, including ones opened with a
        // personal access token that is not an operator token: never
        // operator-only fields.
        if ([...shape.rootFields].some((field) => scopeOf(field) === undefined || scopeOf(field) === "all")) {
            return changedOnly("selects operator-only fields")
        }
        runAs = principal
    } else {
        const allowed = rule.kind === "publicField" ? ["public"] : ["public", "workspace"]
        if (![...shape.rootFields].every((field) => allowed.includes(scopeOf(field) ?? ""))) {
            return changedOnly("selects fields that are not app-wide")
        }
        // An argument can be the access check itself (checkoutSession(id):
        // the id is the capability), so app-wide rows come only from
        // queries without arguments or variables.
        if (shape.hasArguments) {
            return changedOnly("passes arguments; app-wide rows come only from argument-free queries")
        }
        // Never as the publisher: as nobody in particular. Fields whose
        // answer depends on the caller fail without a user and fall back to
        // "changed"; a guest topic runs as a guest, so the gate refuses
        // fields closed to guests.
        runAs = rule.kind === "publicField" ? undefined : neutralPrincipal(rule.guests)
    }
    const { buildPendingGraphqlServer, GraphqlRequestContext } =
        await import("../../Graphql/GraphqlServer.js")
    serverForPublishing ??= buildPendingGraphqlServer().apolloServer
    try {
        const response = await serverForPublishing.executeOperation(
            { query: request.query, variables: request.variables },
            { contextValue: new GraphqlRequestContext(runAs) },
        )
        if (response.body.kind !== "single") {
            return undefined
        }
        const result = response.body.singleResult
        if (result.errors !== undefined || result.data == null) {
            return changedOnly("did not run cleanly for every follower")
        }
        if (Buffer.byteLength(JSON.stringify(result.data), "utf8") > LIVE_MAX_DATA_BYTES) {
            return changedOnly(`produced more than ${LIVE_MAX_DATA_BYTES} bytes`)
        }
        return result.data
    } catch (error) {
        return changedOnly(`failed (${error instanceof Error ? error.message : String(error)})`)
    }
}

/** A signed-in caller with no user, account, email or operator role. */
function neutralPrincipal(guest: boolean): Principal {
    return { authSubject: "live:any-follower", email: "", isGuest: guest }
}

/** Built on the first publishQuery (a type-only import above; the module loads lazily to avoid an import cycle). */
let serverForPublishing: BaseApolloServer | undefined

/**
 * The root field names of a document's single query operation, and whether
 * it passes any argument or declares any variable; undefined for anything
 * but one query operation.
 */
function queryShape(query: string): { rootFields: Set<string>; hasArguments: boolean } | undefined {
    let document: DocumentNode
    try {
        document = parse(query)
    } catch {
        return undefined
    }
    const operations = document.definitions.filter(
        (definition) => definition.kind === Kind.OPERATION_DEFINITION,
    )
    const operation = operations[0]
    if (
        operations.length !== 1 ||
        operation?.kind !== Kind.OPERATION_DEFINITION ||
        operation.operation !== OperationTypeNode.QUERY
    ) {
        return undefined
    }
    const fragments = new Map<string, readonly SelectionNode[]>()
    for (const definition of document.definitions) {
        if (definition.kind === Kind.FRAGMENT_DEFINITION) {
            fragments.set(definition.name.value, definition.selectionSet.selections)
        }
    }
    const rootFields = new Set<string>()
    let hasArguments = (operation.variableDefinitions?.length ?? 0) > 0
    const visited = new Set<string>()
    const walk = (selections: readonly SelectionNode[], atRoot: boolean): void => {
        for (const selection of selections) {
            if (selection.kind === Kind.FIELD) {
                if (atRoot) rootFields.add(selection.name.value)
                if ((selection.arguments?.length ?? 0) > 0) hasArguments = true
                if (selection.selectionSet !== undefined) walk(selection.selectionSet.selections, false)
            } else if (selection.kind === Kind.INLINE_FRAGMENT) {
                walk(selection.selectionSet.selections, atRoot)
            } else {
                const visitKey = `${atRoot ? "root" : "nested"}:${selection.name.value}`
                if (!visited.has(visitKey)) {
                    visited.add(visitKey)
                    walk(fragments.get(selection.name.value) ?? [], atRoot)
                }
            }
        }
    }
    walk(operation.selectionSet.selections, true)
    return { rootFields, hasArguments }
}

export const liveService = new LiveService()
