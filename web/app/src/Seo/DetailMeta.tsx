import { buildCanonicalUrl } from "@base/core"
import React from "react"
import { useParams } from "react-router-dom"
import { JsonLd, PageMeta, type PageMetaProps } from "./PageMeta"

/** Contract ids everywhere: the content document's slug grammar. */
const DETAIL_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/

/**
 * The `:slug` of a path-param detail route (`/products/:slug`), or
 * undefined when the segment can't name a content item — so a junk URL
 * resolves to the page's not-found state without a lookup.
 */
export function useDetailSlug(): string | undefined {
    const { slug } = useParams()
    return typeof slug === "string" && DETAIL_SLUG_PATTERN.test(slug) ? slug : undefined
}

/** The item a detail route names, by slug. */
export function findBySlug<T extends { slug: string }>(
    items: readonly T[],
    slug: string | undefined,
): T | undefined {
    return slug === undefined ? undefined : items.find((item) => item.slug === slug)
}

export interface DetailMetaProps extends PageMetaProps {
    /** Canonical path of the item, e.g. "/products/storefront-framing". */
    path: string
    /**
     * Structured data for the item, built from its absolute canonical and
     * image URLs with a `@base/core` builder (`productJsonLd`, `serviceJsonLd`).
     */
    jsonLd?: (urls: { url: string; image?: string }) => Record<string, unknown>
}

/** A detail page's meta: PageMeta for the item plus its JSON-LD. */
export function DetailMeta({ jsonLd, ...meta }: DetailMetaProps): React.ReactElement {
    const origin = window.location.origin
    const url = buildCanonicalUrl(origin, meta.path)
    const image = meta.image !== undefined ? buildCanonicalUrl(origin, meta.image) : undefined
    return (
        <>
            <PageMeta {...meta} />
            {jsonLd !== undefined ? (
                <JsonLd data={jsonLd({ url, ...(image !== undefined ? { image } : {}) })} />
            ) : null}
        </>
    )
}

/** A detail route whose slug names nothing: titled, never indexed. */
export function NotFoundMeta({ title, siteName }: { title: string; siteName?: string }): React.ReactElement {
    return <PageMeta title={title} robots="noindex" {...(siteName !== undefined ? { siteName } : {})} />
}
