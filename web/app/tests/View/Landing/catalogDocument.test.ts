import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest"
import committedDocument from "../../../../../repobot.content.json"
import {
    CATALOG_MAX_CATEGORIES,
    CATALOG_MAX_ENTRIES,
    CATALOG_MAX_TOTAL_VARIANTS,
    applyContentDocumentCatalog,
    catalogCategories,
    catalogIndustries,
    catalogSlugFromText,
    catalogStandards,
    familiesForIndustry,
    familiesInCategory,
    familyBySlug,
    parseContentCatalog,
    type ContentCatalog,
    type ContentCatalogFamily,
} from "../../../src/View/Landing/catalogDocument"

/**
 * The catalog domain's merge semantics (catalogDocument.ts) — a supplier's
 * families, products and orderable variant lines read from
 * repobot.content.json with code fallback, rule for rule the other
 * domains' graceful degradation: invalid families drop alone (as a unit),
 * an empty list is a cleared catalog, a non-empty list with no valid
 * entry is a broken document that falls back whole.
 */

const repoRoot = join(__dirname, "../../../../..")
const composedDefaultPath = join(repoRoot, "packs/.defaults/repobot.content.json")

const documentIsPristine = !existsSync(composedDefaultPath) || process.env.REPOBOT_COMPOSE_GATE === "1"

const validFamily: ContentCatalogFamily = {
    slug: "storefront-framing",
    name: "Storefront Framing",
    category: "framing",
    summary: "Thermally broken storefront for ground-floor glazing.",
    description: "Center-set and front-set systems.\n\nShop-assembled or stick-built.",
    applications: ["Retail frontage"],
    industries: ["Retail", "Healthcare"],
    standards: ["AAMA 501"],
    featured: true,
    documents: [{ label: "SF-450T data sheet", url: "https://example.com/sf-450t.pdf" }],
    products: [
        {
            slug: "sf-450t",
            name: "SF-450T Thermal Storefront",
            brand: "Halvard",
            description: '2" x 4-1/2" center-set.',
            specs: [{ label: "Frame depth", value: "4-1/2 in" }],
            variants: [
                { label: "SF-450T stick, clear anodized, 24 ft", partNumber: "SF450T-CA-24", size: "24 ft" },
                { label: "SF-450T stick, dark bronze, 24 ft", coverage: "1 lineal length" },
            ],
        },
    ],
}

const validCategory = { slug: "framing", name: "Framing systems", summary: "Storefront and curtain wall." }

function catalogOf(entries: unknown[], categories: unknown[] = [validCategory]): unknown {
    return { catalog: { categories, entries } }
}

const fallbackCatalog: ContentCatalog = {
    categories: [{ slug: "glass", name: "Glass" }],
    entries: [{ slug: "igu", name: "Insulating Glass", category: "glass" }],
}

let warn: MockInstance

beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
})

afterEach(() => {
    warn.mockRestore()
})

