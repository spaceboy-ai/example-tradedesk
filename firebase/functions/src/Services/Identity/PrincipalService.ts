import { User } from "../../Data/Identity/User.js"
import { Principal } from "../../Utils/Principal.js"
import { RpcError } from "../../Utils/RpcError.js"
import { accessTokenService, isAccessTokenSecret } from "./AccessTokenService.js"
import { isGuestEmail } from "./GuestIdentity.js"
import { RequestClient } from "./RequestClient.js"
import { logTestSessionRequest, seedTestPersonaOnce } from "./TestSession.js"
import { getTokenVerifier, VerifiedToken } from "./TokenVerifier.js"
import { userService } from "./UserService.js"

/**
 * The fixed subject that scripts/bootstrap-env.mjs signs into the local dev
 * token. In local mode only this subject is auto-provisioned.
 */
export const LOCAL_DEV_AUTH_SUBJECT = "local-dev-user"
const LOCAL_DEV_DISPLAY_NAME = "Local Dev"
const LOCAL_DEV_ACCOUNT_NAME = "Local Dev"

class PrincipalService {
    /**
     * Builds the request principal from an Authorization header, or undefined
     * when the header is absent. Verification failures throw UNAUTHENTICATED.
     *
     * A personal access token (`sbat_...`, AccessTokenService) resolves to its
     * user's own principal plus the token's limits. A read-only token is
     * accepted only when the caller enforces read-only itself
     * (`readOnlyEnforced`: the GraphQL gate in GraphqlServer.ts refuses its
     * mutations); any other caller, including a project's older gate that
     * does not know about read-only tokens, refuses it here.
     *
     * `client` (RequestClient.ts: `requestClientFor(req)`) is where the
     * request came from; a token's use records it.
     */
    async principalFromAuthorizationHeader(
        authorizationHeader: string | undefined,
        options?: { readOnlyEnforced?: boolean; client?: RequestClient },
    ): Promise<Principal | undefined> {
        if (authorizationHeader === undefined || authorizationHeader === "") {
            return undefined
        }

        const token = authorizationHeader.replace(/^Bearer\s+/i, "").trim()
        if (isAccessTokenSecret(token)) {
            const principal = await accessTokenService.principalForSecret(token, options?.client)
            if (principal.accessToken?.readOnly === true && options?.readOnlyEnforced !== true) {
                throw new RpcError("PERMISSION_DENIED", "Read-only access tokens are not accepted here.")
            }
            return principal
        }
        const verifiedToken = await getTokenVerifier().verify(token)
        return await this.hydratePrincipal(verifiedToken)
    }

    /**
     * Attaches the application user (userId/accountId) to a verified token's
     * identity by auth_subject lookup, creating the user on first sight so a
     * signed-in caller always has one.
     *
     * - Built-in auth (deployed apps): the app's own sign-in endpoints link
     *   the user before they sign a token (AuthTokenService), so the lookup
     *   normally hits. A token signed with this environment's AUTH_JWT_SECRET
     *   by anything else - the platform's `spaceboy app signin` /
     *   `app request` test-user session - arrives with no user row; it is
     *   provisioned here, under the same idempotency key the mint path uses.
     *   The signature is the trust boundary: only a holder of the secret can
     *   present such a token.
     * - Local mode: only the well-known dev subject is provisioned, with a
     *   "Local Dev" account and user, so a fresh sandbox works with zero
     *   setup. Other local subjects stay user-less (tests rely on a caller
     *   that passes the gate but owns nothing).
     */
    async hydratePrincipal(verifiedToken: VerifiedToken): Promise<Principal> {
        if (verifiedToken.testSession !== undefined) {
            return await this.hydrateTestSessionPrincipal(verifiedToken)
        }
        let user = await userService.getUserByAuthSubject(verifiedToken.authSubject)

        if (user === undefined) {
            const authMode = process.env.AUTH_MODE ?? "builtin"
            if (authMode === "local" && verifiedToken.authSubject === LOCAL_DEV_AUTH_SUBJECT) {
                user = await userService.linkOrCreateUserForAuthSubject({
                    authSubject: verifiedToken.authSubject,
                    email: verifiedToken.email,
                    displayName: LOCAL_DEV_DISPLAY_NAME,
                    accountName: LOCAL_DEV_ACCOUNT_NAME,
                    idempotencyKey: `local-dev-provision:${verifiedToken.authSubject}`,
                })
            } else if (authMode === "builtin") {
                user = await this.provisionUserForVerifiedToken(verifiedToken)
            }
        }

        return {
            authSubject: verifiedToken.authSubject,
            email: verifiedToken.email,
            userId: user?.id,
            accountId: user?.accountId,
            isGuest: verifiedToken.isAnonymous === true || isGuestEmail(verifiedToken.email),
            ...(verifiedToken.sessionId !== undefined ? { sessionId: verifiedToken.sessionId } : {}),
        }
    }

    /**
     * A platform-minted test session (TestSession.ts; the verifier already
     * enforced the reserved domain, the development-only rule and the
     * lifetime). The persona gets its own app user on first sight, named
     * after the persona, and the app's seed hook (TestPersonaSeed.ts) can
     * then make it a member of whatever the persona's roles say. Every
     * request is logged as a test session.
     */
    private async hydrateTestSessionPrincipal(verifiedToken: VerifiedToken): Promise<Principal> {
        const testSession = verifiedToken.testSession!
        let user = await userService.getUserByAuthSubject(verifiedToken.authSubject)
        if (user === undefined) {
            try {
                user = await userService.linkOrCreateUserForAuthSubject({
                    authSubject: verifiedToken.authSubject,
                    email: verifiedToken.email,
                    displayName: testSession.displayName ?? `Test ${testSession.persona}`,
                    idempotencyKey: `test-session:${verifiedToken.authSubject}`,
                    isTestPersona: true,
                })
            } catch (error) {
                if (!(error instanceof RpcError && error.status === "FAILED_PRECONDITION")) {
                    throw error
                }
            }
        }
        logTestSessionRequest({
            authSubject: verifiedToken.authSubject,
            email: verifiedToken.email,
            testSession,
        })
        if (user !== undefined) {
            await seedTestPersonaOnce({ persona: testSession.persona, roles: testSession.roles, user })
            // The seed may have moved the persona into another account
            // (`teammate-of:<persona>`, or the app's own seed): read it again.
            user = (await userService.getUserByAuthSubject(verifiedToken.authSubject)) ?? user
        }
        return {
            authSubject: verifiedToken.authSubject,
            email: verifiedToken.email,
            userId: user?.id,
            accountId: user?.accountId,
            isGuest: false,
            testSession: { persona: testSession.persona, roles: testSession.roles },
        }
    }

    /**
     * First-request provisioning for a verified built-in token with no user
     * row. An email already linked to a different subject is left alone (the
     * caller stays user-less rather than failing every request or taking over
     * that user).
     */
    private async provisionUserForVerifiedToken(verifiedToken: VerifiedToken): Promise<User | undefined> {
        try {
            return await userService.linkOrCreateUserForAuthSubject({
                authSubject: verifiedToken.authSubject,
                email: verifiedToken.email,
                idempotencyKey: `builtin:${verifiedToken.authSubject}`,
            })
        } catch (error) {
            if (error instanceof RpcError && error.status === "FAILED_PRECONDITION") {
                return undefined
            }
            throw error
        }
    }
}

export const principalService = new PrincipalService()
