import type { AuthMethod, OAuthProvider } from "./AuthMethods"

/**
 * Thrown by sign-in calls when the identity has two-factor authentication
 * enabled: the primary factor was accepted, and the client is now holding a
 * pending challenge that verifyMfaCode answers. The AuthCard recognizes it
 * structurally (error.name) and switches to the challenge view.
 */
export class MfaRequiredError extends Error {
    constructor() {
        super("Enter the 6-digit code from your authenticator app.")
        this.name = "MfaRequiredError"
    }
}

/**
 * Why the auth API refused a password write (its `error.reason`):
 * - `current_password_required`: ask for the current password (or offer a
 *   reset by email).
 * - `current_password_incorrect`: the current password was wrong.
 * - `recent_sign_in_required`: the account has no password yet and its last
 *   sign-in is over 10 minutes old; verify (an emailed code) and retry.
 */
export type PasswordChangeRefusal =
    "current_password_required" | "current_password_incorrect" | "recent_sign_in_required"

/**
 * An auth API call the server refused. `code` is the RPC status
 * (FAILED_PRECONDITION, ...) and `reason`, when the server sends one, says
 * what the surface should ask the person for. Recognize it structurally
 * (error.name) across bundles.
 */
export class AuthRequestError extends Error {
    readonly status: number
    readonly code: string | undefined
    readonly reason: string | undefined

    constructor(message: string, details: { status: number; code?: string; reason?: string }) {
        super(message)
        this.name = "AuthRequestError"
        this.status = details.status
        this.code = details.code
        this.reason = details.reason
    }
}

/** The signed-in account's password state, for the Settings surface. */
export interface PasswordStatus {
    /** Changing the password needs the current one. */
    hasPassword: boolean
    /** Signed in within the last 10 minutes: a first password can be set without verifying again. */
    recentSignIn: boolean
}

export interface MfaEnrollment {
    /** The base32 TOTP secret, for manual entry into an authenticator app. */
    secret: string
    /** The otpauth:// URI (QR contents on web, opened directly on mobile). */
    otpauthUri: string
}

/**
 * Auth abstraction consumed by the runtime and the login page. Two
 * implementations exist: LocalAuthClient (dev JWT injected by bootstrap) and
 * BuiltinAuthClient (deployed environments). Every method the sign-in
 * surface can render (see AuthMethods.ts) has a client call here; modes that
 * don't support a method throw a descriptive error instead of failing silently.
 */
export interface AuthClient {
    /** Current bearer token, or null when signed out. */
    getToken(): Promise<string | null>
    /** Local mode only: store the bootstrap-provided dev JWT and sign in. */
    signInLocal(token: string): Promise<void>
    /** Builtin mode only: start an OAuth redirect flow (google, apple). */
    signInWithOAuth(provider: OAuthProvider): Promise<void>
    /** Builtin mode only: send a sign-in code email (also carries a magic-link fallback). */
    signInWithMagicLink(email: string): Promise<void>
    /** Builtin mode only: verify the emailed one-time code and sign in. */
    verifyEmailOtp(email: string, code: string): Promise<void>
    /** Builtin mode only: email + password sign-in. */
    signInWithPassword(email: string, password: string): Promise<void>
    /** Builtin mode only: create an email + password account (sends a confirmation email). */
    signUpWithPassword(email: string, password: string): Promise<void>
    /** Builtin mode only: email a password-reset code (the message also carries a link fallback). */
    requestPasswordReset(email: string): Promise<void>
    /** Builtin mode only: verify the emailed recovery code and set a new password; leaves the user signed in. */
    completePasswordReset(email: string, code: string, newPassword: string): Promise<void>
    /**
     * Builtin mode only: set or change the signed-in account's password (e.g.
     * from account settings). Changing an existing password needs
     * `currentPassword`; setting a first one needs a sign-in in the last 10
     * minutes. Refusals throw AuthRequestError with a PasswordChangeRefusal
     * `reason`.
     */
    updatePassword(newPassword: string, currentPassword?: string): Promise<void>
    /**
     * Builtin mode only: whether the signed-in account has a password and
     * signed in recently. Undefined when unknown (local mode, an auth API
     * without GET /password/status, a failed fetch). Never throws.
     */
    fetchPasswordStatus(): Promise<PasswordStatus | undefined>
    /** Builtin mode only: sign in as an anonymous guest user. */
    signInAnonymously(): Promise<void>
    signOut(): Promise<void>
    /**
     * Builtin mode only: the runtime (dashboard-toggled) sign-in methods
     * from the auth API's GET /config, or undefined when the project has
     * never live-toggled them (or the fetch failed) — callers then keep
     * their build-time configured methods. Never throws.
     */
    fetchRuntimeAuthMethods(): Promise<AuthMethod[] | undefined>
    /**
     * Builtin mode only: answer a pending MFA challenge (raised as
     * MfaRequiredError by a sign-in call, or adopted from a redirect's
     * #mfa_challenge fragment) with a TOTP or recovery code and sign in.
     */
    verifyMfaCode(code: string): Promise<void>
    /** True while an unanswered MFA challenge is pending (see verifyMfaCode). */
    hasPendingMfaChallenge(): boolean
    /** Builtin mode only: start TOTP enrollment for the signed-in user. */
    enrollMfa(): Promise<MfaEnrollment>
    /** Builtin mode only: confirm enrollment with the first code; returns the recovery codes (once). */
    confirmMfa(code: string): Promise<string[]>
    /** Builtin mode only: disable MFA; requires a current TOTP or recovery code. */
    disableMfa(code: string): Promise<void>
    /** Whether the signed-in user has MFA enabled. Never throws (false on failure). */
    fetchMfaEnabled(): Promise<boolean>
    /** Subscribe to token changes. Returns an unsubscribe function. */
    onAuthStateChange(callback: (token: string | null) => void): () => void
}
