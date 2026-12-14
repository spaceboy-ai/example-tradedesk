import React, { createContext, useContext } from "react"

/**
 * One line on a visitor's quote list — exactly the item shape the
 * `quote-request` LEAD form submits (`items[]`): which family and product
 * it came from, the orderable line as displayed, its part number, and a
 * free-text quantity ("4", "12 lites", "2 pallets").
 */
export interface MarketingQuoteLine {
    family: string
    product: string
    label: string
    partNumber?: string
    qty: string
}

/** The line a catalog row offers to the list (quantity is the list's business). */
export type MarketingQuoteCandidate = Omit<MarketingQuoteLine, "qty">

/**
 * The quote list as the marketing sections see it. Storage-agnostic: the
 * binder (the app's LandingRenderer) owns persistence and provides this
 * through `MarketingQuoteProvider`. Without a provider the catalog rows
 * render no "Add to quote" and the quote-list form renders no list.
 */
export interface MarketingQuoteBinding {
    lines: MarketingQuoteLine[]
    /** Whether a candidate is already on the list. */
    has: (line: MarketingQuoteCandidate) => boolean
    add: (line: MarketingQuoteCandidate) => void
    remove: (line: MarketingQuoteCandidate) => void
    setQty: (line: MarketingQuoteCandidate, qty: string) => void
    clear: () => void
}

/** The list's identity for a line: family, product, then part number (or label). */
export function marketingQuoteKey(line: MarketingQuoteCandidate): string {
    return `${line.family}/${line.product}/${line.partNumber ?? line.label}`
}

const MarketingQuoteContext = createContext<MarketingQuoteBinding | null>(null)

export function MarketingQuoteProvider({
    value,
    children,
}: {
    value: MarketingQuoteBinding
    children: React.ReactNode
}): React.ReactElement {
    return <MarketingQuoteContext.Provider value={value}>{children}</MarketingQuoteContext.Provider>
}

/** The page's quote list, or null when the binder provides none. */
export function useMarketingQuote(): MarketingQuoteBinding | null {
    return useContext(MarketingQuoteContext)
}
