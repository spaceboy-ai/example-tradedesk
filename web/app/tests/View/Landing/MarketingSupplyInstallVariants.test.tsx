import {
    MarketingCatalog,
    MarketingContentSplit,
    MarketingHero,
    MarketingLeadForm,
    MarketingQuoteProvider,
    marketingPresetDefinitions,
    type LandingConfig,
    type MarketingCatalogItem,
    type MarketingQuoteBinding,
    type MarketingQuoteLine,
} from "@ui"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import React, { useState } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { LandingRenderer } from "../../../src/View/Landing/LandingRenderer"
import { parseQuoteList, QUOTE_LIST_STORAGE_KEY } from "../../../src/View/Landing/quoteList"

/**
 * The supply-and-install set: section `catalog` (finder / index /
 * spec-table / library), content-split `annotated`, hero `proof` + `pin`,
 * and lead-form `quote-list` — plus the page's quote list, provided by
 * LandingRenderer from localStorage `quote-list:v1`.
 */

const photo = (name: string) => ({
    kind: "image" as const,
    src: `/plates/${name}.webp`,
    alt: "",
    width: 1024,
    height: 768,
})

const items: MarketingCatalogItem[] = [
    {
        id: "thermal-storefront",
        name: "Thermal storefront frame",
        meta: "Storefront framing",
        summary: "A 2 inch by 4-1/2 inch thermally broken frame.",
        href: "/products/storefront-framing#thermal-storefront",
        media: photo("storefront"),
        group: "framing",
        tags: ["retail", "healthcare"],
        specs: [{ label: "Depth", value: "4-1/2 in" }],
        lines: [
            { label: "Frame, clear anodized, 24 ft", partNumber: "HG-SF450-C24", size: "24 ft" },
            { label: "Frame, dark bronze, 24 ft", partNumber: "HG-SF450-B24", size: "24 ft" },
        ],
        quote: { family: "storefront-framing", product: "thermal-storefront" },
    },
    {
        id: "unitized-wall",
        name: "Unitized curtain wall",
        meta: "Curtain wall",
        group: "framing",
        tags: ["office"],
        lines: [{ label: "Unit, 5 ft module", partNumber: "HG-CW75-U5" }],
        quote: { family: "curtain-wall", product: "unitized-wall" },
    },
    {
        id: "laminated-lite",
        name: "Laminated safety lite",
        meta: "Laminated glass",
        group: "glass",
        tags: ["education"],
        lines: [{ label: "9/16 in laminated, clear", partNumber: "HG-LG916-CL" }],
    },
]

/** An in-memory quote binding, the way a host app provides one. */
function QuoteHarness({
    initial = [],
    children,
    onChange,
}: {
    initial?: MarketingQuoteLine[]
    children: React.ReactNode
    onChange?: (lines: MarketingQuoteLine[]) => void
}): React.ReactElement {
    const [lines, setLines] = useState<MarketingQuoteLine[]>(initial)
    const keyOf = (line: { family: string; product: string; label: string; partNumber?: string }): string =>
        `${line.family}/${line.product}/${line.partNumber ?? line.label}`
    const update = (next: MarketingQuoteLine[]): void => {
        setLines(next)
        onChange?.(next)
    }
    const binding: MarketingQuoteBinding = {
        lines,
        has: (line) => lines.some((entry) => keyOf(entry) === keyOf(line)),
        add: (line) => update([...lines, { ...line, qty: "1" }]),
        remove: (line) => update(lines.filter((entry) => keyOf(entry) !== keyOf(line))),
        setQty: (line, qty) =>
            update(lines.map((entry) => (keyOf(entry) === keyOf(line) ? { ...entry, qty } : entry))),
        clear: () => update([]),
    }
    return <MarketingQuoteProvider value={binding}>{children}</MarketingQuoteProvider>
}

beforeEach(() => {
    localStorage.clear()
})

afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
})

