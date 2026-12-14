import {
    AuthRequestError,
    MfaRequiredError,
    type AuthClient,
    type MfaEnrollment,
    type PasswordStatus,
} from "./AuthClient"
import { type AuthMethod, type OAuthProvider } from "./AuthMethods"
import { fetchRuntimeAuthMethodsFromUrl } from "./RuntimeAuthMethods"

export interface BuiltinAuthClientConfig {
    /** Base URL of the auth__request__api function (see deriveAuthEndpoint). */
    authUrl: string
    /** Where OAuth / magic-link flows land; defaults to the current origin. */
    redirectTo?: string
}

/**
 * The auth API endpoint is the auth__request__api function, which lives next
 * to the GraphQL function in every environment — the emulator and the
 * platform deployer treat all exports uniformly — so its URL is the GraphQL
 * URL with the trailing function name swapped. The app passes its GraphQL URL
 * (import.meta.env.VITE_GRAPHQL_URL); core never reads env directly.
 */
export function deriveAuthEndpoint(graphqlUrl: string): string {
    const endpoint = graphqlUrl.replace(/graphql__request__api\/?$/, "auth__request__api")
    if (endpoint === graphqlUrl) {
        throw new Error(
            "Could not derive the auth endpoint: the GraphQL URL does not end with " +
                "the graphql__request__api function name.",
        )
    }
    return endpoint
}

const STORAGE_KEY = "base.builtinAuthSession"
/**
 * Signed-out sessions whose server-side revocation has not been confirmed
 * yet. Sign-out never waits on the network (the auth function scales to
 * zero, so a cold POST /signout took 12-22 s); the revocation is retried
 * from here until the server answers.
 *
 * Only the SHA-256 of the refresh token is kept, never the token: the hash
 * is what the server stores and can revoke by, but it cannot be exchanged
 * for a session, so a queue left behind on a shared computer grants nothing.
 */
const PENDING_REVOCATIONS_KEY = "base.pendingRevocations"
/** Bounds the queue so a long-offline device cannot grow it without limit. */
const MAX_PENDING_REVOCATIONS = 20
/** A queued revocation is given up after this long (the raw token is long gone from the device). */
const PENDING_REVOCATION_TTL_MS = 7 * 24 * 60 * 60 * 1000

interface PendingRevocation {
    /** Hex SHA-256 of the refresh token, as the server stores it. */
    tokenHash: string
    /** The auth API that issued the token; only that backend can confirm it. */
    authUrl: string
    /** Unix ms after which the entry is dropped unsent. */
    expiresAt: number
}
/** Hex SHA-256, matching the server's sha256Hex. Rejects where WebCrypto is unavailable (insecure origins). */
async function sha256Hex(value: string): Promise<string> {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
}

/** Refresh this many seconds before the access token actually expires. */
const EXPIRY_MARGIN_SECONDS = 60

interface StoredSession {
    accessToken: string
    refreshToken: string
    /** Unix ms when the access token expires. */
    expiresAt: number
}

interface SessionResponse {
    access_token: string
    refresh_token: string
    expires_in: number
}

/** A sign-in response is a session — or an MFA challenge to answer first. */
type SignInResponse = Partial<SessionResponse> & {
    mfa_required?: boolean
    challenge_token?: string
}

/**
 * Auth client for deployed environments (VITE_AUTH_MODE=builtin): talks to
 * the kernel's own auth__request__api function. Sessions persist in
 * localStorage and refresh transparently; OAuth and magic-link flows land
 * back on the app with the session in the URL hash fragment, which the
 * constructor picks up and strips.
 */
export class BuiltinAuthClient implements AuthClient {
    private readonly authUrl: string
    private readonly redirectTo: string | undefined
    private listeners = new Set<(token: string | null) => void>()
    private refreshPromise: Promise<StoredSession | null> | undefined
    /** Set while a sign-in yielded an MFA challenge; verifyMfaCode consumes it. */
    private pendingMfaChallenge: string | undefined
    /** A reset flow's new password, applied once its MFA challenge is answered. */
    private pendingPasswordReset: string | undefined
    /** Token hashes whose revocation is on the wire, so one is not posted twice at once. */
    private readonly revocationsInFlight = new Set<string>()
    /** Token hashes the server has already confirmed in this page, so a late queue write is skipped. */
    private readonly revocationsConfirmed = new Set<string>()

