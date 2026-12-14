import { ensureGoogleFonts } from "@ui"
import { buildDeliveryUrl, derivePaymentsEndpoint } from "@base/core"
import React, { useEffect } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { CheckoutSessionFieldsFragment, useCheckoutSessionQuery } from "../../generated/graphql/types"
import { appName } from "../Brand/BrandMark"
import * as styles from "./Checkout.styles.css"
import { CheckoutLayout, useCheckoutClass } from "./CheckoutLayout"
import { safeReturnPath, withSessionParam, sessionExtras } from "./checkoutReturn"
import { amountLabel } from "./money"
import { routes } from "../../Config/Router"

// This page's Google-hosted faces, requested only when it loads (index.html no
// longer links every family up front; see design-system theme/googleFonts.ts).
ensureGoogleFonts(["Fraunces", "Sora"])

/**
 * Where buyers land after paying. Payment is verified server-side: the
 * checkoutSession query checks Stripe's payment_status before reporting PAID,
 * so a hand-typed URL can't fake a confirmation. Stripe can redirect a beat
 * before settlement, so a PENDING session gets a gentle "still confirming"
 * state with a refresh.
 *
 * Return path: when the session carries a `returnPath`, a verified PAID
 * session sends the buyer straight on to `<returnPath>?session=<id>` (the
 * app's own page re-reads the session to show its confirmation) — unless
 * the product has a session-gated download, in which case this page stays
 * so the buyer can take the file, with "Continue to <app>" as the link on.
 *
 * Copy comes from the session (product name, amount, the product's own
 * `successMessage`) and the project name; never from a sample shop.
 */
export default function CheckoutSuccessPage(): React.ReactElement {
    const [searchParams] = useSearchParams()
    const sessionId = searchParams.get("session") ?? ""
    const sessionQuery = useCheckoutSessionQuery({
        variables: { id: sessionId },
        skip: sessionId === "",
        fetchPolicy: "network-only",
    })

    const session = sessionQuery.data?.checkoutSession
    const isMissing = sessionId === "" || (sessionQuery.error !== undefined && !sessionQuery.loading)
    const status = isMissing
        ? "missing"
        : session === undefined || sessionQuery.loading
          ? "loading"
          : session.status === "PAID"
            ? "paid"
            : "pending"

    return (
        <CheckoutLayout page="success" status={status}>
            <SuccessBody status={status} session={session} onRefresh={() => void sessionQuery.refetch()} />
        </CheckoutLayout>
    )
}

function SuccessBody(props: {
    status: string
    session: CheckoutSessionFieldsFragment | undefined
    onRefresh: () => void
}): React.ReactElement {
    const { status, session, onRefresh } = props
    const cls = useCheckoutClass()
    const navigate = useNavigate()

    const returnPath = safeReturnPath(sessionExtras(session).returnPath)
    const returnTarget =
        returnPath !== null && session !== undefined ? withSessionParam(returnPath, session.id) : null
    const handsBack = status === "paid" && returnTarget !== null && session?.deliveryAvailable !== true

    useEffect(() => {
        if (handsBack && returnTarget !== null) {
            navigate(returnTarget, { replace: true })
        }
    }, [handsBack, returnTarget, navigate])

    const title = (text: string): React.ReactElement => (
        <h1 className={cls(styles.heading, styles.headingDirected)} data-checkout-title="">
            {text}
        </h1>
    )
    const message = (text: string): React.ReactElement => (
        <p className={cls(styles.subtext, styles.mutedDirected)} data-checkout-message="">
            {text}
        </p>
    )
    const backLink = (
        <Link
            className={cls(styles.backLink, styles.backLinkDirected)}
            to={returnTarget ?? routes.home.path}
            data-checkout-back=""
        >
            {returnTarget !== null ? `Continue to ${appName}` : `← Back to ${appName}`}
        </Link>
    )

    if (status === "missing") {
        return (
            <>
                {title("Order not found")}
                {message("We couldn't find that order. If you just paid, check your email for a receipt.")}
                {backLink}
            </>
        )
    }
    if (status === "loading" || session === undefined) {
        return (
            <>
                {title("Checking your order…")}
                {message("One moment.")}
                {backLink}
            </>
        )
    }
    if (status === "pending") {
        return (
            <>
                {title("Confirming your payment…")}
                {message("Your payment is being confirmed. This usually takes a few seconds.")}
                <button
                    type="button"
                    className={cls(styles.payButton, styles.payButtonDirected)}
                    onClick={onRefresh}
                    data-checkout-primary=""
                >
                    Check again
                </button>
                {backLink}
            </>
        )
    }
    if (handsBack) {
        return (
            <>
                {title("Payment confirmed")}
                {message(`Taking you back to ${appName}…`)}
                {backLink}
            </>
        )
    }

    return (
        <>
            <div className={cls(styles.successMark, styles.successMarkDirected)} aria-hidden="true">
                ✓
            </div>
            {title("Thank you!")}
            {message(successSentence(session))}
            <div className={cls(styles.summary, styles.summaryDirected)} data-checkout-summary="">
                <div className={styles.summaryRow}>
                    <span className={cls(styles.summaryLabel, styles.mutedDirected)}>
                        {sessionExtras(session).mode === "SUBSCRIPTION" ? "Plan" : "Item"}
                    </span>
                    <span className={styles.summaryValue} data-checkout-product="">
                        {session.productName}
                    </span>
                </div>
                <div className={styles.summaryRow}>
                    <span className={cls(styles.summaryLabel, styles.mutedDirected)}>Paid</span>
                    <span className={styles.summaryValue} data-checkout-amount="">
                        {amountLabel(session)}
                    </span>
                </div>
            </div>
            {session.deliveryAvailable && (
                // Session-gated delivery: the payments kernel re-verifies
                // payment server-side before streaming the file.
                <a
                    className={cls(styles.payButton, styles.payButtonDirected)}
                    href={buildDeliveryUrl(
                        derivePaymentsEndpoint(import.meta.env.VITE_GRAPHQL_URL),
                        session.id,
                    )}
                    download
                    data-checkout-primary=""
                >
                    Download your purchase
                </a>
            )}
            <p className={cls(styles.orderRef, styles.mutedDirected)} data-checkout-reference="">
                Order reference: {session.id}
            </p>
            {backLink}
        </>
    )
}

/** The product's own sentence when it has one, else a neutral default from the session. */
function successSentence(session: CheckoutSessionFieldsFragment): string {
    const own = sessionExtras(session).successMessage?.trim()
    if (own) return own
    return sessionExtras(session).mode === "SUBSCRIPTION"
        ? `Your ${session.productName} subscription is active.`
        : `Your payment for ${session.productName} is complete.`
}
