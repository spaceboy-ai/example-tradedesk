/**
 * The payments kernel's boundary with Stripe. Only the endpoints the kernel
 * needs are wrapped (create/retrieve a hosted Checkout Session, retrieve a
 * subscription, create a Billing Portal session), called over Stripe's
 * form-encoded REST API directly so the kernel carries no Stripe SDK
 * dependency.
 */

export interface CreateStripeCheckoutSessionRequest {
    /** Product name shown on Stripe's hosted checkout page. */
    productName: string
    /** Amount in the currency's minor units (cents for USD). */
    amountMinorUnits: number
    /** Lowercase ISO currency code, e.g. "usd". */
    currency: string
    /** Where Stripe sends the buyer after paying. */
    successUrl: string
    /** Where Stripe sends the buyer if they back out. */
    cancelUrl: string
    /** "payment" (the default) or "subscription" for recurring billing. */
    mode?: "payment" | "subscription"
    /** Recurring billing period; required when mode is "subscription". */
    recurringInterval?: "month" | "year"
    /** Prefills the buyer's email on Stripe's hosted page (`customer_email`). */
    customerEmail?: string
    /** Stripe Checkout `locale` (e.g. "fr", "pt-BR"); omitted means Stripe's "auto". */
    locale?: string
    /**
     * Replaces the single product line with these lines (payment mode only),
     * all in `currency`. Their total equals `amountMinorUnits`; the caller
     * (PaymentsService) enforces that before calling Stripe.
     */
    lineItems?: StripeCheckoutLineItem[]
}

export interface StripeCheckoutLineItem {
    /** Line name shown on Stripe's hosted checkout page. */
    name: string
    /** Unit amount in the currency's minor units. */
    unitAmountMinorUnits: number
    /** Positive integer quantity. */
    quantity: number
}

export interface ExpireStripeCheckoutSessionResult {
    /** EXPIRED: this call expired it. ALREADY_EXPIRED: it was expired before. PAID: it was already completed and paid. */
    outcome: "EXPIRED" | "ALREADY_EXPIRED" | "PAID"
}

export interface StripeCheckoutSession {
    /** Stripe's session id, "cs_...". */
    id: string
    /** The hosted checkout page URL; null once the session is complete. */
    url: string | null
    /** "paid" once payment has settled. */
    paymentStatus: string
    /** The buyer's email as collected by Stripe Checkout; null until known. */
    customerEmail: string | null
    /** The subscription created by a mode=subscription session ("sub_..."); null otherwise. */
    subscriptionId: string | null
    /** Stripe's customer ("cus_..."); null until Stripe creates one. */
    customerId: string | null
}

export interface StripeSubscription {
    /** Stripe's subscription id, "sub_...". */
    id: string
    /** Stripe's status: "active", "past_due", "canceled", ... */
    status: string
    /** End of the current billing period (unix seconds); null when Stripe omits it. */
    currentPeriodEndEpochSeconds: number | null
    /** The owning Stripe customer ("cus_..."). */
    customerId: string | null
}

export interface CreateStripeBillingPortalSessionRequest {
    /** The Stripe customer ("cus_...") the portal manages. */
    customerId: string
    /** Where the portal's "back" link returns the user. */
    returnUrl: string
}

export interface StripeBillingPortalSession {
    /** The hosted Billing Portal URL to send the user to. */
    url: string
}

export interface StripeWrapper {
    createCheckoutSession(request: CreateStripeCheckoutSessionRequest): Promise<StripeCheckoutSession>
    retrieveCheckoutSession(sessionId: string): Promise<StripeCheckoutSession>
    /**
     * Expires an open session. Optional so projects whose own test fake
     * predates it keep compiling; PaymentsService.expireCheckout throws
     * FAILED_PRECONDITION when a wrapper lacks it.
     */
    expireCheckoutSession?(sessionId: string): Promise<ExpireStripeCheckoutSessionResult>
    retrieveSubscription(subscriptionId: string): Promise<StripeSubscription>
    createBillingPortalSession(
        request: CreateStripeBillingPortalSessionRequest,
    ): Promise<StripeBillingPortalSession>
}
