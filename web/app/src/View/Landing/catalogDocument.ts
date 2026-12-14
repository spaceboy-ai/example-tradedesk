import { useSyncExternalStore } from "react"
import { activePack, type PackKey } from "../../Config/activePack"
import { getContentDocument, getContentDocumentVersion, subscribeContentDocument } from "./contentDocument"

/**
 * The catalog domain of the business-content contract
 * (repobot.content.json) — a supplier's product catalog: ordered
 * categories, one entry per product FAMILY (the /products/:slug page),
 * each family's products, and each product's orderable variant lines
 * (the rows a visitor adds to a quote). The document owns business facts
 * only; imagery stays in code and joins BY REFERENCE via the family slug
 * (then the product slug), exactly like the listings and projects domains.
 *
 * Merge semantics mirror the other domains' graceful degradation — no
 * document a hand or the platform can write may crash the page:
 *
 * - A missing or malformed `catalog` (either array absent) falls back to
 *   code content whole.
 * - Each category and each family is validated alone; a bad one drops
 *   with a warning while the rest render. A family is validated as a
 *   unit: one malformed product, spec, variant or document drops the
 *   whole family (a half-rendered spec sheet reads as a wrong one).
 * - An EMPTY entries array is honored (the owner cleared the catalog),
 *   but a non-empty array whose every entry is invalid reads as a broken
 *   document and falls back whole. Categories follow the same rule.
 * - A family naming an unknown category is kept, shown uncategorized.
 * - Over-limit lists keep their first N in order (read side is lenient;
 *   the platform's write side refuses them): 500 families, 50
 *   categories, 3000 variant lines document-wide.
 *
 * Validation rules follow the shared catalog contract (v1), the same one
 * the platform's ContentContract.ts writes against.
 */

export const CATALOG_MAX_ENTRIES = 500
export const CATALOG_MAX_CATEGORIES = 50
export const CATALOG_MAX_TOTAL_VARIANTS = 3000

export interface ContentCatalogCategory {
    slug: string
    name: string
    summary?: string
}

export interface ContentCatalogSpec {
    label: string
    value: string
}

/** One orderable line — what "Add to quote" puts on the list. */
export interface ContentCatalogVariant {
    label: string
    partNumber?: string
    size?: string
    coverage?: string
}

export interface ContentCatalogProduct {
    /** Unique within its family; the product image join key. */
    slug: string
    name: string
    brand?: string
    description?: string
    specs?: ContentCatalogSpec[]
    variants?: ContentCatalogVariant[]
}

export interface ContentCatalogDocumentLink {
    label: string
    /** https:// only. */
    url: string
}

/** One product family — the /products/:slug detail page. */
export interface ContentCatalogFamily {
    slug: string
    name: string
    /** A categories[].slug; an unknown one keeps the family, uncategorized. */
    category: string
    summary?: string
    description?: string
    applications?: string[]
    /** Free labels; slugified for /industries/:slug by `catalogIndustries`. */
    industries?: string[]
    standards?: string[]
    featured?: boolean
    documents?: ContentCatalogDocumentLink[]
    products?: ContentCatalogProduct[]
}

export interface ContentCatalog {
    categories: ContentCatalogCategory[]
    entries: ContentCatalogFamily[]
}

/** Contract ids everywhere: short lower-kebab (the session-id grammar). */
const CATALOG_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
}

function warnInvalid(field: string, value: unknown, fallback: string): void {
    console.warn(`[content] repobot.content.json: invalid ${field} ${JSON.stringify(value)}; ${fallback}.`)
}

function isShortString(value: unknown, max: number): value is string {
    return typeof value === "string" && value.length > 0 && value.length <= max
}

function isSlug(value: unknown): value is string {
    return typeof value === "string" && CATALOG_SLUG_PATTERN.test(value)
}

/** Sentinel for "present but invalid" (distinct from an absent optional). */
const INVALID = Symbol("invalid")
type Parsed<T> = T | undefined | typeof INVALID

function optionalText(value: unknown, max: number): Parsed<string> {
    if (value === undefined) return undefined
    return typeof value === "string" && value.length <= max ? value : INVALID
}

