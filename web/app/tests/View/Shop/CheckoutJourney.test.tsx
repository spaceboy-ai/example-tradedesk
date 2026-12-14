import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { rawThemeContract, setThemeContractOverride, type RepobotThemeConfig } from "@base/design-system"
import React from "react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { appName } from "../../../src/View/Brand/BrandMark"
import * as styles from "../../../src/View/Shop/Checkout.styles.css"
import CheckoutCancelledPage from "../../../src/View/Shop/CheckoutCancelledPage"
import CheckoutSuccessPage from "../../../src/View/Shop/CheckoutSuccessPage"
import TestCheckoutPage from "../../../src/View/Shop/TestCheckoutPage"

/**
 * The kernel's checkout journey (test checkout, success, cancelled): copy from
 * the session and the project name only (no sample-shop sentences), the
 * session's returnPath as the way back, data-checkout-* hooks, and the theme's
 * `checkout` surface applied only when a direction is declared.
 */

const { sessionQueryMock } = vi.hoisted(() => ({ sessionQueryMock: vi.fn() }))

vi.mock("../../../src/generated/graphql/types", () => ({
    useCheckoutSessionQuery: (...args: unknown[]) => sessionQueryMock(...args),
    useCompleteTestCheckoutSessionMutation: () => [vi.fn(), { loading: false }],
}))

/** Sentences from the sample bookshop that must never reach the kernel journey. */
const SAMPLE_SHOP = /signed|author|your copy|on its way|bookshop|back to the shop|right here/i

const baseSession = {
    id: "csn_1",
    provider: "LOCAL",
    status: "PAID",
    mode: "PAYMENT",
    checkoutUrl: "http://localhost:5173/checkout/test?session=csn_1",
    productKey: "starter",
    productName: "Starter pack",
    amountTotal: 2400,
    currency: "usd",
    recurringInterval: null,
    deliveryAvailable: false,
    returnPath: null,
    successMessage: null,
    createdTime: "2026-12-01T00:00:00Z",
}

function givenSession(overrides: Record<string, unknown> = {}): void {
    sessionQueryMock.mockReturnValue({
        data: { checkoutSession: { ...baseSession, ...overrides } },
        loading: false,
        error: undefined,
        refetch: vi.fn(),
    })
}

function Landed(): React.ReactElement {
    const location = useLocation()
    return <p data-testid="landed">{`${location.pathname}${location.search}${location.hash}`}</p>
}

function renderAt(entry: string): void {
    render(
        <MemoryRouter initialEntries={[entry]}>
            <Routes>
                <Route path="/checkout/test" element={<TestCheckoutPage />} />
                <Route path="/checkout/success" element={<CheckoutSuccessPage />} />
                <Route path="/checkout/cancelled" element={<CheckoutCancelledPage />} />
                <Route path="*" element={<Landed />} />
            </Routes>
        </MemoryRouter>,
    )
}

function pageRoot(): HTMLElement {
    return document.querySelector<HTMLElement>("[data-checkout-page]")!
}

const withoutDirection: RepobotThemeConfig = { ...rawThemeContract, direction: null, surfaces: null }

beforeEach(() => {
    sessionQueryMock.mockReset()
    setThemeContractOverride(withoutDirection)
})
afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
})
afterAll(() => setThemeContractOverride(rawThemeContract))

describe("checkout journey copy", () => {
    it("confirms with the product name, amount and app name — no sample-shop sentences", () => {
        givenSession()
        renderAt("/checkout/success?session=csn_1")
        expect(screen.getByRole("heading", { name: "Thank you!" })).toBeTruthy()
        expect(screen.getByText("Your payment for Starter pack is complete.")).toBeTruthy()
        expect(document.querySelector("[data-checkout-amount]")!.textContent).toBe("$24.00")
        expect(screen.getByRole("link", { name: `← Back to ${appName}` }).getAttribute("href")).toBe("/")
        expect(document.body.textContent).not.toMatch(SAMPLE_SHOP)
    })

    it("uses the product's own successMessage when the catalog sets one", () => {
        givenSession({ successMessage: "Your workspace is ready." })
        renderAt("/checkout/success?session=csn_1")
        expect(screen.getByText("Your workspace is ready.")).toBeTruthy()
    })

    it("speaks of a subscription for subscription sessions", () => {
        givenSession({ mode: "SUBSCRIPTION", recurringInterval: "MONTH", productName: "Pro" })
        renderAt("/checkout/success?session=csn_1")
        expect(screen.getByText("Your Pro subscription is active.")).toBeTruthy()
        expect(document.querySelector("[data-checkout-amount]")!.textContent).toBe("$24.00 / month")
    })

    it("keeps the cancelled page plain without a session: no query, home link, no sample shop", () => {
        sessionQueryMock.mockReturnValue({ data: undefined, loading: false, error: undefined })
        renderAt("/checkout/cancelled")
        expect(sessionQueryMock.mock.calls[0]![0].skip).toBe(true)
        expect(screen.getByRole("heading", { name: "Checkout cancelled" })).toBeTruthy()
        expect(screen.getByText(/nothing was charged/)).toBeTruthy()
        expect(screen.getByRole("link", { name: `← Back to ${appName}` }).getAttribute("href")).toBe("/")
        expect(document.body.textContent).not.toMatch(SAMPLE_SHOP)
    })

    it("labels the test checkout for any app, not a shop", () => {
        givenSession({ status: "PENDING" })
        renderAt("/checkout/test?session=csn_1")
        expect(screen.getByText(/Deployed apps use Stripe/)).toBeTruthy()
        expect(document.querySelector("[data-checkout-product]")!.textContent).toBe("Starter pack")
        expect(document.body.textContent).not.toMatch(SAMPLE_SHOP)
    })
})

