import {
    marketingPresetDefinitions,
    marketingPresetModeClasses,
    marketingPresetNames,
    type LandingConfig,
    type LandingSection,
} from "@ui"
import { navigationConfig } from "@base/design-system"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import React from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
    quoteCounterLink,
    shellChrome,
    withQuoteCounter,
    withShellChrome,
} from "../../../src/View/Landing/landingChrome"
import { applyLandingDocument, applySitePageDocument } from "../../../src/View/Landing/landingDocument"
import { heroPlate, withHeroPlate } from "../../../src/View/Landing/heroPlateContent"
import { LandingRenderer } from "../../../src/View/Landing/LandingRenderer"
import { sectionTone, toned } from "../../../src/View/Landing/landingTone"
import { QUOTE_LIST_STORAGE_KEY } from "../../../src/View/Landing/quoteList"

/**
 * The landing binder's site vocabulary: a section's `tone`, the shell's
 * `chrome` (utility bar + quote-list counter) and a hero's `plate`. Every
 * piece is optional and additive — a config that uses none renders exactly
 * as before.
 */

const PRESET = "stormline" as const

const steps: LandingSection = {
    id: "process",
    type: "steps",
    content: { title: "How a job runs", steps: [{ title: "Price", description: "From drawings." }] },
}

const hero = {
    id: "hero",
    type: "hero",
    variant: "statement",
    content: { headline: "Built from drawings.", subheadline: "Supply, fabrication and install." },
} as Extract<LandingSection, { type: "hero" }>

const plate = {
    media: {
        kind: "image" as const,
        src: "/elevation.webp",
        alt: "A storefront elevation",
        width: 1200,
        height: 900,
    },
    callouts: [
        { x: 30, y: 40, label: "Mullion", detail: "4-1/2 in deep" },
        { x: 80, y: 70, label: "Sill flashing" },
    ],
    sheet: [
        { label: "Sheet", value: "A-201" },
        { label: "Status", value: "Installing", accent: true },
    ],
    facts: [{ label: "Supply", value: "Every product line we stock" }],
}

const shell = withShellChrome(
    {
        nav: {
            variant: "inline",
            content: {
                logo: { name: "Acme Supply" },
                links: [{ label: "Products", href: "/products" }],
                cta: { label: "Request a quote", href: "/quote" },
            },
        },
    },
    {
        utility: {
            items: ["Springfield", "Shelbyville"],
            links: [{ label: "Careers", href: "/careers" }],
            phone: { label: "800-555-0100", href: "tel:+18005550100" },
            tone: "dark",
        },
        quoteCounter: { label: "Quote list · {count}", href: "/quote", empty: "show" },
    },
)

function page(sections: LandingSection[], withChrome = true): LandingConfig {
    return { style: { preset: PRESET }, ...(withChrome ? { shell } : {}), sections }
}

function renderPage(config: LandingConfig) {
    return render(
        <MemoryRouter>
            <LandingRenderer config={config} />
        </MemoryRouter>,
    )
}

/** The appearance the committed theme contract opens marketing pages in. */
function pageMode(): "light" | "dark" {
    const { container, unmount } = renderPage(page([], false))
    const mode = container.querySelector("[data-marketing-mode]")?.getAttribute("data-marketing-mode")
    unmount()
    expect(mode === "light" || mode === "dark", `data-marketing-mode ${mode}`).toBe(true)
    return mode as "light" | "dark"
}