function optionalShort(value: unknown, max: number): Parsed<string> {
    if (value === undefined) return undefined
    return isShortString(value, max) ? value : INVALID
}

function optionalLabels(value: unknown, maxItems: number, maxLength: number): Parsed<string[]> {
    if (value === undefined) return undefined
    if (!Array.isArray(value) || value.length > maxItems) return INVALID
    return value.every((item) => isShortString(item, maxLength)) ? (value as string[]) : INVALID
}

function optionalList<T>(
    value: unknown,
    maxItems: number,
    parseItem: (item: unknown) => T | undefined,
): Parsed<T[]> {
    if (value === undefined) return undefined
    if (!Array.isArray(value) || value.length > maxItems) return INVALID
    const parsed: T[] = []
    for (const item of value) {
        const one = parseItem(item)
        if (one === undefined) return INVALID
        parsed.push(one)
    }
    return parsed
}

function parseSpec(item: unknown): ContentCatalogSpec | undefined {
    if (!isRecord(item)) return undefined
    if (!isShortString(item.label, 80) || !isShortString(item.value, 120)) return undefined
    return { label: item.label, value: item.value }
}

function parseVariant(item: unknown): ContentCatalogVariant | undefined {
    if (!isRecord(item)) return undefined
    if (!isShortString(item.label, 160)) return undefined
    const partNumber = optionalShort(item.partNumber, 60)
    const size = optionalShort(item.size, 80)
    const coverage = optionalShort(item.coverage, 60)
    if (partNumber === INVALID || size === INVALID || coverage === INVALID) return undefined
    return {
        label: item.label,
        ...(partNumber !== undefined ? { partNumber } : {}),
        ...(size !== undefined ? { size } : {}),
        ...(coverage !== undefined ? { coverage } : {}),
    }
}

function parseDocumentLink(item: unknown): ContentCatalogDocumentLink | undefined {
    if (!isRecord(item)) return undefined
    if (!isShortString(item.label, 120) || !isShortString(item.url, 500)) return undefined
    if (!item.url.startsWith("https://")) return undefined
    return { label: item.label, url: item.url }
}