describe("checkout return path", () => {
    it("sends a verified PAID buyer to the returnPath with ?session=<id>", async () => {
        givenSession({ returnPath: "/orders?tab=recent#top" })
        renderAt("/checkout/success?session=csn_1")
        await waitFor(() => {
            expect(screen.getByTestId("landed").textContent).toBe("/orders?tab=recent&session=csn_1#top")
        })
    })

    it("does not leave while payment is still confirming, but links on", () => {
        givenSession({ status: "PENDING", returnPath: "/orders" })
        renderAt("/checkout/success?session=csn_1")
        expect(screen.getByRole("heading", { name: "Confirming your payment…" })).toBeTruthy()
        expect(screen.getByRole("link", { name: `Continue to ${appName}` }).getAttribute("href")).toBe(
            "/orders?session=csn_1",
        )
    })

    it("stays for a download, with Continue as the way on", () => {
        vi.stubEnv("VITE_GRAPHQL_URL", "http://localhost:5001/demo/us-central1/graphql__request__api")
        givenSession({ returnPath: "/orders", deliveryAvailable: true })
        renderAt("/checkout/success?session=csn_1")
        expect(screen.getByRole("link", { name: "Download your purchase" })).toBeTruthy()
        expect(screen.getByRole("link", { name: `Continue to ${appName}` }).getAttribute("href")).toBe(
            "/orders?session=csn_1",
        )
    })

    it("ignores a return path that is not a same-origin path", () => {
        givenSession({ returnPath: "//evil.example/phish" })
        renderAt("/checkout/success?session=csn_1")
        expect(screen.getByRole("heading", { name: "Thank you!" })).toBeTruthy()
        expect(screen.queryByTestId("landed")).toBeNull()
    })

    it("offers the returnPath as the cancelled page's primary action", () => {
        givenSession({ status: "PENDING", returnPath: "/pricing" })
        renderAt("/checkout/cancelled?session=csn_1")
        const back = screen.getByRole("link", { name: `Back to ${appName}` })
        expect(back.getAttribute("href")).toBe("/pricing")
        expect(back.hasAttribute("data-checkout-primary")).toBe(true)
        expect(screen.getByText(/Starter pack is here whenever you're ready/)).toBeTruthy()
    })

    it("routes the test checkout's cancel link through the session only with a return path", () => {
        givenSession({ status: "PENDING" })
        renderAt("/checkout/test?session=csn_1")
        expect(screen.getByRole("link", { name: "Cancel and go back" }).getAttribute("href")).toBe(
            "/checkout/cancelled",
        )
        cleanup()
        givenSession({ status: "PENDING", returnPath: "/pricing" })
        renderAt("/checkout/test?session=csn_1")
        expect(screen.getByRole("link", { name: "Cancel and go back" }).getAttribute("href")).toBe(
            "/checkout/cancelled?session=csn_1",
        )
    })
})

describe("checkout surface and the design direction", () => {
    it("adds nothing without a direction", () => {
        givenSession()
        renderAt("/checkout/success?session=csn_1")
        const root = pageRoot()
        expect(root.getAttribute("data-checkout-page")).toBe("success")
        expect(root.getAttribute("data-checkout-status")).toBe("paid")
        expect(root.hasAttribute("data-direction")).toBe(false)
        expect(root.getAttribute("style")).toBeNull()
        expect(root.className).toBe(styles.page)
        expect(document.querySelector("[data-checkout-card]")!.className).toBe(styles.card)
        expect(document.querySelector("[data-checkout-title]")!.className).toBe(styles.heading)
    })

    it("paints the direction's tokens and direction classes when one is declared", () => {
        setThemeContractOverride({
            ...rawThemeContract,
            direction: {
                ground: "#ffd23f",
                surface: "#ffffff",
                ink: "#1b1446",
                accent: "#ff5b35",
                accentInk: "#1b1446",
                displayFont: "'Bricolage Grotesque', system-ui, sans-serif",
                outline: 3,
                shadow: { style: "hard", x: 6, y: 6 },
                radius: { md: 16, lg: 28, control: 999 },
            },
        } as RepobotThemeConfig)
        givenSession({ status: "PENDING" })
        renderAt("/checkout/test?session=csn_1")
        const root = pageRoot()
        expect(root.getAttribute("data-direction")).toBe("checkout")
        expect(root.style.getPropertyValue("--sb-ground")).toBe("#ffd23f")
        expect(root.style.getPropertyValue("--sb-outline")).toBe("3px solid #1b1446")
        expect(root.className).toContain(styles.pageDirected)
        expect(document.querySelector("[data-checkout-card]")!.className).toContain(styles.cardDirected)
        expect(document.querySelector("[data-checkout-title]")!.className).toContain(styles.headingDirected)
        expect(document.querySelector("[data-checkout-primary]")!.className).toContain(
            styles.payButtonDirected,
        )
    })
})
