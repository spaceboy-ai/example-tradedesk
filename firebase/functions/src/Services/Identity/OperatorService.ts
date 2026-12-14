import { eq } from "drizzle-orm"
import { authIdentitiesTable } from "../../Data/Identity/AuthIdentity.js"
import { identityDb } from "../../Data/IdentityDatabase.js"
import { Principal } from "../../Utils/Principal.js"
import { TEST_PERSONA_OPERATOR_ROLE, testSessionsAllowed } from "./TestSession.js"

/**
 * The operator (staff) role: the one role that may read across users and
 * accounts — list every user or account, the purchases ledger, job runs
 * (root fields declared `operatorOnly()`; see docs/authorization.md).
 *
 * Off unless the app configures it: OPERATOR_EMAILS is a comma-separated
 * list of email addresses, empty by default, so on a fresh deploy nobody is
 * an operator. Sign-up is open on every app, which is why being signed in
 * is never enough for these fields.
 */
class OperatorService {
    /** The configured operator emails, trimmed and lower-cased. */
    operatorEmails(): Set<string> {
        return new Set(
            (process.env.OPERATOR_EMAILS ?? "")
                .split(",")
                .map((email) => email.trim().toLowerCase())
                .filter((email) => email !== ""),
        )
    }

    /**
     * Whether the caller is an operator: their email is listed, they are not
     * a guest, and (built-in auth) the email was proven by the identity that
     * signed in. An address merely typed at sign-up but never verified does
     * not count, so listing an email before its owner has signed up cannot
     * hand the role to whoever registers it first.
     */
    async isOperator(principal: Principal | undefined): Promise<boolean> {
        if (principal === undefined || principal.isGuest === true) {
            return false
        }
        if (principal.accessToken !== undefined && !principal.accessToken.operator) {
            // A personal access token carries the operator role only when an
            // operator minted it with `operator: true` (AccessTokenService),
            // and even then only while its user still passes the checks below.
            return false
        }
        if (principal.testSession !== undefined) {
            // A test persona (development only; TestSession.ts) is an
            // operator exactly when spaceboy.verify.json gives it the
            // "operator" role. OPERATOR_EMAILS never names a test address.
            return testSessionsAllowed() && principal.testSession.roles.includes(TEST_PERSONA_OPERATOR_ROLE)
        }
        const email = principal.email.trim().toLowerCase()
        if (!this.operatorEmails().has(email)) {
            return false
        }
        if ((process.env.AUTH_MODE ?? "builtin") !== "builtin") {
            // Local mode (emulator and tests only; Env.ts refuses it on a
            // deploy): tokens are signed with the local secret and there are
            // no identity rows to consult.
            return true
        }
        const [identity] = await identityDb
            .select({
                email: authIdentitiesTable.email,
                emailVerifiedAt: authIdentitiesTable.emailVerifiedAt,
                isAnonymous: authIdentitiesTable.isAnonymous,
            })
            .from(authIdentitiesTable)
            .where(eq(authIdentitiesTable.id, principal.authSubject))
        return (
            identity !== undefined &&
            !identity.isAnonymous &&
            identity.emailVerifiedAt !== null &&
            identity.email?.trim().toLowerCase() === email
        )
    }
}

export const operatorService = new OperatorService()