describe("catalog finder", () => {
    it("narrows the rows by job chip and by search, and counts what shows", () => {
        render(
            <MarketingCatalog
                variant="finder"
                title="Find the system"
                searchPlaceholder="Part number or product"
                chips={[
                    { label: "Retail", tag: "retail" },
                    { label: "Office", tag: "office" },
                ]}
                items={items}
            />,
        )
        expect(screen.getByText("3 of 3")).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Office" }))
        expect(screen.getByText("1 of 3")).toBeTruthy()
        expect(screen.queryByText("Thermal storefront frame")).toBeNull()
        expect(screen.getByText("Unitized curtain wall")).toBeTruthy()

        fireEvent.click(screen.getByRole("button", { name: "All" }))
        fireEvent.change(screen.getByRole("searchbox"), { target: { value: "hg-lg916" } })
        expect(screen.getByText("1 of 3")).toBeTruthy()
        expect(screen.getByText("Laminated safety lite")).toBeTruthy()
    })

    it("derives chips from the items' tags when none are authored", () => {
        render(<MarketingCatalog variant="finder" items={items} />)
        const chips = screen.getByRole("group")
        for (const tag of ["retail", "healthcare", "office", "education"]) {
            expect(within(chips).getByRole("button", { name: new RegExp(tag, "i") })).toBeTruthy()
        }
    })

    it("adds the first line to the quote list and toggles it back off", () => {
        const changes: MarketingQuoteLine[][] = []
        render(
            <QuoteHarness onChange={(lines) => changes.push(lines)}>
                <MarketingCatalog
                    variant="finder"
                    items={items}
                    quoteCta={{ label: "Review quote", href: "/quote" }}
                />
            </QuoteHarness>,
        )
        const add = screen.getByRole("button", { name: /Add to quote: Thermal storefront frame/ })
        expect(add.getAttribute("aria-pressed")).toBe("false")
        fireEvent.click(add)
        expect(changes.at(-1)).toEqual([
            {
                family: "storefront-framing",
                product: "thermal-storefront",
                label: "Frame, clear anodized, 24 ft",
                partNumber: "HG-SF450-C24",
                qty: "1",
            },
        ])
        const added = screen.getByRole("button", { name: /Thermal storefront frame/ })
        expect(added.getAttribute("aria-pressed")).toBe("true")
        expect(screen.getByRole("status").textContent).toContain("1 on your quote list")
        fireEvent.click(added)
        expect(changes.at(-1)).toEqual([])
    })

    it("makes a linked row one link, its add button kept outside the anchor", () => {
        const { container } = render(
            <QuoteHarness>
                <MarketingCatalog variant="finder" items={items} />
            </QuoteHarness>,
        )
        expect(container.querySelector("a a, a button")).toBeNull()
        const rowOf = (name: string) => screen.getByText(name).closest("li") as HTMLElement
        const linked = rowOf("Thermal storefront frame")
        const unlinked = rowOf("Unitized curtain wall")
        // The linked row carries the stretched-card class the unlinked one lacks.
        expect(linked.classList.length).toBe(unlinked.classList.length + 1)
        const primary = within(linked).getByRole("link", { name: "Thermal storefront frame" })
        expect(primary.classList.length).toBeGreaterThan(1)
        const add = within(linked).getByRole("button", { name: /Add to quote/ })
        expect(primary.contains(add)).toBe(false)
    })

    it("offers no add button for an item without a quote binding or outside a provider", () => {
        render(<MarketingCatalog variant="finder" items={items} />)
        expect(screen.queryByRole("button", { name: /Add to quote/ })).toBeNull()
    })
})

describe("catalog spec-table, index and library", () => {
    it("sets each item's lines as a table with a per-line add", () => {
        render(
            <QuoteHarness>
                <MarketingCatalog variant="spec-table" items={items.slice(0, 1)} />
            </QuoteHarness>,
        )
        const table = screen.getByRole("table")
        expect(within(table).getByText("HG-SF450-B24")).toBeTruthy()
        // Coverage is empty on every line, so its column drops.
        expect(within(table).queryByText("Coverage")).toBeNull()
        expect(within(table).getAllByRole("button", { name: /Add to quote/ })).toHaveLength(2)
        expect(document.getElementById("thermal-storefront")).toBeTruthy()
    })

    it("heads each group and files its items under it", () => {
        render(
            <MarketingCatalog
                variant="index"
                groups={[
                    { id: "framing", title: "Framing systems" },
                    { id: "glass", title: "Glass" },
                ]}
                items={items}
            />,
        )
        expect(screen.getByRole("heading", { name: "Framing systems" })).toBeTruthy()
        expect(screen.getByRole("heading", { name: "Glass" })).toBeTruthy()
        expect(screen.getAllByRole("link", { name: /Thermal storefront frame/ }).length).toBeGreaterThan(0)
    })

    it("sets an untitled group's items without a group head", () => {
        render(
            <MarketingCatalog
                variant="index"
                groups={[
                    { id: "framing", title: "" },
                    { id: "glass", title: "Glass" },
                ]}
                items={items}
            />,
        )
        expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
            "Glass",
        ])
        expect(screen.getAllByRole("link", { name: /Thermal storefront frame/ }).length).toBeGreaterThan(0)
    })

    it("lists documents with their type and opens external sheets in a new tab", () => {
        render(
            <MarketingCatalog
                variant="library"
                items={[
                    {
                        id: "sf-sheet",
                        name: "Storefront framing data sheet",
                        href: "/docs/sf.pdf",
                        meta: "Rev C",
                    },
                    {
                        id: "cw-sheet",
                        name: "Curtain wall installation guide",
                        href: "https://example.com/cw.pdf",
                        badges: ["DWG"],
                    },
                ]}
            />,
        )
        const external = screen.getByRole("link", { name: /Curtain wall installation guide/ })
        expect(external.getAttribute("target")).toBe("_blank")
        expect(screen.getByText("DWG")).toBeTruthy()
        expect(screen.getByText("PDF")).toBeTruthy()
    })
})

