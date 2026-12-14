import crypto from "node:crypto"
import { and, count, desc, eq, gt, isNull, lt, or } from "drizzle-orm"
import { isRecentSignInSession, RECENT_SIGN_IN_MS } from "./AuthSessionTable.js"
import { identityDb } from "../../Data/IdentityDatabase.js"
import { Principal } from "../../Utils/Principal.js"
import { RpcError } from "../../Utils/RpcError.js"
import {
    AccessToken,
    AccessTokenEventKind,
    accessTokenEventsTable,
    AccessTokenRevokedReason,
    accessTokensTable,
} from "./AccessTokenTable.js"
import { appDisplayName } from "../Mail/EmailBrand.js"
import { mailService } from "../Mail/MailService.js"
import { isGuestEmail } from "./GuestIdentity.js"
import { operatorService } from "./OperatorService.js"
import { RequestClient } from "./RequestClient.js"
import { TEST_PERSONA_OPERATOR_ROLE, testSessionsAllowed } from "./TestSession.js"
import { userService } from "./UserService.js"

// The principal of a request made with a personal access token carries the
// token's limits. Declared here rather than in Utils/Principal.ts so a project
// refreshed onto this kernel (where Utils/ is app-owned and not delivered)
// compiles unchanged.
declare module "../../Utils/Principal.js" {
    interface Principal {
        /**
         * Set only when the request presented a personal access token
         * (`sbat_...`). The request runs as the token's user, so every access
         * rule applies unchanged; on top, a read-only token is refused on
         * every mutation, and the operator role needs `operator: true`.
         */
        accessToken?: { id: string; readOnly: boolean; operator: boolean }
        /**
         * The built-in auth sign-in session (refresh-token family) the
         * request's session JWT belongs to: its `sid` claim. A token minted
         * by this request records it, so refresh-token reuse detection for
         * one session revokes only that session's tokens.
         */
        sessionId?: string
    }
}

/** Every personal access token starts with this, so secret scanners can find one. */
export const ACCESS_TOKEN_PREFIX = "sbat_"

export const ACCESS_TOKEN_DEFAULT_DAYS = 90
export const ACCESS_TOKEN_MAX_DAYS = 365
/** Live (unrevoked, unexpired) tokens one user may hold. */
export const ACCESS_TOKEN_MAX_ACTIVE = 50
const ACCESS_TOKEN_NAME_MAX_LENGTH = 80
/** How often a token's use is recorded (last used time and a USED audit row). */
const USE_RECORD_INTERVAL_MS = 15 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
/**
 * Step-up: a read-write token, or one that lives longer than
 * ACCESS_TOKEN_STEP_UP_FREE_DAYS, needs a sign-in (code, password, OAuth)
 * this recent. A stolen session token alone cannot mint a long-lived
 * read-write credential.
 */
export const ACCESS_TOKEN_RECENT_SIGN_IN_MS = RECENT_SIGN_IN_MS
export const ACCESS_TOKEN_STEP_UP_FREE_DAYS = 30
/** A test persona's token lives at most this long (development only). */
export const ACCESS_TOKEN_PERSONA_MAX_DAYS = 7
/** ...and at most this long when it carries the operator role. */
export const ACCESS_TOKEN_OPERATOR_PERSONA_MAX_DAYS = 1
/** The message the app shows (and the code it checks: FAILED_PRECONDITION) to send the person through sign-in again. */
export const ACCESS_TOKEN_SIGN_IN_AGAIN_MESSAGE =
    "Sign in again to create this token: read-write tokens and tokens that last longer than 30 days need a sign-in within the last 10 minutes."

export interface CreatedAccessToken {
    accessToken: AccessToken
    /** The secret, shown once: only its hash is stored. */
    secret: string
}

export type AccessTokenStatus = "ACTIVE" | "EXPIRED" | "REVOKED"

export function accessTokenStatus(token: AccessToken, now = new Date()): AccessTokenStatus {
    if (token.revokedAt !== null) return "REVOKED"
    if (token.expiresAt <= now) return "EXPIRED"
    return "ACTIVE"
}

/** True when the bearer value is a personal access token (not a session JWT). */
export function isAccessTokenSecret(bearer: string): boolean {
    return bearer.startsWith(ACCESS_TOKEN_PREFIX)
}