describe("catalog schema validation (parseContentCatalog)", () => {
    it("parses a well-formed catalog, preserving the contract fields", () => {
        const parsed = parseContentCatalog(catalogOf([validFamily]))
        expect(parsed).toEqual({ categories: [validCategory], entries: [validFamily] })
        expect(warn).not.toHaveBeenCalled()
    })

    it("keeps every optional field optional (a bare family is a valid page)", () => {
        const bare = { slug: "sealants", name: "Sealants", category: "framing" }
        expect(parseContentCatalog(catalogOf([bare]))?.entries).toEqual([bare])
        expect(warn).not.toHaveBeenCalled()
    })

    it("returns undefined when the document carries no catalog domain", () => {
        expect(parseContentCatalog({})).toBeUndefined()
        expect(parseContentCatalog(undefined)).toBeUndefined()
        expect(parseContentCatalog("junk")).toBeUndefined()
        expect(warn).not.toHaveBeenCalled()
    })

    it("returns undefined (with a warning) when either array is missing or malformed", () => {
        expect(parseContentCatalog({ catalog: "junk" })).toBeUndefined()
        expect(parseContentCatalog({ catalog: { entries: [validFamily] } })).toBeUndefined()
        expect(parseContentCatalog({ catalog: { categories: [validCategory] } })).toBeUndefined()
        expect(parseContentCatalog({ catalog: { categories: {}, entries: [] } })).toBeUndefined()
        expect(warn).toHaveBeenCalled()
    })

    it("honors an explicitly empty catalog (owner cleared everything)", () => {
        expect(parseContentCatalog(catalogOf([], []))).toEqual({ categories: [], entries: [] })
        expect(warn).not.toHaveBeenCalled()
    })

    it("drops invalid families alone and keeps the rest", () => {
        const product = validFamily.products![0]!
        const invalid = [
            { ...validFamily, slug: "UPPER CASE" },
            { ...validFamily, slug: undefined },
            { ...validFamily, slug: "untitled", name: "" },
            { ...validFamily, slug: "no-category", category: undefined },
            { ...validFamily, slug: "bad-category", category: "Not A Slug" },
            { ...validFamily, slug: "long-summary", summary: "x".repeat(301) },
            { ...validFamily, slug: "long-description", description: "x".repeat(4001) },
            { ...validFamily, slug: "bad-applications", applications: [""] },
            {
                ...validFamily,
                slug: "many-industries",
                industries: Array.from({ length: 21 }, () => "Retail"),
            },
            { ...validFamily, slug: "long-standard", standards: ["x".repeat(41)] },
            { ...validFamily, slug: "bad-featured", featured: "yes" },
            {
                ...validFamily,
                slug: "http-document",
                documents: [{ label: "Sheet", url: "http://x.test/a" }],
            },
            { ...validFamily, slug: "bad-product", products: [{ ...product, slug: "Bad Slug" }] },
            { ...validFamily, slug: "dupe-product", products: [product, { ...product, name: "Twin" }] },
            { ...validFamily, slug: "bad-spec", products: [{ ...product, specs: [{ label: "Depth" }] }] },
            { ...validFamily, slug: "bad-variant", products: [{ ...product, variants: [{ label: "" }] }] },
            {
                ...validFamily,
                slug: "long-part",
                products: [{ ...product, variants: [{ label: "Line", partNumber: "x".repeat(61) }] }],
            },
            "junk",
            null,
        ]
        const parsed = parseContentCatalog(catalogOf([validFamily, ...invalid]))
        expect(parsed?.entries).toEqual([validFamily])
        expect(warn).toHaveBeenCalled()
    })

    it("lets a product slug repeat across families (unique only within one)", () => {
        const sibling = { ...validFamily, slug: "storefront-framing-2" }
        expect(parseContentCatalog(catalogOf([validFamily, sibling]))?.entries).toHaveLength(2)
    })

    it("drops a duplicate family slug after the first (identity is the URL and image key)", () => {
        const duplicate = { ...validFamily, name: "Impostor" }
        expect(parseContentCatalog(catalogOf([validFamily, duplicate]))?.entries).toEqual([validFamily])
        expect(warn).toHaveBeenCalled()
    })

    it("keeps a family whose category is unknown (rendered uncategorized)", () => {
        const stray = { ...validFamily, category: "retired-line" }
        expect(parseContentCatalog(catalogOf([stray]))?.entries).toEqual([stray])
    })

    it("drops invalid categories alone; all-invalid non-empty categories fall back whole", () => {
        const parsed = parseContentCatalog(catalogOf([validFamily], [validCategory, { slug: "x", name: "" }]))
        expect(parsed?.categories).toEqual([validCategory])
        expect(parseContentCatalog(catalogOf([validFamily], ["junk"]))).toBeUndefined()
    })

    it("reads a non-empty entries list with zero valid entries as broken, not cleared", () => {
        expect(parseContentCatalog(catalogOf(["junk", 42]))).toBeUndefined()
        expect(warn).toHaveBeenCalled()
    })

    it("ignores unknown fields at every level (forward compatibility)", () => {
        const product = validFamily.products![0]!
        const parsed = parseContentCatalog({
            catalog: {
                categories: [{ ...validCategory, icon: "frame" }],
                entries: [
                    {
                        ...validFamily,
                        heroImage: "x.webp",
                        products: [
                            {
                                ...product,
                                sku: 1,
                                variants: product.variants!.map((v) => ({ ...v, price: 9 })),
                            },
                        ],
                    },
                ],
                version: 2,
            },
        })
        expect(parsed).toEqual({ categories: [validCategory], entries: [validFamily] })
    })

    it("keeps the first N families and categories past the limits", () => {
        const families = Array.from({ length: CATALOG_MAX_ENTRIES + 3 }, (_, index) => ({
            slug: `family-${index}`,
            name: `Family ${index}`,
            category: "framing",
        }))
        const categories = Array.from({ length: CATALOG_MAX_CATEGORIES + 2 }, (_, index) => ({
            slug: `category-${index}`,
            name: `Category ${index}`,
        }))
        const parsed = parseContentCatalog(catalogOf(families, categories))
        expect(parsed?.entries).toHaveLength(CATALOG_MAX_ENTRIES)
        expect(parsed?.entries.at(-1)?.slug).toBe(`family-${CATALOG_MAX_ENTRIES - 1}`)
        expect(parsed?.categories).toHaveLength(CATALOG_MAX_CATEGORIES)
        expect(warn).toHaveBeenCalled()
    })

    it("keeps the first 3000 variant lines document-wide, in order", () => {
        const lines = Array.from({ length: 150 }, (_, index) => ({ label: `Line ${index}` }))
        const families = Array.from({ length: 21 }, (_, index) => ({
            slug: `family-${index}`,
            name: `Family ${index}`,
            category: "framing",
            products: [{ slug: "p", name: "P", variants: lines }],
        }))
        const parsed = parseContentCatalog(catalogOf(families))!
        const counts = parsed.entries.map((family) => family.products![0]!.variants!.length)
        expect(counts.reduce((sum, count) => sum + count, 0)).toBe(CATALOG_MAX_TOTAL_VARIANTS)
        expect(counts.at(-1)).toBe(0)
        expect(counts[19]).toBe(150)
        expect(warn).toHaveBeenCalled()
    })
})

