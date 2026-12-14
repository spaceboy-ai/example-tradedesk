import type { JWTPayload } from "jose"
import type { User } from "../../Data/Identity/User.js"
import { isEmulator, isTest } from "../../Utils/Environment.js"
import { RpcError } from "../../Utils/RpcError.js"
import { isTestIdentityEmail, normalizeEmailAddress, testIdentityDomain } from "./TestIdentityEmail.js"
import type { Principal } from "../../Utils/Principal.js"
import { resetTestPersona, seedTestPersona } from "./TestPersonaSeed.js"
import { teamService } from "./TeamService.js"
import { userService } from "./UserService.js"

/**
 * Test sessions: how the deploying agent signs in to its own DEVELOPMENT app
 * to verify it (`spaceboy app signin --persona <name>`, `spaceboy app
 * verify`). The platform mints them with the environment's AUTH_JWT_SECRET;
 * no email is sent and no real person's address is ever used.
 *
 * The rules this module enforces (docs/auth.md, "Test sessions"):
 *
 * - A test identity's email is always under a reserved, non-routable domain
 *   (RFC 2606 `.test`): `<persona>@<deploy-slug>.dev.spaceboy.test`. Real
 *   sign-in (code, password, OAuth, dev code) refuses every reserved address,
 *   so no real identity can ever hold one and a test session can never be
 *   turned into, or confused with, a real one.
 * - A test token says so (`test_session: true`), and a reserved address
 *   arrives ONLY in a token that says so; either half without the other is
 *   refused.
 * - Test sessions are honoured only on development: deployed DEV posture
 *   (`DEPLOY_POSTURE=dev`, injected by the platform), the emulator, or
 *   tests. A production deploy refuses them even if one were minted.
 * - They are short-lived: the token must carry iat and exp, at most
 *   TEST_SESSION_MAX_LIFETIME_SECONDS apart.
 * - They are for this deployment: issuer `spaceboy-test-session`, audience
 *   equal to DEPLOY_SLUG, address `<persona>@<DEPLOY_SLUG>.dev.spaceboy.test`.
 *   The `jti` is logged, not recorded: a session lives 15 minutes, reaches
 *   only a development app as a persona the repository declares, and the
 *   platform's owner switch stops further mints (docs/auth.md).
 */

export { isTestIdentityEmail, TEST_IDENTITY_DOMAIN_SUFFIXES } from "./TestIdentityEmail.js"

// The principal of a test session carries its persona. Declared here rather
// than in Utils/Principal.ts so a project refreshed onto this kernel (where
// Utils/ is app-owned and not delivered) compiles unchanged.
declare module "../../Utils/Principal.js" {
    interface Principal {
        /**
         * Set only for a platform-minted TEST session on a development app:
         * the declared persona and its roles. A real person's session never
         * carries it.
         */
        testSession?: { persona: string; roles: string[] }
    }
}

/** The issuer the Spaceboy platform signs test sessions with. */
export const TEST_SESSION_ISSUER = "spaceboy-test-session"

/** The longest a test token may live, from iat to exp. */
export const TEST_SESSION_MAX_LIFETIME_SECONDS = 60 * 60

/** The kernel's built-in persona role: a test operator (docs/authorization.md). */
export const TEST_PERSONA_OPERATOR_ROLE = "operator"

const PERSONA_NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/
const PERSONA_ROLE_PATTERN = /^[a-z][a-z0-9_:.-]{0,63}$/
const MAX_PERSONA_ROLES = 16

/** What a verified test token says about who it is pretending to be. */
export interface TestSessionClaims {
    /** The persona name declared in the project's spaceboy.verify.json. */
    persona: string
    /** The persona's declared roles; the app decides what they mean. */
    roles: string[]
    displayName?: string
    /** The platform's session id (jti), for matching app logs to the mint's audit entry. */
    sessionId?: string
}

/**
 * Refuses a reserved test-identity address on any real sign-in path, so
 * nobody can register, verify or link one.
 */
export function assertNotTestIdentityEmail(email: string): void {
    if (isTestIdentityEmail(email)) {
        throw new RpcError(
            "INVALID_ARGUMENT",
            "This address is reserved for platform test sessions and cannot be used to sign in or sign up.",
        )
    }
}

/**
 * Whether this deployment honours test sessions: deployed DEV posture, or the
 * emulator/tests (unless a test simulates production with DEPLOY_POSTURE=prod).
 */
export function testSessionsAllowed(): boolean {
    const posture = process.env.DEPLOY_POSTURE
    if (posture === "dev") {
        return true
    }
    return (isEmulator() || isTest()) && posture !== "prod"
}

/**
 * The test-session part of a verified token, or undefined for an ordinary
 * one. Throws UNAUTHENTICATED for any token that breaks the rules above; the
 * signature was already checked by the caller.
 */