/** WCAG relative luminance of a #rrggbb color. */
function luminance(hex: string): number {
    const channel = (offset: number) => {
        const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

function contrast(a: string, b: string): number {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (light + 0.05) / (dark + 0.05)
}

beforeEach(() => {
    window.localStorage.removeItem(QUOTE_LIST_STORAGE_KEY)
})
afterEach(() => {
    cleanup()
})

describe("section tone", () => {
    it("sets and clears a tone without touching the rest of the section", () => {
        const dark = toned(steps, "dark")
        expect(sectionTone(dark)).toBe("dark")
        expect({ ...dark, tone: undefined }).toEqual({ ...steps, tone: undefined })
        expect(toned(dark, undefined)).toEqual(steps)
        expect(sectionTone(steps)).toBeUndefined()
    })

    it("reads the document's tone per entry: set, clear with null, ignore junk", () => {
        const code = page([toned(steps, "dark"), hero], false)
        const set = applyLandingDocument(code, { sections: [{ id: "hero", tone: "dark" }] })
        expect(set.sections.map(sectionTone)).toEqual(["dark", "dark"])
        const cleared = applyLandingDocument(code, { sections: [{ id: "process", tone: null }] })
        expect(cleared.sections.map(sectionTone)).toEqual([undefined, undefined])
        const junk = applyLandingDocument(code, { sections: [{ id: "process", tone: "midnight" }] })
        expect(junk.sections.map(sectionTone)).toEqual(["dark", undefined])
        const pages = applySitePageDocument(code, "home", {
            pages: { home: { sections: [{ id: "hero", tone: "light" }] } },
        })
        expect(pages.sections.map(sectionTone)).toEqual(["light"])
    })

    it("renders a toned section inside the preset's other-appearance theme class", () => {
        const other = pageMode() === "dark" ? "light" : "dark"
        const { container } = renderPage(page([toned(steps, other), hero], false))
        const band = container.querySelector(`[data-marketing-tone="${other}"]`)
        expect(band).not.toBeNull()
        expect(band?.className).toContain(marketingPresetModeClasses[PRESET][other])
        expect(band?.querySelector("#steps")).not.toBeNull()
        expect(container.querySelectorAll("[data-marketing-tone]")).toHaveLength(1)
    })

    it("is a no-op for a tone matching the page's appearance and for untoned pages", () => {
        const same = renderPage(page([toned(steps, pageMode())], false))
        expect(same.container.querySelector("[data-marketing-tone]")).toBeNull()
        const sameMarkup = same.container.innerHTML
        cleanup()
        const plain = renderPage(page([steps], false))
        expect(plain.container.innerHTML).toBe(sameMarkup)
    })

    it("pairs each preset's dark ink and ground at body-text contrast", () => {
        for (const name of marketingPresetNames) {
            const palette = marketingPresetDefinitions[name].modes.dark.palette
            if (!/^#[0-9a-f]{6}$/i.test(palette.text) || !/^#[0-9a-f]{6}$/i.test(palette.pageBg)) continue
            expect(contrast(palette.text, palette.pageBg), name).toBeGreaterThanOrEqual(4.5)
        }
    })
})

describe("shell chrome", () => {
    it("rides on the shell and survives the document's shell merge", () => {
        expect(shellChrome(shell).utility?.items).toEqual(["Springfield", "Shelbyville"])
        const merged = applyLandingDocument(page([steps]), { shell: { nav: { variant: "split" } } })
        expect(merged.shell?.nav?.variant).toBe("split")
        expect(shellChrome(merged.shell).quoteCounter?.href).toBe("/quote")
        expect(shellChrome(undefined)).toEqual({})
    })

    it("counts the list into the counter's label, or hides an empty one", () => {
        const counter = { label: "Quote list · {count}", href: "/quote", empty: "hide" as const }
        expect(quoteCounterLink(counter, 0)).toBeUndefined()
        expect(quoteCounterLink(counter, 3)).toEqual({ label: "Quote list · 3", href: "/quote" })
        expect(quoteCounterLink({ ...counter, empty: "show" }, 0)?.label).toBe("Quote list · 0")
        expect(withQuoteCounter(shell, undefined)).toBe(shell)
        const links = withQuoteCounter(shell, { label: "Quote list · 1", href: "/quote" })?.nav?.content.links
        expect(links?.map((link) => link.label)).toEqual(["Products", "Quote list · 1"])
    })

    it("renders the utility bar over the nav and a live counter in it", () => {
        const { container } = renderPage(page([steps]))
        const bar = container.querySelector("[data-rb-utility-bar]") as HTMLElement
        expect(bar).not.toBeNull()
        // A dark bar bands on a light page and wears a dark page's own ground.
        expect(bar.closest('[data-marketing-tone="dark"]') !== null).toBe(pageMode() !== "dark")
        expect(within(bar).getByText("Springfield")).toBeTruthy()
        expect(within(bar).getByRole("link", { name: "Careers" }).getAttribute("href")).toBe("/careers")
        expect(within(bar).getByRole("link", { name: "800-555-0100" }).getAttribute("href")).toBe(
            "tel:+18005550100",
        )
        const nav = container.querySelector("nav")
        expect(nav).not.toBeNull()
        expect(bar.compareDocumentPosition(nav!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        // A contract that declares its navigation variant outranks the page's
        // pin: `logo-only` drops nav links, `burger-overlay` keeps them behind
        // the menu (theme-agnostic gate, as in MarketingShellNav.test).
        const navVariant = navigationConfig.declared ? navigationConfig.variant : "inline"
        if (navVariant === "logo-only") {
            return
        }
        if (navVariant === "burger-overlay") {
            fireEvent.click(screen.getByRole("button", { name: "Open menu" }))
        }
        expect(screen.getAllByRole("link", { name: "Quote list · 0" })[0].getAttribute("href")).toBe("/quote")
        act(() => {
            window.localStorage.setItem(
                QUOTE_LIST_STORAGE_KEY,
                JSON.stringify([{ family: "frames", product: "thermal", label: "24 ft frame", qty: "1" }]),
            )
            window.dispatchEvent(new StorageEvent("storage", { key: QUOTE_LIST_STORAGE_KEY }))
        })
        expect(screen.getAllByRole("link", { name: "Quote list · 1" }).length).toBeGreaterThan(0)
    })

    it("links a utility item that carries an href and sets the bar on the surface ground", () => {
        const utility = shellChrome(shell).utility!
        const barClass = (ground?: "page" | "surface") => {
            const chrome = {
                ...shellChrome(shell),
                utility: {
                    ...utility,
                    items: ["Springfield", { label: "Shelbyville", href: "/area" }],
                    ground,
                },
            }
            const { container } = renderPage({ ...page([steps]), shell: withShellChrome(shell, chrome) })
            const bar = container.querySelector("[data-rb-utility-bar]") as HTMLElement
            expect(within(bar).queryByRole("link", { name: "Springfield" })).toBeNull()
            expect(within(bar).getByRole("link", { name: "Shelbyville" }).getAttribute("href")).toBe("/area")
            const className = bar.className
            cleanup()
            return className
        }
        expect(barClass("surface")).not.toBe(barClass())
        expect(barClass("page")).toBe(barClass())
    })

    it("sets the nav and the footer on the other appearance when the chrome tones them", () => {
        const other = pageMode() === "dark" ? "light" : "dark"
        const footer = { content: { note: "Acme Supply" } }
        const tonedShell = withShellChrome(
            { ...shell, footer },
            {
                ...shellChrome(shell),
                navTone: other,
                footerTone: other,
            },
        )
        const { container } = renderPage({ ...page([steps]), shell: tonedShell })
        const navBand = container.querySelector("nav")?.closest(`[data-marketing-tone="${other}"]`)
        expect(navBand?.className).toContain(marketingPresetModeClasses[PRESET][other])
        expect(navBand?.contains(container.querySelector("#steps"))).toBe(false)
        const footBand = container.querySelector("footer")?.closest(`[data-marketing-tone="${other}"]`)
        expect(footBand).not.toBeNull()
        expect(footBand).not.toBe(navBand)
        cleanup()
        const plain = renderPage({ ...page([steps]), shell: { ...shell, footer } })
        expect(plain.container.querySelector("nav")?.closest(`[data-marketing-tone="${other}"]`)).toBeNull()
        expect(plain.container.querySelector("footer")?.closest("[data-marketing-tone]")).toBeNull()
    })

    it("renders no chrome for a shell without it", () => {
        const { container } = renderPage({
            ...page([steps], false),
            shell: { nav: { content: { logo: { name: "Acme" } } } },
        })
        expect(container.querySelector("[data-rb-utility-bar]")).toBeNull()
        expect(screen.queryByRole("link", { name: /quote list/i })).toBeNull()
    })
})

describe("hero plate", () => {
    it("rides on statement and centered heroes only", () => {
        expect(heroPlate(withHeroPlate(hero, plate))).toEqual(plate)
        expect(heroPlate({ ...withHeroPlate(hero, plate), variant: "centered-stack" })).toEqual(plate)
        expect(heroPlate({ ...withHeroPlate(hero, plate), variant: "split-media" })).toBeUndefined()
        expect(heroPlate(hero)).toBeUndefined()
    })

    it("sets the annotated photograph, its title block and the facts beside the headline", () => {
        const { container } = renderPage(page([withHeroPlate(hero, plate)], false))
        const wrap = container.querySelector("[data-rb-hero-plate]") as HTMLElement
        expect(wrap).not.toBeNull()
        expect(within(wrap).getByRole("heading", { level: 1 }).textContent).toContain("Built from drawings.")
        expect(within(wrap).getByRole("img", { name: "A storefront elevation" })).toBeTruthy()
        const legend = within(wrap).getByRole("list")
        expect(within(legend).getAllByRole("listitem")).toHaveLength(2)
        expect(within(legend).getByText("Sill flashing")).toBeTruthy()
        expect(within(wrap).getByText("A-201")).toBeTruthy()
        expect(within(wrap).getByText("Installing")).toBeTruthy()
        expect(within(wrap).getByText("Every product line we stock")).toBeTruthy()
        // The plate is layout, not copy: MarketingHero never sees it.
        expect(wrap.querySelector("header")?.getAttribute("plate")).toBeNull()
    })

    it("lets a split hero keep its own media column", () => {
        const { container } = renderPage(
            page([{ ...withHeroPlate(hero, plate), variant: "split-media" }], false),
        )
        expect(container.querySelector("[data-rb-hero-plate]")).toBeNull()
    })
})
