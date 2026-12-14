/**
 * Pure helpers for the SEO kernel (docs/seo.md): document-title composition,
 * canonical URLs, and JSON-LD builders. Platform-mirrorable plain functions —
 * the React binder that renders the tags is `web/app/src/Seo/PageMeta.tsx`.
 */

/**
 * Compose the document title from a page title and the site name:
 * "Pricing — Fieldbook". Either side may be absent (a home page usually IS
 * the site name); duplicates collapse so "Fieldbook — Fieldbook" can't ship.
 */
export function composeDocumentTitle(pageTitle: string | undefined, siteName: string | undefined): string {
    const title = pageTitle?.trim() ?? ""
    const site = siteName?.trim() ?? ""
    if (title === "" || title === site) {
        return site !== "" ? site : title
    }
    if (site === "") {
        return title
    }
    return `${title} — ${site}`
}

/**
 * Absolute canonical URL for a route: the deployed origin plus the declared
 * path (which may carry a meaningful query, e.g. a blog post's `?post=slug`).
 * The origin comes from the running page (`window.location.origin`), so the
 * canonical always matches the host the site is actually served from —
 * custom domains included — with zero configuration.
 */
export function buildCanonicalUrl(origin: string, path: string): string {
    return new URL(path, origin).toString()
}

export interface ArticleJsonLdInput {
    headline: string
    /** ISO date, e.g. "2026-06-18". */
    datePublished: string
    authorName: string
    description?: string
    /** Absolute canonical URL of the article. */
    url?: string
    /** Absolute URL of the article's share image. */
    image?: string
}

/** A schema.org Article object for a `<script type="application/ld+json">` tag. */
export function articleJsonLd(input: ArticleJsonLdInput): Record<string, unknown> {
    return {
        "@context": "https://schema.org",
        "@type": "Article",
        headline: input.headline,
        datePublished: input.datePublished,
        author: { "@type": "Person", name: input.authorName },
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.url !== undefined ? { url: input.url, mainEntityOfPage: input.url } : {}),
        ...(input.image !== undefined ? { image: [input.image] } : {}),
    }
}

export interface ProductJsonLdInput {
    name: string
    description?: string
    /** Absolute canonical URL of the product page. */
    url?: string
    /** Absolute image URL. */
    image?: string
    brand?: string
    category?: string
    /** Orderable part numbers; the first becomes the product's sku. */
    partNumbers?: string[]
}

/**
 * A schema.org Product object — a catalog detail page. No offers: the
 * catalog domain quotes rather than lists prices, and a Product without
 * an Offer is valid structured data.
 */
export function productJsonLd(input: ProductJsonLdInput): Record<string, unknown> {
    const partNumbers = input.partNumbers ?? []
    return {
        "@context": "https://schema.org",
        "@type": "Product",
        name: input.name,
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.url !== undefined ? { url: input.url } : {}),
        ...(input.image !== undefined ? { image: [input.image] } : {}),
        ...(input.brand !== undefined ? { brand: { "@type": "Brand", name: input.brand } } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(partNumbers.length > 0 ? { sku: partNumbers[0], mpn: partNumbers[0] } : {}),
    }
}

export interface ServiceJsonLdInput {
    name: string
    description?: string
    /** Absolute canonical URL of the service page. */
    url?: string
    /** Absolute image URL. */
    image?: string
    /** The business performing the service. */
    providerName?: string
    /** e.g. "Commercial glazing". */
    serviceType?: string
    /** Region or place served, e.g. "Mid-Atlantic". */
    areaServed?: string
}

/** A schema.org Service object — a services, market, or project detail page. */
export function serviceJsonLd(input: ServiceJsonLdInput): Record<string, unknown> {
    return {
        "@context": "https://schema.org",
        "@type": "Service",
        name: input.name,
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.url !== undefined ? { url: input.url } : {}),
        ...(input.image !== undefined ? { image: [input.image] } : {}),
        ...(input.serviceType !== undefined ? { serviceType: input.serviceType } : {}),
        ...(input.providerName !== undefined
            ? { provider: { "@type": "Organization", name: input.providerName } }
            : {}),
        ...(input.areaServed !== undefined ? { areaServed: input.areaServed } : {}),
    }
}

/**
 * Serialize a JSON-LD object for embedding in a script tag. `<` is escaped
 * so content can never break out of the tag (`</script>` injection).
 */
export function serializeJsonLd(data: Record<string, unknown>): string {
    return JSON.stringify(data).replace(/</g, "\\u003c")
}