export function testSessionFromClaims(
    payload: JWTPayload,
    email: string | undefined,
): TestSessionClaims | undefined {
    const marked = payload.test_session !== undefined
    const reserved = email !== undefined && isTestIdentityEmail(email)
    if (!marked && !reserved) {
        return undefined
    }
    if (payload.test_session !== true || !reserved) {
        throw new RpcError("UNAUTHENTICATED", "Malformed test session.")
    }
    if (!testSessionsAllowed()) {
        throw new RpcError("UNAUTHENTICATED", "Test sessions are not accepted by this environment.")
    }
    if (typeof payload.sub !== "string" || !payload.sub.startsWith("test-")) {
        throw new RpcError("UNAUTHENTICATED", "Malformed test session.")
    }
    if (payload.iss !== TEST_SESSION_ISSUER) {
        throw new RpcError("UNAUTHENTICATED", "Test session from an unknown issuer.")
    }
    // The token is for THIS deployment: its audience is the deploy slug the
    // platform injects (DEPLOY_SLUG), and the address sits in that slug's
    // reserved domain. (The emulator and tests have no slug; the token's own
    // audience must still match its address.)
    const audience = typeof payload.aud === "string" ? payload.aud : undefined
    const deploySlug = process.env.DEPLOY_SLUG
    const onDeploy = !isEmulator() && !isTest()
    if (
        audience === undefined ||
        (deploySlug !== undefined && deploySlug !== "" && audience !== deploySlug) ||
        (onDeploy && (deploySlug === undefined || deploySlug === ""))
    ) {
        throw new RpcError("UNAUTHENTICATED", "Test session is for another environment.")
    }
    const address = normalizeEmailAddress(email!)
    if (address === undefined || address.domain !== testIdentityDomain(audience)) {
        throw new RpcError("UNAUTHENTICATED", "Test session is for another environment.")
    }
    if (
        typeof payload.iat !== "number" ||
        typeof payload.exp !== "number" ||
        payload.exp - payload.iat > TEST_SESSION_MAX_LIFETIME_SECONDS
    ) {
        throw new RpcError("UNAUTHENTICATED", "Test sessions must be short-lived.")
    }
    const persona = payload.persona
    if (typeof persona !== "string" || !PERSONA_NAME_PATTERN.test(persona)) {
        throw new RpcError("UNAUTHENTICATED", "Malformed test session persona.")
    }
    if (address.localPart !== persona) {
        throw new RpcError("UNAUTHENTICATED", "Malformed test session persona.")
    }
    const rawRoles = payload.persona_roles ?? []
    if (
        !Array.isArray(rawRoles) ||
        rawRoles.length > MAX_PERSONA_ROLES ||
        !rawRoles.every((role) => typeof role === "string" && PERSONA_ROLE_PATTERN.test(role))
    ) {
        throw new RpcError("UNAUTHENTICATED", "Malformed test session roles.")
    }
    const displayName =
        typeof payload.name === "string" && payload.name.trim() !== ""
            ? payload.name.trim().slice(0, 80)
            : undefined
    const sessionId = typeof payload.jti === "string" ? payload.jti.slice(0, 64) : undefined
    return { persona, roles: [...new Set(rawRoles as string[])], displayName, sessionId }
}

/** One structured log line per test-session request, so logs always show them. */
export function logTestSessionRequest(entry: {
    authSubject: string
    email: string
    testSession: TestSessionClaims
}): void {
    console.info(
        JSON.stringify({
            event: "auth.test_session",
            testSession: true,
            authSubject: entry.authSubject,
            email: entry.email,
            persona: entry.testSession.persona,
            sessionId: entry.testSession.sessionId,
            roles: entry.testSession.roles,
        }),
    )
}

const seededPersonas = new Set<string>()

/**
 * Runs the app's persona seed (TestPersonaSeed.ts) once per process for each
 * persona user and role set, so a redeploy (a new process) re-applies an
 * edited seed and the hook never runs on every request. A failing seed is
 * logged and retried on the next request rather than failing this one.
 */
export async function seedTestPersonaOnce(signIn: {
    persona: string
    roles: string[]
    user: User
}): Promise<void> {
    const key = `${signIn.user.id}|${signIn.persona}|${[...signIn.roles].sort().join(",")}`
    if (seededPersonas.has(key)) {
        return
    }
    try {
        await teamService.joinTestPersonaTeam({ user: signIn.user, roles: signIn.roles })
        await seedTestPersona(signIn)
        seededPersonas.add(key)
    } catch (error) {
        console.error(
            JSON.stringify({
                event: "auth.test_session.seed_failed",
                testSession: true,
                persona: signIn.persona,
                message: error instanceof Error ? error.message : String(error),
            }),
        )
    }
}

/** Test-only: forget which personas were seeded. */
export function resetSeededTestPersonasForTests(): void {
    seededPersonas.clear()
}

/**
 * `spaceboy app personas reset`: the calling test persona's data (through
 * the app's TestPersonaSeed.resetTestPersona) and then its user are deleted,
 * so its next sign-in starts fresh. Only a development test session may
 * reset, and only itself.
 */
export async function resetTestPersonaSession(principal: Principal | undefined): Promise<void> {
    if (principal?.testSession === undefined || !testSessionsAllowed()) {
        throw new RpcError("PERMISSION_DENIED", "Only a development test session can reset its persona.")
    }
    if (principal.userId === undefined) {
        return
    }
    const user = await userService.getUserByIdOrThrow(principal.userId).catch(() => undefined)
    if (user === undefined) {
        return
    }
    await resetTestPersona({
        persona: principal.testSession.persona,
        roles: principal.testSession.roles,
        user,
    })
    await userService.deleteTestPersonaUser(user.id)
    // Forget the seed for this user, so a fresh sign-in seeds again.
    const kept = [...seededPersonas].filter((key) => !key.startsWith(`${user.id}|`))
    seededPersonas.clear()
    kept.forEach((key) => seededPersonas.add(key))
    console.info(
        JSON.stringify({
            event: "auth.test_session.persona_reset",
            testSession: true,
            persona: principal.testSession.persona,
        }),
    )
}
