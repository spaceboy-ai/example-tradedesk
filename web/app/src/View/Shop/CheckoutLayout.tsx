import { useSurfaceProps, useSurfaceTokens } from "@ui"
import React from "react"
import * as styles from "./Checkout.styles.css"

/**
 * The frame every checkout journey page renders in (test checkout, success,
 * cancelled, subscribe, test billing). It wears the theme's `checkout`
 * surface: with a direction in repobot.theme.json the root carries the
 * `--sb-*` custom properties and re-pointed design-system variables
 * (`useSurfaceProps("checkout")`) and every part adds its `*Directed`
 * class; without one nothing is added and the pages render exactly as they
 * always have.
 *
 * Stable hooks for an app's own CSS and tests (docs/payments.md):
 * `data-checkout-page="<page>"` on the root, `data-checkout-card` on the
 * card, and `data-checkout-title|message|summary|product|amount|primary|back|reference|test-banner`
 * on the parts. `data-direction="checkout"` is present only with a direction.
 */

export type CheckoutPageName = "test" | "success" | "cancelled" | "subscribe" | "billing"

/** `base`, plus `directed` when the theme declares a direction (callable anywhere on the page). */
export function useCheckoutClass(): (base: string, directed?: string) => string {
    const isDirected = useSurfaceTokens("checkout") !== null
    return (base, directed) => (isDirected && directed !== undefined ? `${base} ${directed}` : base)
}

export function CheckoutLayout(props: {
    page: CheckoutPageName
    /** Optional page state for styling/tests, e.g. "paid" or "pending". */
    status?: string
    children: React.ReactNode
}): React.ReactElement {
    const { tokens, style, "data-direction": dataDirection } = useSurfaceProps("checkout")
    const isDirected = tokens !== null
    const withDirection = (base: string, directed: string): string =>
        isDirected ? `${base} ${directed}` : base
    return (
        <main
            className={withDirection(styles.page, styles.pageDirected)}
            style={style}
            data-direction={dataDirection}
            data-checkout-page={props.page}
            data-checkout-status={props.status}
        >
            <div className={withDirection(styles.card, styles.cardDirected)} data-checkout-card="">
                {props.children}
            </div>
        </main>
    )
}