    constructor(config: BuiltinAuthClientConfig) {
        this.authUrl = config.authUrl.replace(/\/$/, "")
        this.redirectTo = config.redirectTo
        this.adoptSessionFromUrl()
        if (typeof window !== "undefined") {
            // Another tab signing in or out changes the shared session; follow it.
            window.addEventListener("storage", (event) => {
                if (event.key === STORAGE_KEY || event.key === null) {
                    this.notify(this.readSession()?.accessToken ?? null)
                }
            })
            window.addEventListener("online", () => void this.flushPendingRevocations())
        }
        // A sign-out whose revocation did not reach the server last time
        // (offline, tab closed mid-request) is finished now, in the background.
        void this.flushPendingRevocations()
    }

    async getToken(): Promise<string | null> {
        const session = this.readSession()
        if (session === null) {
            return null
        }
        if (Date.now() < session.expiresAt - EXPIRY_MARGIN_SECONDS * 1000) {
            return session.accessToken
        }
        const refreshed = await this.refresh(session)
        return refreshed?.accessToken ?? null
    }

    async signInLocal(_token: string): Promise<void> {
        throw new Error("Local dev sign-in is not available in builtin auth mode.")
    }

    async signInWithOAuth(provider: OAuthProvider): Promise<void> {
        // The backend exposes one start route per registered provider; the
        // AuthMethods registry and this URL shape are the whole client seam.
        const redirectTo = encodeURIComponent(this.resolveRedirectTo())
        window.location.assign(`${this.authUrl}/${provider}/start?redirect_to=${redirectTo}`)
    }

    async signInWithMagicLink(email: string): Promise<void> {
        await this.postJson("/otp", { email, redirect_to: this.resolveRedirectTo() })
    }

    async fetchRuntimeAuthMethods(): Promise<AuthMethod[] | undefined> {
        return fetchRuntimeAuthMethodsFromUrl(this.authUrl)
    }

    async verifyEmailOtp(email: string, code: string): Promise<void> {
        const response = await this.postJson<SignInResponse>("/verify", {
            email,
            code,
            type: "email",
        })
        this.adoptSignInResponse(response)
    }

    async signInWithPassword(email: string, password: string): Promise<void> {
        const response = await this.postJson<SignInResponse>("/token", {
            grant_type: "password",
            email,
            password,
        })
        this.adoptSignInResponse(response)
    }

    async signUpWithPassword(email: string, password: string): Promise<void> {
        const result = await this.postJson<SignInResponse>("/signup", {
            email,
            password,
            redirect_to: this.resolveRedirectTo(),
        })
        // Degraded environments (no SMTP) auto-confirm and return a session
        // (or a challenge, when the email already had MFA enabled).
        if (typeof result.access_token === "string" || result.mfa_required === true) {
            this.adoptSignInResponse(result)
        }
    }

    async requestPasswordReset(email: string): Promise<void> {
        await this.postJson("/recover", { email })
    }

    async completePasswordReset(email: string, code: string, newPassword: string): Promise<void> {
        // Verifying the recovery code creates a session, so on success the
        // auth store flips to signedIn and the app redirects. With MFA
        // enabled the verify yields a challenge instead; the new password is
        // held and applied right after verifyMfaCode succeeds.
        const response = await this.postJson<SignInResponse>("/verify", {
            email,
            code,
            type: "recovery",
        })
        if (response.mfa_required === true) {
            this.pendingPasswordReset = newPassword
        }
        const session = this.adoptSignInResponse(response)
        await this.postJson("/password", { password: newPassword }, session.accessToken)
    }

    async updatePassword(newPassword: string, currentPassword?: string): Promise<void> {
        // getToken refreshes transparently, so the bearer token is always live.
        const token = await this.getToken()
        if (token === null) {
            throw new Error("You must be signed in to change your password.")
        }
        await this.postJson(
            "/password",
            currentPassword !== undefined && currentPassword !== ""
                ? { password: newPassword, current_password: currentPassword }
                : { password: newPassword },
            token,
        )
    }

    async fetchPasswordStatus(): Promise<PasswordStatus | undefined> {
        // Fail-safe like fetchMfaEnabled: an older auth API has no status
        // route, and Settings then asks for the current password optionally.
        try {
            const token = await this.getToken()
            if (token === null) {
                return undefined
            }
            const response = await fetch(`${this.authUrl}/password/status`, {
                headers: { Authorization: `Bearer ${token}` },
            })
            if (!response.ok) {
                return undefined
            }
            const body = (await response.json()) as { has_password?: unknown; recent_sign_in?: unknown }
            if (typeof body.has_password !== "boolean" || typeof body.recent_sign_in !== "boolean") {
                return undefined
            }
            return { hasPassword: body.has_password, recentSignIn: body.recent_sign_in }
        } catch {
            return undefined
        }
    }