/**
 * Personal access tokens (docs/clients.md): long-lived bearer credentials for
 * scripts, CLIs, bots and desktop shells.
 *
 * - A token belongs to an app user and a request with it runs AS that user:
 *   the principal is the user's own (same userId, accountId, authSubject), so
 *   ownData, accountData, memberOnly, workspaceShared and operatorOnly apply
 *   exactly as for their sessions. There is no separate kind of principal.
 * - Independent of sessions: a token is not a refresh token and presenting
 *   it never touches auth_refresh_tokens, so a token used from many processes
 *   at once can never trigger the refresh-reuse detection that signs the user
 *   out everywhere. Each token records the sign-in session it was minted
 *   with: when that detection fires for a session, it revokes the tokens
 *   minted with that session (and any token whose session is unknown).
 *   Revoke-everything events (account-takeover protection, a password
 *   change) revoke all of the user's tokens.
 * - Limits on top of the user's: `readOnly` tokens are refused on every
 *   mutation (GraphqlServer.ts); the operator role needs a token minted with
 *   `operator: true` by an operator, and lasts only while the user still is
 *   one. A token cannot mint tokens.
 * - Stored as a SHA-256 hash, shown once, expire (90 days by default, 365 at
 *   most), and audited: CREATED, USED (at most every 15 minutes, with the
 *   caller's IP and User-Agent) and REVOKED rows in auth_access_token_events,
 *   plus a structured log line each.
 */
class AccessTokenService {
    /** Mints a token for the signed-in caller. Refused for guests and for token-authenticated callers. */
    async createAccessToken(request: {
        principal: Principal | undefined
        name: string
        expiresInDays?: number | null
        readOnly?: boolean | null
        operator?: boolean | null
    }): Promise<CreatedAccessToken> {
        const principal = request.principal
        if (principal?.userId === undefined) {
            throw new RpcError("UNAUTHENTICATED", "The request has no authenticated application user.")
        }
        if (principal.isGuest === true || isGuestEmail(principal.email)) {
            throw new RpcError(
                "PERMISSION_DENIED",
                "Guest sessions cannot create access tokens. Sign in with an account.",
            )
        }
        if (principal.accessToken !== undefined) {
            throw new RpcError(
                "PERMISSION_DENIED",
                "An access token cannot create access tokens. Sign in to the app to create one.",
            )
        }
        if (principal.testSession !== undefined && !testSessionsAllowed()) {
            throw new RpcError("PERMISSION_DENIED", "Test sessions are not honoured here.")
        }
        const name = request.name.trim()
        if (name.length === 0 || name.length > ACCESS_TOKEN_NAME_MAX_LENGTH) {
            throw new RpcError(
                "INVALID_ARGUMENT",
                `Give the token a name of 1 to ${ACCESS_TOKEN_NAME_MAX_LENGTH} characters (what uses it).`,
            )
        }
        const operator = request.operator === true
        const readOnly = request.readOnly === true
        // A test persona's token is a development convenience: it must not
        // outlive the short test session by much (TestSession.ts).
        const persona = principal.testSession
        const maxDays =
            persona === undefined
                ? ACCESS_TOKEN_MAX_DAYS
                : operator || persona.roles.includes(TEST_PERSONA_OPERATOR_ROLE)
                  ? ACCESS_TOKEN_OPERATOR_PERSONA_MAX_DAYS
                  : ACCESS_TOKEN_PERSONA_MAX_DAYS
        const days = request.expiresInDays ?? Math.min(ACCESS_TOKEN_DEFAULT_DAYS, maxDays)
        if (!Number.isInteger(days) || days < 1 || days > maxDays) {
            throw new RpcError(
                "INVALID_ARGUMENT",
                persona === undefined
                    ? `expiresInDays must be a whole number from 1 to ${maxDays}.`
                    : `A test persona's token lasts at most ${maxDays} day${maxDays === 1 ? "" : "s"}: expiresInDays must be from 1 to ${maxDays}.`,
            )
        }
        if (operator && !(await operatorService.isOperator(principal))) {
            throw new RpcError("PERMISSION_DENIED", "Only an operator can create an operator token.")
        }
        if (!readOnly || days > ACCESS_TOKEN_STEP_UP_FREE_DAYS) {
            await assertRecentSignIn(principal)
        }
        const user = await userService.getUserByIdOrThrow(principal.userId)
        if (user.status !== "ACTIVE") {
            throw new RpcError("PERMISSION_DENIED", "This user is disabled.")
        }

        const now = new Date()
        const [{ value: active }] = await identityDb
            .select({ value: count() })
            .from(accessTokensTable)
            .where(
                and(
                    eq(accessTokensTable.userId, user.id),
                    isNull(accessTokensTable.revokedAt),
                    gt(accessTokensTable.expiresAt, now),
                ),
            )
        if (active >= ACCESS_TOKEN_MAX_ACTIVE) {
            throw new RpcError(
                "RESOURCE_EXHAUSTED",
                `You already have ${ACCESS_TOKEN_MAX_ACTIVE} active access tokens. Revoke one you no longer use.`,
            )
        }

        const secret = `${ACCESS_TOKEN_PREFIX}${crypto.randomBytes(32).toString("base64url")}`
        const [accessToken] = await identityDb
            .insert(accessTokensTable)
            .values({
                userId: user.id,
                authSubject: principal.authSubject,
                name,
                tokenHash: hashAccessTokenSecret(secret),
                displayPrefix: secret.slice(0, ACCESS_TOKEN_PREFIX.length + 4),
                readOnly,
                operator,
                testPersona: principal.testSession?.persona ?? null,
                testPersonaRoles: principal.testSession?.roles ?? null,
                mintedSessionId: principal.sessionId ?? null,
                expiresAt: new Date(now.getTime() + days * DAY_MS),
            })
            .returning()
        await this.recordEvent(accessToken, "CREATED", {
            actorUserId: user.id,
            detail: describeLimits(accessToken),
        })
        await notifyTokenCreated(user.email, accessToken)
        return { accessToken, secret }
    }