describe("content-split annotated", () => {
    it("places each callout by its coordinates and keys it in the keynotes", () => {
        const { container } = render(
            <MarketingContentSplit
                variant="annotated"
                headline="The frame, called out"
                body="Every part the crew sets."
                media={photo("storefront")}
                callouts={[
                    { x: 20, y: 30, label: "Thermal break" },
                    { x: 70, y: 60, label: "Pressure plate", detail: "Snap cover over" },
                ]}
                sheet={[{ label: "Sheet", value: "A-501" }]}
            />,
        )
        const points = container.querySelectorAll<HTMLElement>("[data-callout]")
        expect(points).toHaveLength(2)
        expect(points[0]?.style.left).toBe("20%")
        expect(points[1]?.style.top).toBe("60%")
        expect(container.querySelectorAll("ol > li")).toHaveLength(2)
        expect(screen.getByText("A-501")).toBeTruthy()
    })
})

describe("hero proof and pin", () => {
    const proof = [
        { value: "212", label: "Storefronts installed since 2009" },
        { value: "48", unit: "hr", label: "Emergency board-up" },
    ]
    const pin = { kicker: "Recent", title: "Carrow Point pavilion", href: "/projects/pavilion" }

    it("wraps a statement's media into a plate with the pin and the proof", () => {
        render(
            <MarketingHero
                variant="statement"
                headline="Glass, framed and set."
                media={photo("elevation")}
                proof={proof}
                pin={pin}
            />,
        )
        expect(screen.getByText("212")).toBeTruthy()
        expect(screen.getByRole("link", { name: /Carrow Point pavilion/ }).getAttribute("href")).toBe(
            "/projects/pavilion",
        )
    })

    it("leaves a statement without them exactly as before", () => {
        const plain = render(
            <MarketingHero variant="statement" headline="Glass." media={photo("elevation")} />,
        )
        const before = plain.container.innerHTML
        cleanup()
        const again = render(
            <MarketingHero variant="statement" headline="Glass." media={photo("elevation")} proof={[]} />,
        )
        expect(again.container.innerHTML).toBe(before)
    })
})

