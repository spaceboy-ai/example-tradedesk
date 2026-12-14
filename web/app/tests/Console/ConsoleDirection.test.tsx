import { cleanup, render, screen } from "@testing-library/react"
import {
    rawThemeContract,
    setThemeContractOverride,
    surfaceTokensFor,
    type RepobotThemeConfig,
} from "@base/design-system"
import {
    Card,
    ConsoleScope,
    ConsoleShell,
    Facts,
    Page,
    PageHead,
    StatTiles,
    Status,
    Timeline,
} from "@ui/console"
import React from "react"
import { afterAll, afterEach, describe, expect, it } from "vitest"

/**
 * The console reads the design direction's tokens (repobot.theme.json →
 * `direction`, `surfaces.console`) at its roots, and only when a direction
 * exists. The contract is set explicitly here, so the committed theme does
 * not decide the outcome.
 */

const withoutDirection: RepobotThemeConfig = { ...rawThemeContract, direction: null, surfaces: null }

const direction = {
    ground: "#ffd23f",
    surface: "#ffffff",
    ink: "#1b1446",
    accent: "#ff5b35",
    displayFont: "'Bricolage Grotesque', system-ui, sans-serif",
    bodyFont: "'Nunito', system-ui, sans-serif",
    outline: 3,
    shadow: { style: "hard", x: 6, y: 6, color: "#1b1446" },
    radius: 28,
} as const

function theme(consoleOverride?: Record<string, unknown>): RepobotThemeConfig {
    return {
        ...rawThemeContract,
        direction,
        surfaces: consoleOverride === undefined ? null : { console: consoleOverride },
    } as RepobotThemeConfig
}

const sections = [{ id: "main", items: [{ id: "/console", label: "Overview" }] }]

function renderShell(): HTMLElement {
    render(
        <ConsoleShell title="Acme" sections={sections} activeItemId="/console" onItemSelect={() => undefined}>
            <p>Body</p>
        </ConsoleShell>,
    )
    return document.querySelector<HTMLElement>('[data-console="shell"]')!
}

afterEach(() => cleanup())
afterAll(() => setThemeContractOverride(withoutDirection))

describe("console direction tokens", () => {
    it("adds nothing to the console root when the theme has no direction", () => {
        setThemeContractOverride(withoutDirection)
        const shell = renderShell()
        expect(shell.hasAttribute("data-direction")).toBe(false)
        expect(shell.getAttribute("style")).toBeNull()
        cleanup()
        render(<ConsoleScope>inside</ConsoleScope>)
        expect(screen.getByText("inside").hasAttribute("data-direction")).toBe(false)
    })

    it("paints the console root with the calm variant by default", () => {
        setThemeContractOverride(theme())
        const calm = surfaceTokensFor(theme(), "console")!
        const shell = renderShell()
        expect(shell.getAttribute("data-direction")).toBe("console")
        expect(shell.style.getPropertyValue("--sb-ground")).toBe(calm.ground)
        expect(calm.ground).not.toBe(direction.ground)
        expect(shell.style.getPropertyValue("--sb-ink")).toBe(direction.ink)
        expect(shell.style.getPropertyValue("--sb-accent")).toBe(direction.accent)
        expect(shell.style.getPropertyValue("--sb-display-font")).toBe(direction.displayFont)
        expect(shell.style.getPropertyValue("--sb-outline-width")).toBe("1px")
        expect(shell.style.getPropertyValue("--sb-shadow")).toBe("2px 2px 0 #1b1446")
        expect(shell.style.getPropertyValue("--sb-radius-md")).toBe("12px")
    })

    it("uses the direction as declared with surfaces.console.palette = direction", () => {
        setThemeContractOverride(theme({ palette: "direction" }))
        const shell = renderShell()
        expect(shell.style.getPropertyValue("--sb-ground")).toBe(direction.ground)
        expect(shell.style.getPropertyValue("--sb-outline-width")).toBe("3px")
        expect(shell.style.getPropertyValue("--sb-shadow")).toBe("6px 6px 0 #1b1446")
        expect(shell.style.getPropertyValue("--sb-radius-md")).toBe("28px")
    })

    it("carries the tokens on a standalone console scope too", () => {
        setThemeContractOverride(theme())
        render(<ConsoleScope>inside</ConsoleScope>)
        const scope = screen.getByText("inside")
        expect(scope.getAttribute("data-direction")).toBe("console")
        expect(scope.style.getPropertyValue("--sb-accent")).toBe(direction.accent)
    })
})

