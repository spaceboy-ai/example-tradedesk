import { AuthRequestError, BuiltinAuthClient } from "@base/core"
import { afterEach, describe, expect, it, vi } from "vitest"

// Settings changes a password with the current one, and acts on the auth
// API's refusal reason (verify by email, ask for the current password).

const AUTH_URL = "https://auth.example/auth__request__api"
const SESSION_KEY = "base.builtinAuthSession"

function signedIn(): void {
    localStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
            accessToken: "access-1",
            refreshToken: "refresh-1",
            expiresAt: Date.now() + 3_600_000,
        }),
    )
}

function answer(status: number, body: unknown = {}): Response {
    return { ok: status >= 200 && status < 300, status, json: async () => body } as Response
}

describe("BuiltinAuthClient password change", () => {
    afterEach(() => {
        vi.unstubAllGlobals()
        localStorage.clear()
    })

    it("sends the current password with the new one", async () => {
        signedIn()
        const fetchStub = vi.fn(async () => answer(200))
        vi.stubGlobal("fetch", fetchStub)
        const client = new BuiltinAuthClient({ authUrl: AUTH_URL })
        await client.updatePassword("a-new-password", "the-old-password")
        const passwordCall = (fetchStub.mock.calls as unknown as [string, RequestInit][]).find(([url]) =>
            url.endsWith("/password"),
        )!
        expect(JSON.parse(passwordCall[1].body as string)).toEqual({
            password: "a-new-password",
            current_password: "the-old-password",
        })
        expect((passwordCall[1].headers as Record<string, string>).Authorization).toBe("Bearer access-1")
    })

    it("surfaces the refusal reason", async () => {
        signedIn()
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string) =>
                url.endsWith("/password")
                    ? answer(409, {
                          error: {
                              code: "FAILED_PRECONDITION",
                              message: "Verify it's you before setting a password.",
                              reason: "recent_sign_in_required",
                          },
                      })
                    : answer(200),
            ),
        )
        const client = new BuiltinAuthClient({ authUrl: AUTH_URL })
        const error = await client.updatePassword("a-new-password").catch((caught: unknown) => caught)
        expect(error).toBeInstanceOf(AuthRequestError)
        expect(error).toMatchObject({
            status: 409,
            code: "FAILED_PRECONDITION",
            reason: "recent_sign_in_required",
            message: "Verify it's you before setting a password.",
        })
    })

    it("reads the password status, and reports unknown when the route is missing", async () => {
        signedIn()
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => answer(200, { has_password: true, recent_sign_in: false })),
        )
        const client = new BuiltinAuthClient({ authUrl: AUTH_URL })
        expect(await client.fetchPasswordStatus()).toEqual({ hasPassword: true, recentSignIn: false })

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => answer(404)),
        )
        expect(await client.fetchPasswordStatus()).toBeUndefined()
    })
})