    async signInAnonymously(): Promise<void> {
        const session = await this.postJson<SessionResponse>("/anonymous", {})
        this.storeSession(session)
    }

    async verifyMfaCode(code: string): Promise<void> {
        if (this.pendingMfaChallenge === undefined) {
            throw new Error("No sign-in is awaiting a code. Start over from the sign-in page.")
        }
        const session = await this.postJson<SessionResponse>("/mfa/verify", {
            challenge_token: this.pendingMfaChallenge,
            code,
        })
        this.pendingMfaChallenge = undefined
        this.storeSession(session)
        if (this.pendingPasswordReset !== undefined) {
            const newPassword = this.pendingPasswordReset
            this.pendingPasswordReset = undefined
            await this.postJson("/password", { password: newPassword }, session.access_token)
        }
    }

    hasPendingMfaChallenge(): boolean {
        return this.pendingMfaChallenge !== undefined
    }

    async enrollMfa(): Promise<MfaEnrollment> {
        const response = await this.postJson<{ secret: string; otpauth_uri: string }>(
            "/mfa/enroll",
            {},
            await this.requireToken(),
        )
        return { secret: response.secret, otpauthUri: response.otpauth_uri }
    }

    async confirmMfa(code: string): Promise<string[]> {
        const response = await this.postJson<{ recovery_codes: string[] }>(
            "/mfa/confirm",
            { code },
            await this.requireToken(),
        )
        return response.recovery_codes
    }

    async disableMfa(code: string): Promise<void> {
        await this.postJson("/mfa/disable", { code }, await this.requireToken())
    }

    async fetchMfaEnabled(): Promise<boolean> {
        // Fail-safe like fetchRuntimeAuthMethods: the Settings surface must
        // render even when the status endpoint is unreachable.
        try {
            const token = await this.getToken()
            if (token === null) {
                return false
            }
            const response = await fetch(`${this.authUrl}/mfa/status`, {
                headers: { Authorization: `Bearer ${token}` },
            })
            if (!response.ok) {
                return false
            }
            const body = (await response.json()) as { enabled?: unknown }
            return body.enabled === true
        } catch {
            return false
        }
    }

    /**
     * Signs out at once: the session leaves localStorage and listeners hear
     * `null` before anything goes over the network, so the app shows its
     * signed-out page in the same tick and callers that navigate after
     * `await signOut()` are not held up.
     *
     * Server-side revocation of the refresh token still happens, it just
     * does not block the screen: the raw token is posted once from memory
     * with `keepalive` (which survives the navigation that usually follows)
     * and never written anywhere; only its SHA-256 is queued, and retried
     * by hash until the server answers. Clearing never depends on the queue:
     * if storage refuses the write, sign-out still completes and the
     * request still goes out. The access token is a stateless JWT that
     * /signout never revoked, so it lives out its TTL either way.
     */
    async signOut(): Promise<void> {
        const session = this.readSession()
        this.clearSession()
        if (session !== null) {
            this.revoke(session.refreshToken)
        }
        void this.flushPendingRevocations()
    }

    onAuthStateChange(callback: (token: string | null) => void): () => void {
        this.listeners.add(callback)
        return () => {
            this.listeners.delete(callback)
        }
    }

    // ---- Internals ------------------------------------------------------

    /**
     * Adopts a sign-in response: stores the session, or — when the backend
     * answered with an MFA challenge — holds the challenge token and throws
     * MfaRequiredError so the surface can switch to its challenge view.
     */
    private adoptSignInResponse(response: SignInResponse): StoredSession {
        if (response.mfa_required === true && typeof response.challenge_token === "string") {
            this.pendingMfaChallenge = response.challenge_token
            throw new MfaRequiredError()
        }
        return this.storeSession(response as SessionResponse)
    }