describe("console hooks", () => {
    it("names the shell's rail, brand, nav row and top bar, and takes a brand and class names", () => {
        setThemeContractOverride(withoutDirection)
        render(
            <ConsoleShell
                title="Acme"
                brand={<span>Acme logo</span>}
                className="my-shell"
                topBarClassName="my-bar"
                sections={sections}
                activeItemId="/console"
                onItemSelect={() => undefined}
            >
                <p>Body</p>
            </ConsoleShell>,
        )
        const shell = document.querySelector('[data-console="shell"]')!
        expect(shell.classList.contains("my-shell")).toBe(true)
        expect(shell.querySelector('[data-console="rail"]')).not.toBeNull()
        expect(shell.querySelector('[data-console="rail-brand"]')!.textContent).toBe("Acme logo")
        expect(shell.querySelector('[data-console="top-bar"]')!.classList.contains("my-bar")).toBe(true)
        expect(shell.querySelector('[data-console="nav-item"][aria-current="page"]')!.textContent).toContain(
            "Overview",
        )
    })

    it("names the page title, cards, facts, stat tiles, statuses and timeline steps", () => {
        render(
            <Page>
                <PageHead title="Shipments" className="my-head" />
                <Card title="Recent" className="my-card">
                    <Status tone="ok" className="my-status">
                        Paid
                    </Status>
                </Card>
                <Facts
                    className="my-facts"
                    items={[
                        { label: "Weight", value: "12 t", id: "weight", className: "my-value" },
                        { label: "Port", value: "Tauranga" },
                    ]}
                />
                <StatTiles
                    className="my-stats"
                    tiles={[
                        { label: "Revenue", value: "$12k", id: "revenue", tone: "ok", className: "my-tile" },
                    ]}
                />
                <Timeline
                    className="my-timeline"
                    items={[
                        { title: "Booked", state: "done" },
                        { title: "Loading", state: "now", className: "my-step" },
                        { title: "Sailed", state: "todo" },
                    ]}
                />
            </Page>,
        )
        const title = document.querySelector('[data-console="page-title"]')!
        expect(title.textContent).toBe("Shipments")
        expect(document.querySelector('[data-console="page-head"]')!.classList.contains("my-head")).toBe(true)

        const card = document.querySelector('[data-console="card"]')!
        expect(card.classList.contains("my-card")).toBe(true)
        expect(card.getAttribute("data-variant")).toBe("plain")

        const status = screen.getByText("Paid")
        expect(status.getAttribute("data-console")).toBe("status")
        expect(status.getAttribute("data-tone")).toBe("ok")
        expect(status.classList.contains("my-status")).toBe(true)

        expect(document.querySelector('[data-console="facts"]')!.classList.contains("my-facts")).toBe(true)
        const weight = document.querySelector('[data-fact="weight"] [data-console="fact-value"]')!
        expect(weight.textContent).toBe("12 t")
        expect(weight.classList.contains("my-value")).toBe(true)
        expect(document.querySelector('[data-fact="Port"]')).not.toBeNull()

        expect(document.querySelector('[data-console="stat-tiles"]')!.classList.contains("my-stats")).toBe(
            true,
        )
        const tile = document.querySelector('[data-console="stat-tile"][data-stat="revenue"]')!
        expect(tile.getAttribute("data-tone")).toBe("ok")
        expect(tile.classList.contains("my-tile")).toBe(true)
        expect(tile.querySelector('[data-console="stat-value"]')!.textContent).toBe("$12k")

        const steps = [...document.querySelectorAll('[data-console="timeline-step"]')]
        expect(steps.map((step) => step.getAttribute("data-state"))).toEqual(["done", "now", "todo"])
        expect(steps[1]!.getAttribute("aria-current")).toBe("step")
        expect(steps[1]!.classList.contains("my-step")).toBe(true)
        expect(document.querySelector('[data-console="timeline"]')!.classList.contains("my-timeline")).toBe(
            true,
        )
    })
})
