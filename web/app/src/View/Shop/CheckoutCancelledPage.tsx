import { ensureGoogleFonts } from "@ui"
import React from "react"
import { Link, useSearchParams } from "react-router-dom"
import { useCheckoutSessionQuery } from "../../generated/graphql/types"
import { appName } from "../Brand/BrandMark"
import * as styles from "./Checkout.styles.css"
import { CheckoutLayout, useCheckoutClass } from "./CheckoutLayout"
import { safeReturnPath, sessionExtras } from "./checkoutReturn"
import { routes } from "../../Config/Router"

// This page's Google-hosted faces, requested only when it loads (index.html no
// longer links every family up front; see design-system theme/googleFonts.ts).
ensureGoogleFonts(["Fraunces", "Sora"])

/**
 * Where buyers land after backing out of checkout. Nothing was charged, so
 * the page says so and offers the way back: to the session's `returnPath`
 * when the checkout was started with one (the cancel URL then carries
 * `?session=<id>`), else the app's home. Without a session parameter no
 * query runs and the page is exactly the plain "nothing was charged" page.
 */
export default function CheckoutCancelledPage(): React.ReactElement {
    return (
        <CheckoutLayout page="cancelled" status="cancelled">
            <CancelledBody />
        </CheckoutLayout>
    )
}

function CancelledBody(): React.ReactElement {
    const cls = useCheckoutClass()
    const [searchParams] = useSearchParams()
    const sessionId = searchParams.get("session") ?? ""
    const sessionQuery = useCheckoutSessionQuery({
        variables: { id: sessionId },
        skip: sessionId === "",
    })
    const session = sessionQuery.data?.checkoutSession
    const returnPath = safeReturnPath(sessionExtras(session).returnPath)

    return (
        <>
            <h1 className={cls(styles.heading, styles.headingDirected)} data-checkout-title="">
                Checkout cancelled
            </h1>
            <p className={cls(styles.subtext, styles.mutedDirected)} data-checkout-message="">
                Your checkout was cancelled and nothing was charged.
                {session !== undefined && ` ${session.productName} is here whenever you're ready.`}
            </p>
            {returnPath !== null ? (
                <Link
                    className={cls(styles.payButton, styles.payButtonDirected)}
                    to={returnPath}
                    data-checkout-primary=""
                >
                    Back to {appName}
                </Link>
            ) : (
                <Link
                    className={cls(styles.backLink, styles.backLinkDirected)}
                    to={routes.home.path}
                    data-checkout-back=""
                >
                    ← Back to {appName}
                </Link>
            )}
        </>
    )
}