    /** The caller's own tokens, newest first (active, expired and revoked). */
    async listAccessTokens(principal: Principal | undefined): Promise<AccessToken[]> {
        const userId = requireUserId(principal)
        return await identityDb
            .select()
            .from(accessTokensTable)
            .where(eq(accessTokensTable.userId, userId))
            .orderBy(desc(accessTokensTable.rowCreatedAt), desc(accessTokensTable.id))
            .limit(200)
    }

    /** Revokes one of the caller's own tokens. Someone else's token is NOT_FOUND. */
    async revokeAccessToken(request: {
        principal: Principal | undefined
        tokenId: string
    }): Promise<AccessToken> {
        const userId = requireUserId(request.principal)
        const [token] = await identityDb
            .select()
            .from(accessTokensTable)
            .where(and(eq(accessTokensTable.id, request.tokenId), eq(accessTokensTable.userId, userId)))
        if (token === undefined) {
            throw new RpcError("NOT_FOUND", "No such access token.")
        }
        if (token.revokedAt !== null) {
            return token
        }
        const [revoked] = await identityDb
            .update(accessTokensTable)
            .set({ revokedAt: new Date(), revokedReason: "USER", rowUpdatedAt: new Date() })
            .where(and(eq(accessTokensTable.id, token.id), isNull(accessTokensTable.revokedAt)))
            .returning()
        if (revoked === undefined) {
            // Revoked concurrently: report the stored state.
            const [current] = await identityDb
                .select()
                .from(accessTokensTable)
                .where(eq(accessTokensTable.id, token.id))
            return current
        }
        await this.recordEvent(revoked, "REVOKED", { actorUserId: userId, detail: "USER" })
        // Live updates: close the user's streams (one may have been opened
        // with this token); the user's other clients reconnect through
        // liveTicket. Imported lazily: the live kernel imports this module.
        const { liveService } = await import("../Live/LiveService.js")
        await liveService.disconnectUser(userId)
        return revoked
    }

    /**
     * Revokes every live token of an identity: the revoke-everything events
     * (account-takeover protection, a password change), after which nothing
     * minted with any earlier session may survive.
     */
    async revokeAllForAuthSubject(authSubject: string, reason: AccessTokenRevokedReason): Promise<number> {
        const now = new Date()
        const revoked = await identityDb
            .update(accessTokensTable)
            .set({ revokedAt: now, revokedReason: reason, rowUpdatedAt: now })
            .where(and(eq(accessTokensTable.authSubject, authSubject), isNull(accessTokensTable.revokedAt)))
            .returning()
        for (const token of revoked) {
            await this.recordEvent(token, "REVOKED", { actorUserId: null, detail: reason })
        }
        return revoked.length
    }

