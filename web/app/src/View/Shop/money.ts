import { formatCurrencyMinorUnits } from "@ui"

/**
 * Formats an amount in a currency's minor units (cents for USD) for display,
 * e.g. formatMoney(2400, "usd") -> "$24.00". Thin wrapper over the design
 * system's `formatCurrencyMinorUnits` so shop call sites keep their local name.
 */
export function formatMoney(amountMinorUnits: number, currency: string): string {
    return formatCurrencyMinorUnits(amountMinorUnits, currency)
}

/** A session's amount for the journey pages: "$24.00", or "$29.00 / month" for a subscription. */
export function amountLabel(session: {
    amountTotal: number
    currency: string
    mode?: string | null
    recurringInterval?: string | null
}): string {
    const amount = formatMoney(session.amountTotal, session.currency)
    return session.mode === "SUBSCRIPTION" && session.recurringInterval
        ? `${amount} / ${session.recurringInterval.toLowerCase()}`
        : amount
}