describe("document-over-code precedence and fallback (applyContentDocumentCatalog)", () => {
    it("the document's catalog wins over the code catalog when both exist", () => {
        const resolved = applyContentDocumentCatalog(fallbackCatalog, catalogOf([validFamily]))
        expect(resolved.entries).toEqual([validFamily])
    })

    it("falls back to the code catalog when the document has no catalog domain", () => {
        expect(applyContentDocumentCatalog(fallbackCatalog, {})).toEqual(fallbackCatalog)
    })

    it("falls back whole on a corrupt domain instead of blanking the site", () => {
        expect(applyContentDocumentCatalog(fallbackCatalog, catalogOf(["junk"]))).toEqual(fallbackCatalog)
    })

    it("honors a cleared catalog instead of resurrecting the code families", () => {
        expect(applyContentDocumentCatalog(fallbackCatalog, catalogOf([], []))).toEqual({
            categories: [],
            entries: [],
        })
    })
})

describe("derived helpers", () => {
    const glass: ContentCatalogFamily = {
        slug: "igu",
        name: "Insulating Glass",
        category: "glass",
        industries: ["Healthcare", "K-12 Education"],
        standards: ["ASTM E2190", "AAMA 501"],
    }
    const stray: ContentCatalogFamily = {
        slug: "legacy",
        name: "Legacy",
        category: "gone",
        industries: ["k 12 education"],
    }
    const catalog: ContentCatalog = {
        categories: [validCategory, { slug: "glass", name: "Glass" }, { slug: "empty", name: "Empty" }],
        entries: [validFamily, glass, stray],
    }

    it("catalogSlugFromText follows the platform slug rule", () => {
        expect(catalogSlugFromText("K-12 Education", "industry")).toBe("k-12-education")
        expect(catalogSlugFromText("  Healthcare & Life Science ", "industry")).toBe(
            "healthcare-life-science",
        )
        expect(catalogSlugFromText("!!!", "industry")).toBe("industry")
        expect(catalogSlugFromText("x".repeat(90), "industry")).toHaveLength(60)
    })

    it("catalogCategories groups in document order, keeps empty ones, trails the uncategorized", () => {
        const groups = catalogCategories(catalog)
        expect(groups.map((group) => [group.slug, group.families.map((family) => family.slug)])).toEqual([
            ["framing", ["storefront-framing"]],
            ["glass", ["igu"]],
            ["empty", []],
            ["uncategorized", ["legacy"]],
        ])
        expect(catalogCategories({ ...catalog, entries: [validFamily] }).at(-1)?.slug).toBe("empty")
    })

    it("catalogIndustries dedupes by slug in first-seen order, merging alike labels", () => {
        const industries = catalogIndustries(catalog)
        expect(industries.map(({ slug, label }) => [slug, label])).toEqual([
            ["retail", "Retail"],
            ["healthcare", "Healthcare"],
            ["k-12-education", "K-12 Education"],
        ])
        expect(industries[1]!.families.map((family) => family.slug)).toEqual(["storefront-framing", "igu"])
        expect(industries[2]!.families.map((family) => family.slug)).toEqual(["igu", "legacy"])
    })

    it("catalogStandards lists distinct badges in first-seen order", () => {
        expect(catalogStandards(catalog)).toEqual(["AAMA 501", "ASTM E2190"])
    })

    it("familyBySlug, familiesInCategory and familiesForIndustry look up by slug", () => {
        expect(familyBySlug(catalog, "igu")).toBe(glass)
        expect(familyBySlug(catalog, "nope")).toBeUndefined()
        expect(familiesInCategory(catalog, "glass")).toEqual([glass])
        expect(familiesForIndustry(catalog, "k-12-education")).toEqual([glass, stray])
        expect(familiesForIndustry(catalog, "retail")).toEqual([validFamily])
    })
})

describe("committed document fidelity", () => {
    it("the kernel default document declares no catalog (packs seed their own)", () => {
        const kernelDefault: unknown = existsSync(composedDefaultPath)
            ? JSON.parse(readFileSync(composedDefaultPath, "utf8"))
            : committedDocument
        expect(parseContentCatalog(kernelDefault)).toBeUndefined()
        expect(warn).not.toHaveBeenCalled()
    })

    it.runIf(documentIsPristine)(
        "a composed catalog seed parses clean — no family dropped, no warnings",
        () => {
            const parsed = parseContentCatalog(committedDocument)
            if (parsed === undefined) {
                expect(warn).not.toHaveBeenCalled()
                return
            }
            const raw = (committedDocument as { catalog?: { entries?: unknown[] } }).catalog?.entries
            expect(parsed.entries, "a seed must parse without dropping families").toHaveLength(
                raw?.length ?? 0,
            )
            expect(warn).not.toHaveBeenCalled()
        },
    )
})