    /**
     * Refresh-token reuse detected for one sign-in session: revokes the live
     * tokens minted with that session, plus every token whose session is
     * unknown (minted before sessions were recorded, or from a session JWT
     * without a `sid`). Tokens minted from the user's other sessions live
     * on, so a benign reuse (two tabs racing a refresh, a retried request)
     * does not kill every script. With no session id (a refresh token issued
     * before families existed) it revokes them all, as before.
     */
    async revokeForCompromisedSession(authSubject: string, sessionId: string | null): Promise<number> {
        const now = new Date()
        const revoked = await identityDb
            .update(accessTokensTable)
            .set({ revokedAt: now, revokedReason: "SESSIONS_REVOKED", rowUpdatedAt: now })
            .where(
                and(
                    eq(accessTokensTable.authSubject, authSubject),
                    isNull(accessTokensTable.revokedAt),
                    sessionId === null
                        ? undefined
                        : or(
                              isNull(accessTokensTable.mintedSessionId),
                              eq(accessTokensTable.mintedSessionId, sessionId),
                          ),
                ),
            )
            .returning()
        for (const token of revoked) {
            await this.recordEvent(token, "REVOKED", { actorUserId: null, detail: "SESSIONS_REVOKED" })
        }
        return revoked.length
    }

    /**
     * The request principal for a presented token: the token user's own
     * principal plus the token's limits. Throws UNAUTHENTICATED for an
     * unknown, revoked or expired token, a user that is gone or disabled, or a
     * test persona's token where test sessions are not honoured. `client`
     * (RequestClient.ts) is where the request came from, recorded with the
     * use; callers without a request omit it.
     */
    async principalForSecret(secret: string, client?: RequestClient): Promise<Principal> {
        const [token] = await identityDb
            .select()
            .from(accessTokensTable)
            .where(eq(accessTokensTable.tokenHash, hashAccessTokenSecret(secret)))
        const now = new Date()
        if (token === undefined || accessTokenStatus(token, now) !== "ACTIVE") {
            if (token !== undefined) {
                logAccessTokenEvent(token, "REFUSED", accessTokenStatus(token, now))
            }
            throw new RpcError("UNAUTHENTICATED", "Invalid, expired or revoked access token.")
        }
        const user = await userService.getUserByIdOrThrow(token.userId).catch(() => undefined)
        if (
            user === undefined ||
            user.status !== "ACTIVE" ||
            // The user was relinked to another identity since the token was minted.
            (user.authSubject !== null && user.authSubject !== token.authSubject)
        ) {
            throw new RpcError("UNAUTHENTICATED", "Invalid, expired or revoked access token.")
        }
        const persona = token.testPersona
        const isPersonaUser = (user as { isTestPersona?: boolean }).isTestPersona === true
        if ((persona !== null || isPersonaUser) && !testSessionsAllowed()) {
            throw new RpcError("UNAUTHENTICATED", "Test persona tokens work only on development.")
        }
        await this.recordUse(token, now, client)
        return {
            authSubject: token.authSubject,
            email: user.email,
            userId: user.id,
            accountId: user.accountId,
            isGuest: false,
            accessToken: { id: token.id, readOnly: token.readOnly, operator: token.operator },
            ...(persona !== null ? { testSession: { persona, roles: token.testPersonaRoles ?? [] } } : {}),
        }
    }

    /** Stamps last use (time, IP, User-Agent) and writes a USED row, at most once per interval per token. */
    private async recordUse(token: AccessToken, now: Date, client: RequestClient | undefined): Promise<void> {
        const ip = client?.ip ?? null
        const userAgent = client?.userAgent ?? null
        const [stamped] = await identityDb
            .update(accessTokensTable)
            .set({ lastUsedAt: now, lastUsedIp: ip, lastUsedUserAgent: userAgent })
            .where(
                and(
                    eq(accessTokensTable.id, token.id),
                    or(
                        isNull(accessTokensTable.lastUsedAt),
                        lt(accessTokensTable.lastUsedAt, new Date(now.getTime() - USE_RECORD_INTERVAL_MS)),
                    ),
                ),
            )
            .returning({ id: accessTokensTable.id })
        if (stamped !== undefined) {
            await this.recordEvent(token, "USED", { actorUserId: token.userId, detail: null, ip, userAgent })
        }
    }

    private async recordEvent(
        token: AccessToken,
        event: AccessTokenEventKind,
        extra: {
            actorUserId: string | null
            detail: string | null
            ip?: string | null
            userAgent?: string | null
        },
    ): Promise<void> {
        await identityDb.insert(accessTokenEventsTable).values({
            // The event's own time (not the transaction's start).
            rowCreatedAt: new Date(),
            tokenId: token.id,
            userId: token.userId,
            event,
            actorUserId: extra.actorUserId,
            detail: extra.detail,
            ip: extra.ip ?? null,
            userAgent: extra.userAgent ?? null,
        })
        logAccessTokenEvent(token, event, extra.detail, extra)
    }
}