    /**
     * OAuth and magic-link flows land on the app with the session in the URL
     * hash (never sent to any server, never logged). Adopt and strip it.
     * With MFA enabled the fragment carries a challenge instead of tokens.
     */
    private adoptSessionFromUrl(): void {
        if (typeof window === "undefined") {
            return
        }
        const hash = window.location.hash.replace(/^#/, "")
        if (hash === "") {
            return
        }
        const params = new URLSearchParams(hash)
        const mfaChallenge = params.get("mfa_challenge")
        if (mfaChallenge !== null) {
            this.pendingMfaChallenge = mfaChallenge
            window.history.replaceState(null, "", window.location.pathname + window.location.search)
            return
        }
        const accessToken = params.get("access_token")
        const refreshToken = params.get("refresh_token")
        if (accessToken === null || refreshToken === null) {
            return
        }
        const expiresIn = Number(params.get("expires_in") ?? "3600")
        this.storeSession({
            access_token: accessToken,
            refresh_token: refreshToken,
            expires_in: expiresIn,
        })
        window.history.replaceState(null, "", window.location.pathname + window.location.search)
    }

    private async refresh(session: StoredSession): Promise<StoredSession | null> {
        // Single-flight: concurrent getToken calls share one refresh request.
        // Compare-and-set on the shared storage, not on this tab's memory:
        // while the request was on the wire, this or another tab may have
        // signed out, or someone else may have signed in. The result is
        // stored only if storage still holds the token that was sent, and
        // a failure clears only that same session.
        const stillCurrent = (): boolean => this.readSession()?.refreshToken === session.refreshToken
        this.refreshPromise ??= (async () => {
            try {
                let refreshed: SessionResponse
                try {
                    refreshed = await this.postJson<SessionResponse>("/token", {
                        grant_type: "refresh_token",
                        refresh_token: session.refreshToken,
                    })
                } catch {
                    if (stillCurrent()) {
                        this.clearSession()
                        return null
                    }
                    return this.readSession()
                }
                if (!stillCurrent()) {
                    // The session this refresh belonged to is gone: the
                    // minted session must not resurrect it, and its refresh
                    // token is revoked. Whatever storage holds now stands.
                    this.revoke(refreshed.refresh_token)
                    return this.readSession()
                }
                return this.storeSession(refreshed)
            } finally {
                this.refreshPromise = undefined
            }
        })()
        return await this.refreshPromise
    }

    private async postJson<T = unknown>(path: string, body: unknown, bearerToken?: string): Promise<T> {
        const headers: Record<string, string> = { "Content-Type": "application/json" }
        if (bearerToken !== undefined) {
            headers.Authorization = `Bearer ${bearerToken}`
        }
        const response = await fetch(`${this.authUrl}${path}`, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
        })
        const payload: unknown = await response.json().catch(() => ({}))
        if (!response.ok) {
            const error =
                typeof payload === "object" && payload !== null
                    ? (payload as { error?: { message?: unknown; code?: unknown; reason?: unknown } }).error
                    : undefined
            throw new AuthRequestError(
                typeof error?.message === "string"
                    ? error.message
                    : `Auth request failed (${response.status}).`,
                {
                    status: response.status,
                    code: typeof error?.code === "string" ? error.code : undefined,
                    reason: typeof error?.reason === "string" ? error.reason : undefined,
                },
            )
        }
        return payload as T
    }

    private storeSession(session: SessionResponse): StoredSession {
        const stored: StoredSession = {
            accessToken: session.access_token,
            refreshToken: session.refresh_token,
            expiresAt: Date.now() + session.expires_in * 1000,
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
        this.notify(stored.accessToken)
        return stored
    }

    private readSession(): StoredSession | null {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw === null) {
            return null
        }
        try {
            const parsed = JSON.parse(raw) as StoredSession
            if (typeof parsed.accessToken === "string" && typeof parsed.refreshToken === "string") {
                return parsed
            }
        } catch {
            // Fall through to clearing the malformed value.
        }
        localStorage.removeItem(STORAGE_KEY)
        return null
    }

    private clearSession(): void {
        try {
            localStorage.removeItem(STORAGE_KEY)
        } catch {
            // Storage unavailable: listeners still hear the sign-out.
        }
        this.notify(null)
    }

    /**
     * Revokes a refresh token without blocking: posts the raw token once
     * (keepalive) and, in parallel, queues only its hash for retries. If the
     * server confirms before the hash is written, nothing is queued.
     */
    private revoke(refreshToken: string): void {
        let hash: string | undefined
        const hashing = sha256Hex(refreshToken).then((h) => {
            hash = h
            if (!this.revocationsConfirmed.has(h)) {
                this.queueRevocation(h)
            }
        })
        void this.postRevocation({ refresh_token: refreshToken }).then(async (done) => {
            if (!done) {
                return
            }
            await hashing.catch(() => undefined)
            if (hash !== undefined) {
                this.revocationsConfirmed.add(hash)
                this.dropRevocation(hash)
            }
        })
        void hashing.catch(() => undefined)
    }

