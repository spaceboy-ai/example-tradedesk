import { cleanup, render, screen } from "@testing-library/react"
import {
    AuthCard,
    AuthScreen,
    rawThemeContract,
    setThemeContractOverride,
    surfaceTokensFor,
    type RepobotThemeConfig,
} from "@base/design-system"
import React from "react"
import { afterAll, afterEach, describe, expect, it } from "vitest"

/**
 * The sign-in surface wears the theme's design direction (repobot.theme.json
 * `direction`, `surfaces.auth`), takes its words per view from `copy`
 * (repobot.project.json `auth.copy`), and exposes data-* hooks. With no
 * direction nothing is added, so existing projects render as before.
 */

const withoutDirection: RepobotThemeConfig = { ...rawThemeContract, direction: null, surfaces: null }

const direction = {
    ground: "#ffd23f",
    surface: "#ffffff",
    ink: "#1b1446",
    accent: "#ff5b35",
    accentInk: "#1b1446",
    displayFont: "'Bricolage Grotesque', system-ui, sans-serif",
    outline: 3,
    shadow: { style: "hard", x: 6, y: 6 },
    radius: { md: 16, lg: 28, control: 999 },
} as const

afterEach(() => cleanup())
afterAll(() => setThemeContractOverride(rawThemeContract))

function renderScreen(): HTMLElement {
    render(
        <AuthScreen>
            <AuthCard appName="Wend" />
        </AuthScreen>,
    )
    return document.querySelector<HTMLElement>("[data-auth-surface]")!
}

describe("sign-in surface and the design direction", () => {
    it("adds nothing without a direction", () => {
        setThemeContractOverride(withoutDirection)
        const root = renderScreen()
        expect(root.hasAttribute("data-direction")).toBe(false)
        expect(root.getAttribute("style")).toBeNull()
    })

    it("paints the direction's tokens on the screen root", () => {
        const theme = { ...rawThemeContract, direction } as RepobotThemeConfig
        setThemeContractOverride(theme)
        const root = renderScreen()
        expect(root.getAttribute("data-direction")).toBe("auth")
        expect(root.style.getPropertyValue("--sb-ground")).toBe("#ffd23f")
        expect(root.style.getPropertyValue("--sb-outline")).toBe("3px solid #1b1446")
        expect(root.style.getPropertyValue("--sb-shadow")).toBe("6px 6px 0 #1b1446")
        expect(root.style.getPropertyValue("--sb-radius-lg")).toBe("28px")
        expect(root.style.getPropertyValue("--sb-radius-control")).toBe("999px")
        expect(root.style.getPropertyValue("--sb-accent-ink")).toBe("#1b1446")
        expect(root.style.getPropertyValue("--sb-display-font")).toContain("Bricolage Grotesque")
    })

    it("lets surfaces.auth override the direction", () => {
        setThemeContractOverride({
            ...rawThemeContract,
            direction,
            surfaces: { auth: { ground: "#5cc8ff" } },
        } as RepobotThemeConfig)
        const root = renderScreen()
        expect(root.style.getPropertyValue("--sb-ground")).toBe("#5cc8ff")
        expect(root.style.getPropertyValue("--sb-accent")).toBe("#ff5b35")
    })

    it("replaces an unreadable accent ink", () => {
        const tokens = surfaceTokensFor(
            { ...rawThemeContract, direction: { ...direction, accent: "#1b1446", accentInk: "#22204a" } },
            "auth",
        )!
        expect(tokens.accentInk).not.toBe("#22204a")
        expect(tokens.accentInkContrast).toBeGreaterThanOrEqual(4.5)
    })
})

describe("sign-in copy and hooks", () => {
    it("takes title and subtitle per view, filling {appName}", () => {
        setThemeContractOverride(withoutDirection)
        render(
            <AuthCard
                appName="Wend"
                initialView="code"
                copy={{
                    start: { title: "Back to {appName}" },
                    code: { title: "Your code is on its way", subtitle: "Six digits from {appName}." },
                }}
            />,
        )
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your code is on its way")
        expect(document.querySelector('[data-auth-part="subtitle"]')?.textContent).toBe(
            "Six digits from Wend.",
        )
        const card = document.querySelector("[data-auth-card]")!
        expect(card.getAttribute("data-auth-view")).toBe("code")
    })

    it("keeps the defaults for views the copy leaves out", () => {
        setThemeContractOverride(withoutDirection)
        render(<AuthCard appName="Wend" copy={{ code: { title: "Your code" } }} />)
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Welcome back")
        expect(document.querySelector('[data-brand-mark="initial"]')).not.toBeNull()
    })
})

describe("default sign-in panel copy is true for any project", () => {
    it("names only the configured methods", async () => {
        const { methodSentence } = await import("../../src/View/LoginPage/authPanelCopy")
        expect(methodSentence(["email-code"])).toBe("Sign in with a code sent to your email.")
        expect(methodSentence(["password", "email-code"])).toBe(
            "Sign in with a code sent to your email or your email and password.",
        )
        expect(methodSentence(["email-code", "google", "apple"])).toBe(
            "Sign in with a code sent to your email or your Google or Apple account.",
        )
        expect(methodSentence(["anonymous"])).toBe("Continue as a guest.")
        for (const sentence of [methodSentence(["email-code"]), methodSentence(["google"])]) {
            expect(sentence).not.toMatch(/password|teammate|workspace/i)
        }
    })
})