function parseProduct(item: unknown, seen: Set<string>): ContentCatalogProduct | undefined {
    if (!isRecord(item)) return undefined
    if (!isSlug(item.slug) || seen.has(item.slug)) return undefined
    if (!isShortString(item.name, 200)) return undefined
    const brand = optionalShort(item.brand, 80)
    const description = optionalText(item.description, 2000)
    const specs = optionalList(item.specs, 30, parseSpec)
    const variants = optionalList(item.variants, 150, parseVariant)
    if (brand === INVALID || description === INVALID || specs === INVALID || variants === INVALID) {
        return undefined
    }
    seen.add(item.slug)
    return {
        slug: item.slug,
        name: item.name,
        ...(brand !== undefined ? { brand } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(specs !== undefined ? { specs } : {}),
        ...(variants !== undefined ? { variants } : {}),
    }
}

/**
 * One family validated as a unit, or undefined when it cannot render (the
 * caller warns and drops it). Unknown fields are ignored, so the contract
 * can grow without breaking older kernels.
 */
function parseFamily(entry: unknown, seen: Set<string>): ContentCatalogFamily | undefined {
    if (!isRecord(entry)) return undefined
    const { slug, name, category } = entry
    if (!isSlug(slug) || seen.has(slug)) return undefined
    if (!isShortString(name, 200)) return undefined
    if (!isSlug(category)) return undefined
    const summary = optionalText(entry.summary, 300)
    const description = optionalText(entry.description, 4000)
    const applications = optionalLabels(entry.applications, 30, 120)
    const industries = optionalLabels(entry.industries, 20, 60)
    const standards = optionalLabels(entry.standards, 10, 40)
    const documents = optionalList(entry.documents, 20, parseDocumentLink)
    const productSlugs = new Set<string>()
    const products = optionalList(entry.products, 40, (item) => parseProduct(item, productSlugs))
    if (
        summary === INVALID ||
        description === INVALID ||
        applications === INVALID ||
        industries === INVALID ||
        standards === INVALID ||
        documents === INVALID ||
        products === INVALID
    ) {
        return undefined
    }
    if (entry.featured !== undefined && typeof entry.featured !== "boolean") return undefined
    seen.add(slug)
    return {
        slug,
        name,
        category,
        ...(summary !== undefined ? { summary } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(applications !== undefined ? { applications } : {}),
        ...(industries !== undefined ? { industries } : {}),
        ...(standards !== undefined ? { standards } : {}),
        ...(entry.featured !== undefined ? { featured: entry.featured } : {}),
        ...(documents !== undefined ? { documents } : {}),
        ...(products !== undefined ? { products } : {}),
    }
}

function parseCategory(entry: unknown, seen: Set<string>): ContentCatalogCategory | undefined {
    if (!isRecord(entry)) return undefined
    if (!isSlug(entry.slug) || seen.has(entry.slug)) return undefined
    if (!isShortString(entry.name, 200)) return undefined
    const summary = optionalText(entry.summary, 300)
    if (summary === INVALID) return undefined
    seen.add(entry.slug)
    return { slug: entry.slug, name: entry.name, ...(summary !== undefined ? { summary } : {}) }
}

/** Keeps the first `max` variant lines document-wide, in reading order. */
function capTotalVariants(entries: ContentCatalogFamily[]): ContentCatalogFamily[] {
    let remaining = CATALOG_MAX_TOTAL_VARIANTS
    let capped = false
    const kept = entries.map((family) => {
        if (family.products === undefined) return family
        const products = family.products.map((product) => {
            if (product.variants === undefined) return product
            if (product.variants.length <= remaining) {
                remaining -= product.variants.length
                return product
            }
            capped = true
            const variants = product.variants.slice(0, remaining)
            remaining = 0
            return { ...product, variants }
        })
        return { ...family, products }
    })
    if (capped) {
        warnInvalid(
            "catalog variants",
            `(more than ${CATALOG_MAX_TOTAL_VARIANTS})`,
            "keeping the first lines",
        )
    }
    return kept
}

function parseList<T>(
    field: string,
    raw: unknown[],
    max: number,
    parseItem: (entry: unknown, seen: Set<string>) => T | undefined,
): T[] | undefined {
    if (raw.length > max) {
        warnInvalid(field, `(${raw.length} items, limit ${max})`, `keeping the first ${max}`)
    }
    const seen = new Set<string>()
    const parsed: T[] = []
    for (const entry of raw.slice(0, max)) {
        const one = parseItem(entry, seen)
        if (one === undefined) {
            warnInvalid(`${field} entry`, entry, "dropping it")
            continue
        }
        parsed.push(one)
    }
    if (raw.length > 0 && parsed.length === 0) {
        // Every entry invalid: a broken document, not a cleared list.
        warnInvalid(field, "(no valid entries)", "keeping the code catalog")
        return undefined
    }
    return parsed
}

/**
 * The document's catalog domain, or undefined when the document doesn't
 * speak for it — the caller then falls back to the pack's code content.
 * Exported pure for tests; pages go through `useCatalog`.
 */
export function parseContentCatalog(document: unknown): ContentCatalog | undefined {
    if (!isRecord(document)) return undefined
    const catalog = document.catalog
    if (catalog === undefined) return undefined
    if (!isRecord(catalog) || !Array.isArray(catalog.categories) || !Array.isArray(catalog.entries)) {
        warnInvalid("catalog", catalog, "keeping the code catalog")
        return undefined
    }
    const categories = parseList(
        "catalog.categories",
        catalog.categories,
        CATALOG_MAX_CATEGORIES,
        parseCategory,
    )
    const entries = parseList("catalog.entries", catalog.entries, CATALOG_MAX_ENTRIES, parseFamily)
    if (categories === undefined || entries === undefined) return undefined
    return { categories, entries: capTotalVariants(entries) }
}

/**
 * Pure resolve of a document over the code catalog — exported for tests;
 * pages go through `useCatalog`.
 */
export function applyContentDocumentCatalog(fallback: ContentCatalog, document: unknown): ContentCatalog {
    return parseContentCatalog(document) ?? fallback
}

/**
 * The catalog a pack page should render: the committed document's
 * catalog when `surface` names the ACTIVE pack (the document describes
 * the active pack's business), otherwise the code catalog untouched.
 */
export function resolveCatalog(fallback: ContentCatalog, surface: PackKey = activePack.key): ContentCatalog {
    if (surface !== activePack.key) return fallback
    return applyContentDocumentCatalog(fallback, getContentDocument())
}

/** `resolveCatalog` as a hook: re-renders on live document edits. */
export function useCatalog(fallback: ContentCatalog, surface: PackKey = activePack.key): ContentCatalog {
    useSyncExternalStore(subscribeContentDocument, getContentDocumentVersion, getContentDocumentVersion)
    return resolveCatalog(fallback, surface)
}

/**
 * The platform's slug rule (ContentContract.ts slugFromText): lowercase,
 * runs of anything else to one dash, trimmed, capped at 60.
 */
export function catalogSlugFromText(text: string, fallback: string): string {
    return (
        text
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 60) || fallback
    )
}

/** A category with the families filed under it, in document order. */
export interface CatalogCategoryGroup extends ContentCatalogCategory {
    families: ContentCatalogFamily[]
}

/**
 * The category axis in document order, each with its families; families
 * whose category is unknown land in a trailing uncategorized group
 * (slug "uncategorized") only when there are any. Empty categories stay —
 * the nav lists what the owner declared.
 */
export function catalogCategories(catalog: ContentCatalog): CatalogCategoryGroup[] {
    const known = new Set(catalog.categories.map((category) => category.slug))
    const groups: CatalogCategoryGroup[] = catalog.categories.map((category) => ({
        ...category,
        families: catalog.entries.filter((family) => family.category === category.slug),
    }))
    const orphans = catalog.entries.filter((family) => !known.has(family.category))
    if (orphans.length > 0) {
        groups.push({ slug: "uncategorized", name: "More products", families: orphans })
    }
    return groups
}

/** A distinct industry label with its URL slug and the families serving it. */
export interface CatalogIndustry {
    slug: string
    label: string
    families: ContentCatalogFamily[]
}

/**
 * Distinct industry labels across the catalog, slugified for
 * /industries/:slug, in first-seen order. Labels that slugify alike
 * ("K-12" / "k 12") merge under the first spelling.
 */
export function catalogIndustries(catalog: ContentCatalog): CatalogIndustry[] {
    const bySlug = new Map<string, CatalogIndustry>()
    for (const family of catalog.entries) {
        for (const label of family.industries ?? []) {
            const slug = catalogSlugFromText(label, "industry")
            const existing = bySlug.get(slug)
            if (existing === undefined) {
                bySlug.set(slug, { slug, label, families: [family] })
            } else if (!existing.families.includes(family)) {
                existing.families.push(family)
            }
        }
    }
    return [...bySlug.values()]
}

/** Distinct standards badges across the catalog, first-seen order. */
export function catalogStandards(catalog: ContentCatalog): string[] {
    const seen = new Set<string>()
    for (const family of catalog.entries) {
        for (const standard of family.standards ?? []) seen.add(standard)
    }
    return [...seen]
}

export function familyBySlug(catalog: ContentCatalog, slug: string): ContentCatalogFamily | undefined {
    return catalog.entries.find((family) => family.slug === slug)
}

export function familiesInCategory(catalog: ContentCatalog, category: string): ContentCatalogFamily[] {
    return catalog.entries.filter((family) => family.category === category)
}

/** Families serving an industry, by its slug (as `catalogIndustries` mints it). */
export function familiesForIndustry(catalog: ContentCatalog, industrySlug: string): ContentCatalogFamily[] {
    return catalog.entries.filter((family) =>
        (family.industries ?? []).some((label) => catalogSlugFromText(label, "industry") === industrySlug),
    )
}
