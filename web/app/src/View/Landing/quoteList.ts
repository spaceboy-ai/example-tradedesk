import {
    marketingQuoteKey,
    type MarketingQuoteBinding,
    type MarketingQuoteCandidate,
    type MarketingQuoteLine,
} from "@ui"
import { useMemo, useSyncExternalStore } from "react"

/**
 * The visitor's quote list — the lines "Add to quote" collects across
 * catalog pages, submitted with the `quote-request` LEAD form as `items`.
 * Browser-local by contract: localStorage `quote-list:v1`, a JSON array of
 * the submitted item shape ({ family, product, label, partNumber?, qty }),
 * at most 50 lines. Every tab and every mounted page reads one store, so a
 * line added on a product page is on the quote page's list.
 */
export const QUOTE_LIST_STORAGE_KEY = "quote-list:v1"
export const QUOTE_LIST_MAX_LINES = 50

type Listener = () => void
const listeners = new Set<Listener>()
let cached: { raw: string | null; lines: MarketingQuoteLine[] } = { raw: null, lines: [] }

function isShort(value: unknown, max: number): value is string {
    return typeof value === "string" && value.length > 0 && value.length <= max
}

/** A stored line, or undefined when a hand-edited entry can't be one. */
function parseLine(entry: unknown): MarketingQuoteLine | undefined {
    if (typeof entry !== "object" || entry === null) return undefined
    const { family, product, label, partNumber, qty } = entry as Record<string, unknown>
    if (!isShort(family, 80) || !isShort(product, 80) || !isShort(label, 160)) return undefined
    if (partNumber !== undefined && !isShort(partNumber, 60)) return undefined
    return {
        family,
        product,
        label,
        ...(partNumber !== undefined ? { partNumber } : {}),
        qty: typeof qty === "string" ? qty.slice(0, 24) : "1",
    }
}

/** The stored list, parsed leniently (junk entries drop; a junk document reads empty). */
export function parseQuoteList(raw: string | null): MarketingQuoteLine[] {
    if (raw === null) return []
    try {
        const parsed: unknown = JSON.parse(raw)
        if (!Array.isArray(parsed)) return []
        const seen = new Set<string>()
        const lines: MarketingQuoteLine[] = []
        for (const entry of parsed) {
            const line = parseLine(entry)
            if (line === undefined || seen.has(marketingQuoteKey(line))) continue
            seen.add(marketingQuoteKey(line))
            lines.push(line)
            if (lines.length === QUOTE_LIST_MAX_LINES) break
        }
        return lines
    } catch {
        return []
    }
}

function readRaw(): string | null {
    try {
        return localStorage.getItem(QUOTE_LIST_STORAGE_KEY)
    } catch {
        return null
    }
}

function snapshot(): MarketingQuoteLine[] {
    const raw = readRaw()
    if (raw !== cached.raw) cached = { raw, lines: parseQuoteList(raw) }
    return cached.lines
}

function write(lines: MarketingQuoteLine[]): void {
    try {
        if (lines.length === 0) localStorage.removeItem(QUOTE_LIST_STORAGE_KEY)
        else
            localStorage.setItem(QUOTE_LIST_STORAGE_KEY, JSON.stringify(lines.slice(0, QUOTE_LIST_MAX_LINES)))
    } catch {
        // Storage full or blocked: the list lives for this render only.
    }
    for (const listener of listeners) listener()
}

function subscribe(listener: Listener): () => void {
    listeners.add(listener)
    const onStorage = (event: StorageEvent): void => {
        if (event.key === null || event.key === QUOTE_LIST_STORAGE_KEY) listener()
    }
    window.addEventListener("storage", onStorage)
    return () => {
        listeners.delete(listener)
        window.removeEventListener("storage", onStorage)
    }
}

const EMPTY: MarketingQuoteLine[] = []

/** The quote list as a MarketingQuoteBinding (what LandingRenderer provides to the sections). */
export function useQuoteList(): MarketingQuoteBinding {
    const lines = useSyncExternalStore(subscribe, snapshot, () => EMPTY)
    return useMemo(() => {
        const keyOf = (line: MarketingQuoteCandidate): string => marketingQuoteKey(line)
        return {
            lines,
            has: (line) => lines.some((entry) => keyOf(entry) === keyOf(line)),
            add: (line) => {
                const current = snapshot()
                if (current.some((entry) => keyOf(entry) === keyOf(line))) return
                if (current.length >= QUOTE_LIST_MAX_LINES) return
                write([...current, { ...line, qty: "1" }])
            },
            remove: (line) => write(snapshot().filter((entry) => keyOf(entry) !== keyOf(line))),
            setQty: (line, qty) =>
                write(
                    snapshot().map((entry) =>
                        keyOf(entry) === keyOf(line) ? { ...entry, qty: qty.slice(0, 24) } : entry,
                    ),
                ),
            clear: () => write([]),
        }
    }, [lines])
}