/** SHA-256 (hex) of a token secret: what auth_access_tokens stores. 256 random bits need no slow hash. */
export function hashAccessTokenSecret(secret: string): string {
    return crypto.createHash("sha256").update(secret, "utf8").digest("hex")
}

/**
 * Refuses a mutation (or anything but a query) made with a read-only token.
 * The GraphQL gate calls it before any other check, so a public mutation is
 * refused too.
 */
export function assertAccessTokenAllowsOperation(
    principal: Principal | undefined,
    operationType: "Query" | "Mutation" | undefined,
): void {
    if (principal?.accessToken?.readOnly === true && operationType !== "Query") {
        throw new RpcError("PERMISSION_DENIED", "This access token is read-only: mutations are refused.", {
            requestLevel: true,
        })
    }
}

function requireUserId(principal: Principal | undefined): string {
    if (principal?.userId === undefined) {
        throw new RpcError("UNAUTHENTICATED", "The request has no authenticated application user.")
    }
    return principal.userId
}

function describeLimits(token: AccessToken): string {
    const limits = [token.readOnly ? "read-only" : "read-write"]
    if (token.operator) limits.push("operator")
    if (token.testPersona !== null) limits.push(`test persona ${token.testPersona}`)
    limits.push(`expires ${token.expiresAt.toISOString()}`)
    return limits.join(", ")
}

function logAccessTokenEvent(
    token: AccessToken,
    event: AccessTokenEventKind | "REFUSED",
    detail: string | null,
    client?: { ip?: string | null; userAgent?: string | null },
): void {
    console.info(
        JSON.stringify({
            event: `auth.access_token.${event.toLowerCase()}`,
            tokenId: token.id,
            userId: token.userId,
            readOnly: token.readOnly,
            operator: token.operator,
            ...(detail !== null ? { detail } : {}),
            ...(client?.ip != null ? { ip: client.ip } : {}),
            ...(client?.userAgent != null ? { userAgent: client.userAgent } : {}),
        }),
    )
}

/**
 * Whether the request's credential may act as an operator at all: a session
 * may (OperatorService decides), a token only when minted with
 * `operator: true`. Checked by the gate and the actor as well as by
 * OperatorService, so the limit holds even where a project customised
 * OperatorService.ts.
 */
export function credentialMayActAsOperator(principal: Principal | undefined): boolean {
    return principal?.accessToken === undefined || principal.accessToken.operator
}

/**
 * Refuses (FAILED_PRECONDITION) unless the caller's own session (its `sid`)
 * signed in within ACCESS_TOKEN_RECENT_SIGN_IN_MS (auth_sessions). Built-in auth only: local mode (emulator
 * and tests) has no identities, and a development test session is itself
 * minted moments before use and capped at an hour.
 */
async function assertRecentSignIn(principal: Principal): Promise<void> {
    if ((process.env.AUTH_MODE ?? "builtin") !== "builtin" || principal.testSession !== undefined) {
        return
    }
    // The caller's own session must be the recent sign-in: another sign-in
    // on the account (the owner's, on another device) never counts.
    if (!(await isRecentSignInSession(principal.authSubject, principal.sessionId))) {
        throw new RpcError("FAILED_PRECONDITION", ACCESS_TOKEN_SIGN_IN_AGAIN_MESSAGE)
    }
}

/**
 * Emails the token's owner that a token was created (best effort: the token
 * exists either way, and a failure is logged). Without an absolute
 * APP_BASE_URL (local runs, tests) there is no link to send, so no email.
 */
async function notifyTokenCreated(email: string, token: AccessToken): Promise<void> {
    const base = (process.env.APP_BASE_URL ?? "").replace(/\/$/, "")
    if (!/^https?:\/\//.test(base)) {
        return
    }
    try {
        await mailService.sendTemplatedMail({
            toEmail: email,
            templateKey: "accessTokenCreated",
            variables: {
                siteName: appDisplayName(),
                tokenName: token.name.replace(/[\r\n]+/g, " "),
                tokenAccess: [
                    token.readOnly ? "read-only" : "read and write",
                    ...(token.operator ? ["operator"] : []),
                ].join(", "),
                expiresDate: token.expiresAt.toISOString().slice(0, 10),
                settingsUrl: `${base}/settings`,
            },
        })
    } catch (error) {
        console.error(
            JSON.stringify({
                event: "auth.access_token.notify_failed",
                tokenId: token.id,
                error: String(error),
            }),
        )
    }
}

export const accessTokenService = new AccessTokenService()
