import { createHash } from "node:crypto"
import { BuiltinAuthClient } from "@base/core"
import { afterEach, describe, expect, it, vi } from "vitest"

// Sign-out must leave the signed-in view at once. The auth function scales to
// zero, and a cold POST /signout took 12-22 s in production while the old
// client awaited it before clearing the session. Revocation still has to
// reach the server: the raw token is posted once, and only its SHA-256 is
// queued for retries, so nothing left on the device can mint a session.

const AUTH_URL = "https://auth.example/auth__request__api"
const OTHER_AUTH_URL = "https://other.example/auth__request__api"
const SESSION_KEY = "base.builtinAuthSession"
const PENDING_KEY = "base.pendingRevocations"

interface Pending {
    tokenHash: string
    authUrl: string
    expiresAt: number
}

/** Placeholder refresh tokens, built at run time so no literal looks like a credential. */
const token = (label: string): string => ["fixture", "refresh", label].join("-")

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex")

function storeSession(refreshToken: string, expiresInMs = 3_600_000, accessToken = "access-1"): void {
    localStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ accessToken, refreshToken, expiresAt: Date.now() + expiresInMs }),
    )
}

function storedRefreshToken(): string | undefined {
    const raw = localStorage.getItem(SESSION_KEY)
    return raw === null ? undefined : (JSON.parse(raw) as { refreshToken: string }).refreshToken
}

function pending(): Pending[] {
    return JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]") as Pending[]
}

function answer(status: number, body: unknown = {}): Response {
    return { ok: status >= 200 && status < 300, status, json: async () => body } as Response
}

type Call = [string, RequestInit]

function signoutBodies(stub: ReturnType<typeof vi.fn>): Record<string, string>[] {
    return (stub.mock.calls as unknown as Call[])
        .filter(([url]) => url.endsWith("/signout"))
        .map(([, init]) => JSON.parse(init.body as string) as Record<string, string>)
}

/** A fetch that never answers until released, like a cold function. */
function hangingFetch(): { fetchStub: ReturnType<typeof vi.fn>; release: (status: number) => void } {
    let releaseAll: ((status: number) => void) | undefined
    const gate = new Promise<number>((resolve) => {
        releaseAll = resolve
    })
    const fetchStub = vi.fn(async () => answer(await gate))
    vi.stubGlobal("fetch", fetchStub)
    return { fetchStub, release: (status) => releaseAll?.(status) }
}

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
})

describe("BuiltinAuthClient.signOut", () => {
    it("clears the session and notifies at once while the server never answers", async () => {
        storeSession(token("a"))
        const { fetchStub, release } = hangingFetch()
        const client = new BuiltinAuthClient({ authUrl: AUTH_URL })
        const seen: (string | null)[] = []
        client.onAuthStateChange((t) => seen.push(t))

        await client.signOut()

        expect(seen).toEqual([null])
        expect(localStorage.getItem(SESSION_KEY)).toBeNull()
        await expect(client.getToken()).resolves.toBeNull()
        const [url, init] = fetchStub.mock.calls[0] as unknown as Call
        expect(url).toBe(`${AUTH_URL}/signout`)
        expect(init.keepalive).toBe(true)
        expect(JSON.parse(init.body as string)).toEqual({ refresh_token: token("a") })

        release(200)
        await vi.waitFor(() => expect(pending()).toEqual([]))
    })

    it("queues only the token's hash, never the refresh token itself", async () => {
        storeSession(token("b"))
        hangingFetch()
        await new BuiltinAuthClient({ authUrl: AUTH_URL }).signOut()

        await vi.waitFor(() => expect(pending()).toHaveLength(1))
        expect(pending()[0]).toMatchObject({ tokenHash: sha256(token("b")), authUrl: AUTH_URL })
        const everything = Object.keys(localStorage)
            .map((k) => localStorage.getItem(k))
            .join("\n")
        expect(everything).not.toContain(token("b"))
    })

    it("retries by hash on the next page load and forgets it once confirmed", async () => {
        storeSession(token("c"))
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")))
        await new BuiltinAuthClient({ authUrl: AUTH_URL }).signOut()
        await vi.waitFor(() => expect(pending()).toHaveLength(1))

        const retry = vi.fn().mockResolvedValue(answer(200))
        vi.stubGlobal("fetch", retry)
        new BuiltinAuthClient({ authUrl: AUTH_URL })
        await vi.waitFor(() => expect(pending()).toEqual([]))
        expect(signoutBodies(retry)).toEqual([{ token_hash: sha256(token("c")) }])
    })

    it.each([
        [200, false],
        [400, false], // a backend that predates token_hash: give up, as the old best-effort flow did
        [401, false],
        [403, true],
        [404, true],
        [408, true],
        [429, true],
        [503, true],
    ])("after the server answers %i the entry is kept: %s", async (status, kept) => {
        localStorage.setItem(
            PENDING_KEY,
            JSON.stringify([
                { tokenHash: sha256(token("d")), authUrl: AUTH_URL, expiresAt: Date.now() + 60_000 },
            ]),
        )
        const stub = vi.fn().mockResolvedValue(answer(status))
        vi.stubGlobal("fetch", stub)
        new BuiltinAuthClient({ authUrl: AUTH_URL })
        await vi.waitFor(() => expect(stub).toHaveBeenCalledTimes(1))
        await vi.waitFor(() => expect(pending()).toHaveLength(kept ? 1 : 0))
    })

    it("drops expired entries unsent and leaves another backend's entries alone", async () => {
        const expired = { tokenHash: sha256(token("old")), authUrl: AUTH_URL, expiresAt: Date.now() - 1 }
        const foreign = {
            tokenHash: sha256(token("x")),
            authUrl: OTHER_AUTH_URL,
            expiresAt: Date.now() + 60_000,
        }
        localStorage.setItem(PENDING_KEY, JSON.stringify([expired, foreign]))
        const stub = vi.fn().mockResolvedValue(answer(200))
        vi.stubGlobal("fetch", stub)
        new BuiltinAuthClient({ authUrl: AUTH_URL })
        await vi.waitFor(() => expect(pending()).toEqual([foreign]))
        expect(stub).not.toHaveBeenCalled()
    })

    it("still signs out when storage refuses every write", async () => {
        // Storage at quota: reads and removals work, every write throws.
        const items = new Map<string, string>()
        items.set(
            SESSION_KEY,
            JSON.stringify({
                accessToken: "access-1",
                refreshToken: token("e"),
                expiresAt: Date.now() + 3_600_000,
            }),
        )
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => items.get(key) ?? null,
            removeItem: (key: string) => void items.delete(key),
            setItem: () => {
                throw new DOMException("quota", "QuotaExceededError")
            },
            clear: () => items.clear(),
            key: (i: number) => [...items.keys()][i] ?? null,
            get length() {
                return items.size
            },
        } satisfies Storage)
        const stub = vi.fn().mockResolvedValue(answer(200))
        vi.stubGlobal("fetch", stub)
        const client = new BuiltinAuthClient({ authUrl: AUTH_URL })
        const seen: (string | null)[] = []
        client.onAuthStateChange((t) => seen.push(t))

        await expect(client.signOut()).resolves.toBeUndefined()

        expect(seen).toEqual([null])
        expect(localStorage.getItem(SESSION_KEY)).toBeNull()
        await vi.waitFor(() => expect(signoutBodies(stub)).toEqual([{ refresh_token: token("e") }]))
    })
})

