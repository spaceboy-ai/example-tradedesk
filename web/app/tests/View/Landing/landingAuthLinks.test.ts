import type { MarketingShellConfig } from "@ui"
import { describe, expect, it } from "vitest"
import { isGuestSession, withSignedInAppEntry } from "../../../src/View/Landing/landingAuthLinks"

const appEntry = { label: "Overview", href: "/overview" }
const authPaths = ["/login", "/signup"]

const saasShell: MarketingShellConfig = {
    nav: {
        content: {
            logo: { name: "Outlay" },
            links: [
                { label: "Features", href: "/features" },
                { label: "Pricing", href: "/pricing" },
            ],
            cta: { label: "Sign in", href: "/login" },
        },
    },
    footer: {
        variant: "simple",
        content: {
            links: [
                { label: "Features", href: "/features" },
                { label: "Sign in", href: "/login" },
                { label: "Start free", href: "/signup?plan=team" },
            ],
        },
    },
}

describe("withSignedInAppEntry", () => {
    it("turns the nav's Sign in button into the app entry", () => {
        const shell = withSignedInAppEntry(saasShell, appEntry, authPaths)
        expect(shell?.nav?.content.cta).toEqual(appEntry)
        expect(shell?.nav?.content.links?.map((link) => link.label)).toEqual(["Features", "Pricing"])
    })

    it("collapses the footer's auth links into one app entry in place of the first", () => {
        const shell = withSignedInAppEntry(saasShell, appEntry, authPaths)
        expect(shell?.footer?.content.links).toEqual([
            { label: "Features", href: "/features" },
            { label: "Overview", href: "/overview", anchor: undefined },
        ])
    })

    it("drops auth links from the nav row when the CTA already became the app entry", () => {
        const shell = withSignedInAppEntry(
            {
                nav: {
                    content: {
                        logo: { name: "Site" },
                        links: [{ label: "Log in", href: "/login" }],
                        cta: { label: "Start free", href: "/signup" },
                    },
                },
            },
            appEntry,
            authPaths,
        )
        expect(shell?.nav?.content.links).toEqual([])
        expect(shell?.nav?.content.cta).toEqual(appEntry)
    })

    it("leaves non-auth CTAs and anchors alone", () => {
        const shell = withSignedInAppEntry(
            {
                nav: {
                    content: {
                        logo: { name: "Site" },
                        cta: { label: "Get started", anchor: "lead-form" },
                    },
                },
            },
            appEntry,
            authPaths,
        )
        expect(shell?.nav?.content.cta).toEqual({ label: "Get started", anchor: "lead-form" })
    })

    it("passes an absent shell through", () => {
        expect(withSignedInAppEntry(undefined, appEntry, authPaths)).toBeUndefined()
    })
})

function tokenWithClaims(claims: Record<string, unknown>): string {
    const encode = (value: object): string =>
        btoa(JSON.stringify(value)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")
    return `${encode({ alg: "HS256" })}.${encode(claims)}.signature`
}

describe("isGuestSession", () => {
    it("recognizes an anonymous guest token", () => {
        expect(isGuestSession(tokenWithClaims({ sub: "auid_1", is_anonymous: true }))).toBe(true)
    })

    it("treats an email session, a missing token, and garbage as not a guest", () => {
        expect(isGuestSession(tokenWithClaims({ sub: "auid_2", email: "buyer@example.test" }))).toBe(false)
        expect(isGuestSession(undefined)).toBe(false)
        expect(isGuestSession("not-a-jwt")).toBe(false)
        expect(isGuestSession("a.%%%.c")).toBe(false)
    })
})
