import { ensureGoogleFonts } from "@ui"
import React, { useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import {
    useCheckoutSessionQuery,
    useCompleteTestCheckoutSessionMutation,
} from "../../generated/graphql/types"
import { appName } from "../Brand/BrandMark"
import * as styles from "./Checkout.styles.css"
import { CheckoutLayout, useCheckoutClass } from "./CheckoutLayout"
import { safeReturnPath, sessionExtras } from "./checkoutReturn"
import { amountLabel } from "./money"
import { routes } from "../../Config/Router"

// This page's Google-hosted faces, requested only when it loads (index.html no
// longer links every family up front; see design-system theme/googleFonts.ts).
ensureGoogleFonts(["Fraunces", "Sora"])

/**
 * The sandbox's stand-in for Stripe's hosted checkout page
 * (PAYMENTS_MODE=local). Clearly labeled as a test — no real payment happens;
 * the Pay button completes the session via completeTestCheckoutSession, which
 * the backend refuses outside local mode. Deployed apps never route buyers
 * here: their sessions carry Stripe URLs. Copy comes from the session (the
 * product name and amount) and the project name — never from a sample shop.
 */
export default function TestCheckoutPage(): React.ReactElement {
    const [searchParams] = useSearchParams()
    const sessionId = searchParams.get("session") ?? ""
    const sessionQuery = useCheckoutSessionQuery({
        variables: { id: sessionId },
        skip: sessionId === "",
    })
    const isMissing = sessionId === "" || (sessionQuery.error !== undefined && !sessionQuery.loading)

    return (
        <CheckoutLayout page="test" status={isMissing ? "missing" : "pending"}>
            <TestCheckoutBody sessionId={sessionId} sessionQuery={sessionQuery} isMissing={isMissing} />
        </CheckoutLayout>
    )
}

function TestCheckoutBody(props: {
    sessionId: string
    sessionQuery: ReturnType<typeof useCheckoutSessionQuery>
    isMissing: boolean
}): React.ReactElement {
    const { sessionId, sessionQuery, isMissing } = props
    const navigate = useNavigate()
    const cls = useCheckoutClass()
    const [completeSession, completeState] = useCompleteTestCheckoutSessionMutation()
    const [error, setError] = useState<string>()

    const session = sessionQuery.data?.checkoutSession
    const isSubscription = sessionExtras(session).mode === "SUBSCRIPTION"

    const pay = async (): Promise<void> => {
        setError(undefined)
        try {
            await completeSession({ variables: { input: { sessionId } } })
            navigate(`${routes.checkoutSuccess.path}?session=${sessionId}`)
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Payment could not be completed.")
        }
    }

    // The cancelled page only needs the session when it can send the buyer back.
    const cancelPath =
        session !== undefined && safeReturnPath(sessionExtras(session).returnPath) !== null
            ? `${routes.checkoutCancelled.path}?session=${sessionId}`
            : routes.checkoutCancelled.path

    return (
        <>
            <p className={cls(styles.testBanner, styles.testBannerDirected)} data-checkout-test-banner="">
                Test checkout — no real payment. Deployed apps use Stripe&apos;s secure checkout page here.
            </p>
            {isMissing ? (
                <>
                    <h1 className={cls(styles.heading, styles.headingDirected)} data-checkout-title="">
                        Checkout not found
                    </h1>
                    <p className={cls(styles.subtext, styles.mutedDirected)} data-checkout-message="">
                        This checkout link is missing or expired. Head back to {appName} to start again.
                    </p>
                    <Link
                        className={cls(styles.backLink, styles.backLinkDirected)}
                        to={routes.home.path}
                        data-checkout-back=""
                    >
                        ← Back to {appName}
                    </Link>
                </>
            ) : (
                <>
                    <h1 className={cls(styles.heading, styles.headingDirected)} data-checkout-title="">
                        {isSubscription ? "Start your subscription" : "Complete your order"}
                    </h1>
                    <div className={cls(styles.summary, styles.summaryDirected)} data-checkout-summary="">
                        <div className={styles.summaryRow}>
                            <span className={cls(styles.summaryLabel, styles.mutedDirected)}>
                                {isSubscription ? "Plan" : "Item"}
                            </span>
                            <span className={styles.summaryValue} data-checkout-product="">
                                {session?.productName ?? "…"}
                            </span>
                        </div>
                        <div className={styles.summaryRow}>
                            <span className={cls(styles.summaryLabel, styles.mutedDirected)}>Total</span>
                            <span className={styles.summaryValue} data-checkout-amount="">
                                {session !== undefined ? amountLabel(session) : "…"}
                            </span>
                        </div>
                    </div>
                    <div className={styles.mockField}>
                        <span className={cls(styles.mockFieldLabel, styles.mutedDirected)}>Card number</span>
                        <span className={cls(styles.mockInput, styles.mockInputDirected)}>
                            4242 4242 4242 4242
                        </span>
                    </div>
                    <button
                        type="button"
                        className={cls(styles.payButton, styles.payButtonDirected)}
                        onClick={() => void pay()}
                        disabled={completeState.loading || session === undefined}
                        data-checkout-primary=""
                    >
                        {completeState.loading ? "Processing…" : "Pay (test)"}
                    </button>
                    {error !== undefined && <p className={styles.errorText}>{error}</p>}
                    <Link
                        className={cls(styles.backLink, styles.backLinkDirected)}
                        to={cancelPath}
                        data-checkout-back=""
                    >
                        Cancel and go back
                    </Link>
                </>
            )}
        </>
    )
}