describe("a token refresh racing a sign-out", () => {
    /** /token answers only when released; /signout answers 200 at once. */
    function refreshGate(
        minted: string,
        ok = true,
    ): { stub: ReturnType<typeof vi.fn>; answerRefresh: () => void } {
        let open: (() => void) | undefined
        const gate = new Promise<void>((resolve) => {
            open = resolve
        })
        const stub = vi.fn(async (url: string) => {
            if (url.endsWith("/token")) {
                await gate
                return ok
                    ? answer(200, { access_token: "access-new", refresh_token: minted, expires_in: 3600 })
                    : answer(401, { error: { message: "Invalid or expired refresh token." } })
            }
            return answer(200)
        })
        vi.stubGlobal("fetch", stub)
        return { stub, answerRefresh: () => open?.() }
    }

    it("in the same tab cannot restore the session, and the minted token is revoked", async () => {
        storeSession(token("old"), 0) // expired: getToken refreshes
        const { stub, answerRefresh } = refreshGate(token("new"))
        const client = new BuiltinAuthClient({ authUrl: AUTH_URL })

        const tokenPromise = client.getToken()
        await client.signOut()
        answerRefresh()

        await expect(tokenPromise).resolves.toBeNull()
        expect(localStorage.getItem(SESSION_KEY)).toBeNull()
        await vi.waitFor(() =>
            expect(
                signoutBodies(stub)
                    .map((b) => b.refresh_token)
                    .sort(),
            ).toEqual([token("new"), token("old")]),
        )
    })

    it("in another tab cannot restore the session either", async () => {
        storeSession(token("old"), 0)
        const { stub, answerRefresh } = refreshGate(token("new"))
        const tabOne = new BuiltinAuthClient({ authUrl: AUTH_URL })
        const tabTwo = new BuiltinAuthClient({ authUrl: AUTH_URL })

        const tabTwoToken = tabTwo.getToken() // tab two's refresh is on the wire
        await tabOne.signOut()
        answerRefresh()

        await expect(tabTwoToken).resolves.toBeNull()
        expect(localStorage.getItem(SESSION_KEY)).toBeNull()
        await vi.waitFor(() =>
            expect(signoutBodies(stub).map((b) => b.refresh_token)).toContain(token("new")),
        )
    })

    it("that fails after the next person signed in leaves their session alone", async () => {
        storeSession(token("a"), 0)
        const { answerRefresh } = refreshGate(token("unused"), false)
        const client = new BuiltinAuthClient({ authUrl: AUTH_URL })

        const aToken = client.getToken()
        await client.signOut()
        storeSession(token("b"), 3_600_000, "access-b") // B signs in on the same tab
        answerRefresh()

        await aToken
        expect(storedRefreshToken()).toBe(token("b"))
        await expect(client.getToken()).resolves.toBe("access-b")
    })

    it("follows a sign-out made in another tab", () => {
        storeSession(token("f"))
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(answer(200)))
        const client = new BuiltinAuthClient({ authUrl: AUTH_URL })
        const seen: (string | null)[] = []
        client.onAuthStateChange((t) => seen.push(t))

        localStorage.removeItem(SESSION_KEY)
        window.dispatchEvent(new StorageEvent("storage", { key: SESSION_KEY, newValue: null }))

        expect(seen).toEqual([null])
    })
})
