import { productJsonLd, serviceJsonLd } from "@base/core"
import { cleanup, render, screen } from "@testing-library/react"
import React from "react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"
import { DetailMeta, NotFoundMeta, findBySlug, useDetailSlug } from "../../src/Seo/DetailMeta"

// Pinned manifest fixture (see PageMeta.test.tsx): never assert live
// customer manifest state from a kernel test.
const mockManifest = vi.hoisted(() => ({
    marketing: { preset: "editorial", pages: [] as unknown[], brand: undefined },
    dashboard: { destinations: [] as unknown[] },
}))
vi.mock("../../src/Config/projectManifest", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    projectManifest: mockManifest,
}))

const items = [{ slug: "storefront-framing", name: "Storefront Framing" }]

function SlugProbe(): React.ReactElement {
    const slug = useDetailSlug()
    const item = findBySlug(items, slug)
    return <p>{item?.name ?? `missing:${slug ?? "invalid"}`}</p>
}

function renderAt(path: string, ui: React.ReactElement) {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/products/:slug" element={ui} />
            </Routes>
        </MemoryRouter>,
    )
}

function jsonLdPayloads(): Record<string, unknown>[] {
    return [...document.querySelectorAll('script[type="application/ld+json"]')].map(
        (script) => JSON.parse(script.textContent ?? "{}") as Record<string, unknown>,
    )
}

describe("path-param detail routes", () => {
    afterEach(cleanup)

    it("resolves the :slug segment to its item", () => {
        renderAt("/products/storefront-framing", <SlugProbe />)
        expect(screen.getByText("Storefront Framing")).toBeTruthy()
    })

    it("reads an unknown slug as missing and a junk segment as invalid", () => {
        renderAt("/products/unknown", <SlugProbe />)
        expect(screen.getByText("missing:unknown")).toBeTruthy()
        cleanup()
        renderAt("/products/Not%20A%20Slug", <SlugProbe />)
        expect(screen.getByText("missing:invalid")).toBeTruthy()
    })

    it("DetailMeta emits the item's title, canonical, and Product JSON-LD with absolute URLs", () => {
        renderAt(
            "/products/storefront-framing",
            <DetailMeta
                title="Storefront Framing"
                siteName="Halvard"
                description="Thermally broken storefront."
                path="/products/storefront-framing"
                image="/supply-install/fam-storefront-1024w.webp"
                jsonLd={({ url, image }) =>
                    productJsonLd({ name: "Storefront Framing", url, image, partNumbers: ["SF450T-CA-24"] })
                }
            />,
        )
        expect(document.title).toBe("Storefront Framing — Halvard")
        const canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href
        expect(canonical).toBe(`${window.location.origin}/products/storefront-framing`)
        const [data] = jsonLdPayloads()
        expect(data).toMatchObject({
            "@type": "Product",
            name: "Storefront Framing",
            url: `${window.location.origin}/products/storefront-framing`,
            image: [`${window.location.origin}/supply-install/fam-storefront-1024w.webp`],
            sku: "SF450T-CA-24",
        })
    })

    it("NotFoundMeta titles the page and keeps it out of the index", () => {
        renderAt("/products/unknown", <NotFoundMeta title="Product not found" siteName="Halvard" />)
        expect(document.title).toBe("Product not found — Halvard")
        expect(document.head.querySelector<HTMLMetaElement>('meta[name="robots"]')?.content).toBe("noindex")
    })
})

describe("structured-data builders", () => {
    it("productJsonLd omits absent fields and never invents an offer", () => {
        expect(productJsonLd({ name: "Sealant" })).toEqual({
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Sealant",
        })
        expect(productJsonLd({ name: "Pull", brand: "Halvard", category: "Hardware" })).toMatchObject({
            brand: { "@type": "Brand", name: "Halvard" },
            category: "Hardware",
        })
    })

    it("serviceJsonLd carries the provider and area served", () => {
        expect(
            serviceJsonLd({
                name: "Healthcare glazing",
                providerName: "Halvard",
                areaServed: "Mid-Atlantic",
            }),
        ).toEqual({
            "@context": "https://schema.org",
            "@type": "Service",
            name: "Healthcare glazing",
            provider: { "@type": "Organization", name: "Halvard" },
            areaServed: "Mid-Atlantic",
        })
    })
})