describe("lead-form quote-list", () => {
    const fields = [
        { name: "name", label: "Name", required: true },
        { name: "email", label: "Email", type: "email" as const, required: true },
        {
            name: "role",
            label: "Role",
            type: "select" as const,
            required: true,
            options: ["Contractor", "Engineer", "Municipality", "Other"],
        },
    ]
    const quote = {
        listTitle: "Your quote list",
        empty: "Nothing on it yet.",
        browse: { label: "Browse", href: "/products" },
    }

    it("submits the fields plus the lines as items, then clears the list", () => {
        const onSubmit = vi.fn()
        let latest: MarketingQuoteLine[] = []
        render(
            <QuoteHarness
                initial={[
                    {
                        family: "storefront-framing",
                        product: "thermal-storefront",
                        label: "Frame",
                        partNumber: "HG-SF450-C24",
                        qty: "1",
                    },
                    { family: "laminated-glass", product: "laminated-lite", label: "Lite, 9/16 in", qty: "" },
                ]}
                onChange={(lines) => (latest = lines)}
            >
                <MarketingLeadForm
                    variant="quote-list"
                    headline="Request a quote"
                    cta="Send request"
                    confirmation="Sent."
                    fields={fields}
                    quote={quote}
                    onSubmit={onSubmit}
                />
            </QuoteHarness>,
        )
        fireEvent.change(screen.getByRole("textbox", { name: "Qty: Frame" }), { target: { value: "12 ft" } })
        fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Dana Ruiz" } })
        fireEvent.change(screen.getByLabelText("Email"), { target: { value: "dana@example.com" } })
        fireEvent.click(screen.getByRole("button", { name: "Send request" }))

        expect(onSubmit).toHaveBeenCalledWith(
            "dana@example.com",
            { name: "Dana Ruiz", email: "dana@example.com", role: "Contractor" },
            {
                items: [
                    {
                        family: "storefront-framing",
                        product: "thermal-storefront",
                        label: "Frame",
                        partNumber: "HG-SF450-C24",
                        qty: "12 ft",
                    },
                    {
                        family: "laminated-glass",
                        product: "laminated-lite",
                        label: "Lite, 9/16 in",
                        qty: "1",
                    },
                ],
            },
        )
        expect(latest).toEqual([])
        expect(screen.getByRole("status").textContent).toContain("Sent.")
    })

    it("shows the empty state and the browse link with nothing on the list", () => {
        render(
            <QuoteHarness>
                <MarketingLeadForm
                    variant="quote-list"
                    headline="Request a quote"
                    cta="Send request"
                    confirmation="Sent."
                    fields={fields}
                    quote={quote}
                    onSubmit={() => undefined}
                />
            </QuoteHarness>,
        )
        expect(screen.getByText("Nothing on it yet.")).toBeTruthy()
        expect(screen.getByRole("link", { name: /Browse/ }).getAttribute("href")).toBe("/products")
    })
})

describe("LandingRenderer quote list", () => {
    const config: LandingConfig = {
        style: { preset: "mullion" },
        sections: [
            { type: "catalog", variant: "finder", content: { items } },
            {
                type: "lead-form",
                variant: "quote-list",
                content: {
                    headline: "Request a quote",
                    cta: "Send request",
                    confirmation: "Sent.",
                    fields: [{ name: "email", label: "Email", type: "email", required: true }],
                    quote: { listTitle: "Your quote list", empty: "Nothing on it yet." },
                },
            },
        ],
    }

    it("stores added lines under quote-list:v1 and posts them as items", async () => {
        const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }))
        vi.stubGlobal("fetch", fetchMock)
        render(
            <MemoryRouter>
                <LandingRenderer config={config} leadFormKey="quote-request" />
            </MemoryRouter>,
        )
        fireEvent.click(screen.getByRole("button", { name: /Add to quote: Unitized curtain wall/ }))
        expect(parseQuoteList(localStorage.getItem(QUOTE_LIST_STORAGE_KEY))).toEqual([
            {
                family: "curtain-wall",
                product: "unitized-wall",
                label: "Unit, 5 ft module",
                partNumber: "HG-CW75-U5",
                qty: "1",
            },
        ])
        // The quote page's list reads the same store.
        expect(screen.getByText("Unit, 5 ft module")).toBeTruthy()

        fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ops@example.com" } })
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: "Send request" }))
        })
        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
        expect(path).toBe("/__forms/submit")
        expect(JSON.parse(String(init.body))).toEqual({
            formKey: "quote-request",
            fields: {
                email: "ops@example.com",
                items: [
                    {
                        family: "curtain-wall",
                        product: "unitized-wall",
                        label: "Unit, 5 ft module",
                        partNumber: "HG-CW75-U5",
                        qty: "1",
                    },
                ],
            },
        })
        expect(localStorage.getItem(QUOTE_LIST_STORAGE_KEY)).toBeNull()
    })

    it("reads a hand-edited store leniently and caps it at 50 lines", () => {
        const many = Array.from({ length: 60 }, (_, index) => ({
            family: "f",
            product: "p",
            label: `Line ${index}`,
        }))
        const parsed = parseQuoteList(JSON.stringify([{ family: 3 }, ...many, many[0]]))
        expect(parsed).toHaveLength(50)
        expect(parsed[0]).toEqual({ family: "f", product: "p", label: "Line 0", qty: "1" })
        expect(parseQuoteList("not json")).toEqual([])
    })
})

describe("mullion", () => {
    it("wears the elevation treatment, square and still, in both modes", () => {
        const definition = marketingPresetDefinitions.mullion
        expect(definition.treatment).toEqual(["elevation"])
        expect(definition.shape.radiusCard).toBe("0px")
        expect(definition.motion.idiom).toBe("still")
        expect(definition.modes.light.palette.accent).not.toBe(definition.modes.dark.palette.accent)
    })
})