    /**
     * POSTs one revocation. True once the server has given a final answer:
     * 2xx, 400 (a backend that predates `token_hash`; retrying cannot help)
     * or 401. Anything else — network failure, 403/404 from a gateway,
     * 408, 429, 5xx — is retried later.
     */
    private async postRevocation(body: { refresh_token: string } | { token_hash: string }): Promise<boolean> {
        try {
            const response = await fetch(`${this.authUrl}/signout`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
                keepalive: true,
            })
            return response.ok || response.status === 400 || response.status === 401
        } catch {
            return false
        }
    }

    private readPendingRevocations(): PendingRevocation[] {
        try {
            const parsed: unknown = JSON.parse(localStorage.getItem(PENDING_REVOCATIONS_KEY) ?? "[]")
            if (!Array.isArray(parsed)) {
                return []
            }
            return parsed.filter(
                (e): e is PendingRevocation =>
                    typeof e === "object" &&
                    e !== null &&
                    typeof (e as PendingRevocation).tokenHash === "string" &&
                    typeof (e as PendingRevocation).authUrl === "string" &&
                    typeof (e as PendingRevocation).expiresAt === "number",
            )
        } catch {
            return []
        }
    }

    /** Never throws: a full or blocked storage only costs the retry. */
    private writePendingRevocations(entries: PendingRevocation[]): void {
        try {
            if (entries.length === 0) {
                localStorage.removeItem(PENDING_REVOCATIONS_KEY)
            } else {
                localStorage.setItem(PENDING_REVOCATIONS_KEY, JSON.stringify(entries))
            }
        } catch {
            // Storage refused the write; the in-flight request is the only attempt.
        }
    }

    private queueRevocation(tokenHash: string): void {
        const queue = this.readPendingRevocations().filter((e) => e.tokenHash !== tokenHash)
        queue.push({ tokenHash, authUrl: this.authUrl, expiresAt: Date.now() + PENDING_REVOCATION_TTL_MS })
        this.writePendingRevocations(queue.slice(-MAX_PENDING_REVOCATIONS))
    }

    private dropRevocation(tokenHash: string): void {
        const queue = this.readPendingRevocations()
        const kept = queue.filter((e) => e.tokenHash !== tokenHash)
        if (kept.length !== queue.length) {
            this.writePendingRevocations(kept)
        }
    }

    /**
     * Retries this backend's queued revocations by hash, in parallel and
     * without blocking the caller. Expired entries are dropped unsent;
     * entries for another auth API (another app on this origin) are left
     * for that app.
     */
    private async flushPendingRevocations(): Promise<void> {
        if (typeof window === "undefined" || typeof localStorage === "undefined") {
            return
        }
        const now = Date.now()
        const queue = this.readPendingRevocations()
        const live = queue.filter((e) => e.expiresAt > now)
        if (live.length !== queue.length) {
            this.writePendingRevocations(live)
        }
        const mine = live.filter(
            (e) => e.authUrl === this.authUrl && !this.revocationsInFlight.has(e.tokenHash),
        )
        await Promise.all(
            mine.map(async ({ tokenHash }) => {
                this.revocationsInFlight.add(tokenHash)
                try {
                    if (await this.postRevocation({ token_hash: tokenHash })) {
                        this.revocationsConfirmed.add(tokenHash)
                        this.dropRevocation(tokenHash)
                    }
                } finally {
                    this.revocationsInFlight.delete(tokenHash)
                }
            }),
        )
    }

    private async requireToken(): Promise<string> {
        const token = await this.getToken()
        if (token === null) {
            throw new Error("You must be signed in to manage two-factor authentication.")
        }
        return token
    }

    /**
     * Where redirect flows (OAuth, emailed links) return: the page the person
     * started on, usually the sign-in or sign-up page carrying its returnTo,
     * which forwards a signed-in visitor into the app. The site root would
     * strand them on a marketing home.
     */
    private resolveRedirectTo(): string {
        if (this.redirectTo !== undefined && this.redirectTo !== "") {
            return this.redirectTo
        }
        return `${window.location.origin}${window.location.pathname}${window.location.search}`
    }

    private notify(token: string | null): void {
        for (const listener of this.listeners) {
            listener(token)
        }
    }
}
