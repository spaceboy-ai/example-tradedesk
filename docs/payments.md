# Payments

The payments kernel: one-off and subscription Stripe Checkout with a
simulated sandbox mode, a purchase ledger, a subscription state table, and
session-gated digital delivery. Selling domains own their product catalogs
and compose the kernel — the shop pack is the one-off exemplar, the saas
pack the subscription exemplar. One-off buyers are anonymous by design;
subscriptions always belong to an authenticated user.

## The shape of the kernel

| Piece                 | Where                                                         | What it is                                                                              |
| --------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Service               | `firebase/functions/src/Services/Payments/PaymentsService.ts` | Checkout sessions, verification, the ledgers, subscriptions, the delivery gate          |
| Product contract      | `Services/Payments/PaymentCatalog` (`PaymentProduct`)         | key, name, price in minor units, currency, kind (`one_time`/`subscription`), interval   |
| Stripe boundary       | `DependencyWrappers/StripeWrapper`                            | The only Stripe call site (no SDK; form-encoded REST)                                   |
| Data                  | `Data/Payments/{CheckoutSession,Purchase,Subscription}`       | `checkout_sessions`, the `purchases` ledger, the `subscriptions` state table            |
| GraphQL               | `Graphql/Core/Payments/Payments.gql`                          | `checkoutSession`, `completeTestCheckoutSession`, `purchases`, `mySubscription`, portal |
| HTTP surface          | `CloudFunctions/Payments.ts` (`payments__request__api`)       | `POST /webhook` (Stripe events), `GET /delivery` (session-gated files)                  |
| One-off exemplar      | `Services/Shop` + `Graphql/Core/Shop/Shop.gql`                | Catalog + `createCheckoutSession(productKey)` over the kernel                           |
| Subscription exemplar | `Services/Saas` + `Graphql/Core/Saas/Saas.gql`                | Plan catalog + `createSubscriptionCheckoutSession(productKey)` over the kernel          |

**Checkout flows are never hand-built.** A pack that sells something keeps a
server-side catalog of `PaymentProduct`s in its own domain and calls
`paymentsService.createCheckoutSession({ idempotencyKey, origin, product })`
(or `createSubscriptionCheckoutSession({ ..., userId })` for recurring
billing). The kernel owns sessions, modes, verification, webhooks, the
ledgers, subscription state, the Billing Portal, and delivery; the consumer
owns only what is being sold.

Optional per-call field on both create methods: `buyerEmail`. An app that
already knows the buyer's email passes it so they do not retype it: it is
validated as an email (`INVALID_ARGUMENT` otherwise) and sent to Stripe as
`customer_email`. Absent or empty means nothing changes. The local sandbox
validates it but does not store or show it.

Also optional on both create methods: `locale`, the language of Stripe's
hosted page (Stripe Checkout's own codes: `"fr"`, `"de"`, `"pt-BR"`,
`"es-419"`, `"auto"`, ... listed in `STRIPE_CHECKOUT_LOCALES`). Anything else
is `INVALID_ARGUMENT`; absent means Stripe's default (the buyer's browser
language).

Optional on `createCheckoutSession` only: `lineItems`, to itemise the
hosted page instead of showing one product line:

```ts
await paymentsService.createCheckoutSession({
    idempotencyKey,
    origin,
    product, // priceMinorUnits: 1500
    buyerEmail: order.email,
    locale: "fr",
    lineItems: [
        { name: "Santa video", amountMinorUnits: 1000 },
        { name: "Extra name", amountMinorUnits: 250, quantity: 2 },
    ],
})
```

The lines must add up to the product's `priceMinorUnits` (amount x
quantity; `quantity` defaults to 1), in the product's currency, at most 10
lines, each a non-empty name and a non-negative whole amount; otherwise
`INVALID_ARGUMENT`. They change only what the buyer sees: the session, the
`purchases` row, the receipt and idempotency still record the product and its
price. Discounts are not lines (no negative amounts): put the discounted
price on the product. Both fields are validated in the local sandbox and
otherwise ignored there.

To cancel an open session (e.g. the cart changed), call
`paymentsService.expireCheckout(sessionId)` with the kernel's session id
instead of calling Stripe directly. It returns `"EXPIRED"`, `"ALREADY_EXPIRED"`,
or `"PAID"`; the kernel asks Stripe for the session's status when the expire
call is refused, so "already complete/expired" never throws. On `"PAID"` the
buyer paid first: the row is refreshed and you must NOT open a replacement
checkout. A replacement checkout needs a **new idempotency key** (the row has
no expired status, so the old key returns the old session). The method does
no user scoping: a product exposing it must authorize the caller itself. It
needs a Stripe wrapper that implements `expireCheckoutSession` (optional on
the interface; a project's own test fake may lack it, and the call then
throws `FAILED_PRECONDITION`). LOCAL sandbox sessions have nothing to cancel
and return `"EXPIRED"`.

## The two modes

`PAYMENTS_MODE` (see `env.manifest.json`) selects the checkout backend:

- **`local`** — the simulated mode: sandbox, tests, and dev-posture deploys
  that don't have a Stripe account connected yet (the platform injects
  `DEPLOY_POSTURE=dev` there; production boot refuses `local`). Sessions
  are Postgres rows whose URL points at the in-app test checkout page
  (`/checkout/test`), which is clearly labeled and completes the session via
  `completeTestCheckoutSession`. No Stripe calls, no keys, no real money.
- **`stripe`** — the real mode. A real Stripe Checkout Session is created
  priced from the caller's server-side catalog, and the URL is Stripe's
  hosted payment page. The platform injects `STRIPE_SECRET_KEY` at deploy
  time from the account's connected Stripe integration when
  `repobot.deploy.json` declares the `PAYMENTS` capability; without a
  connected Stripe account a production deploy fails with instructions
  (dev deploys fall back to `local`), and checkout use without a key fails
  with an actionable `FAILED_PRECONDITION`.

**Real Stripe test checkout on development.** On Spaceboy a development
deploy runs `stripe` mode with a development-only Stripe test key:
`spaceboy integrations stripe connect --development` (the key on stdin or at
the hidden prompt; live keys are refused), then redeploy development. The
buyer then pays on Stripe's real hosted page with test cards, no real money.
That key is never used by production, which still needs its own live key.

## The flow

1. Your selling page reads products from your catalog (the kernel exemplar
   is the `shopProduct`/`shopProducts` queries over `ShopCatalog.ts`) and
   calls `createCheckoutSession` with the page's origin and a `productKey`; the backend resolves the
   product server-side and builds the success/cancel redirect URLs.
2. The buyer pays on the session's `checkoutUrl` (Stripe's page, or the test
   checkout locally).
3. Stripe redirects to `/checkout/success?session=<id>`. The success page
   runs the `checkoutSession` query, and the service verifies payment
   **server-side** — a `STRIPE` session is only reported `PAID` after
   retrieving it from Stripe and seeing `payment_status = "paid"`. The
   redirect alone is never trusted.
4. Independently, Stripe's `checkout.session.completed` webhook (when
   configured) marks the session `PAID` — so payment state converges even if
   the buyer never returns to the success page. On Spaceboy there is no
   webhook (see "The webhook"): the success page's server-side check in
   step 3 is what marks the session `PAID`.
5. With a `returnPath` on the session, the success page then sends the
   buyer to your own page (below); without one the kernel page is the end.

## Returning the buyer to your page

Pass `returnPath` in `CreateCheckoutSessionFields` or
`CreateSubscriptionCheckoutSessionFields` (`/subscribe?return=/app` passes
it through for the subscribe journey):

```graphql
createCheckoutSession(input: { idempotencyKey: $key, fields: {
    origin: $origin, productKey: "pro-report", returnPath: "/reports/thanks" } })
```

- **Validation (server, `parseReturnPath`)**: a same-origin path only —
  starts with a single `/`, no `//`, no backslash, whitespace or control
  characters, no scheme, at most 512 characters. Anything else is
  `INVALID_ARGUMENT`. Empty or omitted means none.
- **Storage**: `checkout_sessions.return_path`, exposed as
  `CheckoutSession.returnPath`.
- **Where the buyer lands**: Stripe (and the test checkout) still return to
  `/checkout/success?session=<id>`, which verifies payment server-side.
  Once the session is `PAID` it replaces itself with
  `<returnPath>?session=<id>` (query merged, `#fragment` kept); your page
  re-reads `checkoutSession(id)` to show its own confirmation. If the product
  has a download (`deliveryAvailable`) the success page stays so the buyer
  can take the file, with "Continue to <app>" linking on. While payment is
  still confirming, that link is offered instead of a redirect.
- **Cancel**: the cancel URL becomes `/checkout/cancelled?session=<id>`, and
  the cancelled page's primary action is "Back to <app>" → `returnPath`.
- No `returnPath`: `/checkout/test`, `/checkout/success` and
  `/checkout/cancelled` behave exactly as before (plain cancel URL, links to
  `/`).

## Checkout journey pages

`/checkout/test`, `/checkout/success`, `/checkout/cancelled` (and
`/subscribe`, `/billing/test`) live in `web/app/src/View/Shop/` and
`View/Billing/`, framed by `CheckoutLayout`.

- **Copy** comes from the session (`productName`, amount, `mode`) and the
  project name (`appName`: `repobot.project.json` `marketing.siteName`),
  never from a sample storefront. Set `successMessage` on a
  `PaymentProduct` in your catalog for the product's own confirmation
  sentence (snapshotted onto the session as `successMessage`); otherwise
  "Your payment for <name> is complete." / "Your <name> subscription is
  active."
- **Styling** follows the theme's `checkout` surface
  (`useSurfaceProps("checkout")`, see docs/design-system.md): ground, card
  outline/shadow/radius, display font for headings, accent + accent ink for
  the primary action. Without a `direction` in `repobot.theme.json` nothing
  is added. Restyle with `surfaces.checkout` before writing CSS.
- **Hooks** for your CSS and tests: `data-checkout-page`
  (`test|success|cancelled|subscribe|billing`) and `data-checkout-status`
  on the root (plus `data-direction="checkout"` with a direction);
  `data-checkout-card`, `-title`, `-message`, `-summary`, `-product`,
  `-amount`, `-primary` (the main action), `-back`, `-reference`,
  `-test-banner` on the parts.

## The purchase ledger

Every path to `PAID` on a one-off (PAYMENT) session writes one row to
`purchases` — exactly once, no matter
which observer saw payment first (the webhook, the success page's
verification, or the local test checkout; enforced by a unique constraint on
`checkout_session_id`). The row snapshots the product, so catalog edits never
rewrite order history. Stripe paths also record the buyer's email
(`purchases.buyer_email`; Stripe Checkout collects it) and the same
exactly-once write gates a **receipt email** through the mail kernel
(`docs/mail.md`) — one receipt per purchase, best-effort, never failing the
payment observation it rides on. LOCAL test checkouts have no buyer, so no
email and no receipt.

- Query it with `purchases` (operators only, `OPERATOR_EMAILS` — for owner dashboards; buyers see
  their own confirmation via the public `checkoutSession` query).
- SUBSCRIPTION sessions never write `purchases`; their exactly-once row goes
  to `subscriptions` instead (see Subscriptions below).
- The Stripe Dashboard remains the financial book of record: payments,
  receipts, refunds, and payouts all live there.

## Subscriptions

Recurring billing grows here in the kernel — a `mode: "subscription"`
session type plus the `subscriptions` state table — never per-pack.

- **The product contract**: a subscription is a `PaymentProduct` with
  `kind: "subscription"` and an `interval` (`"month"` or `"year"`). One-off
  products omit `kind` (it defaults to `one_time`) and are unaffected.
- **Checkout is never anonymous.** Unlike one-off checkout, recurring
  billing entitles an account:
  `paymentsService.createSubscriptionCheckoutSession({ idempotencyKey,
origin, product, userId })` requires the acting user, and the consumer's
  GraphQL mutation (`createSubscriptionCheckoutSession` in the saas domain)
  is authenticated — deliberately NOT in the public allowlist.
- **Activation is exactly-once.** Every path to PAID on a SUBSCRIPTION
  session writes one `subscriptions` row (status ACTIVE), enforced by a
  unique constraint on `checkout_session_id` — the same pattern as the
  purchases ledger, no matter which observer saw payment first (webhook,
  success-page verification, or the local test checkout). The row snapshots
  the product (key, name, amount, currency, interval). Stripe activations
  also send a `subscriptionStarted` receipt through the mail kernel,
  exactly once, best-effort.
- **Status follows Stripe.** `customer.subscription.updated`,
  `customer.subscription.deleted`, `invoice.paid`, and
  `invoice.payment_failed` move the row through
  ACTIVE / PAST_DUE / CANCELED. The success page's server-side verification
  also pulls the subscription's status and `current_period_end` at
  activation, so state converges without the webhook — but keeping deployed
  subscriptions current (dunning, cancellations from the portal) needs the
  webhook configured.
- **Entitlement checks always go through
  `paymentsService.hasActiveSubscription(userId, productKey)`.** Only
  ACTIVE entitles; PAST_DUE and CANCELED do not. Never query the table
  ad-hoc from another domain.
- **Reading state**: `mySubscription(productKey)` (authenticated) returns
  the caller's subscription or null; the settings page's Billing card is
  the exemplar surface.
- **Managing billing**: `createBillingPortalSession(origin)`
  (authenticated) returns a Stripe Billing Portal URL — Stripe owns payment
  methods, invoices, and cancellation there. In local mode it returns the
  in-app test billing page (`/billing/test`, clearly labeled like
  `/checkout/test`), which cancels the simulated subscription via
  `cancelTestSubscription` — a mutation that refuses outright when
  `PAYMENTS_MODE=stripe`, mirroring `completeTestCheckoutSession`.
- **The local lifecycle** needs no Stripe: subscription checkout returns
  the in-app test checkout URL, completing it activates a simulated ACTIVE
  subscription, and the test billing page cancels it.

## The webhook

`payments__request__api` `POST /webhook` handles `checkout.session.completed`
(one-off and subscription sessions), the subscription lifecycle events
(`customer.subscription.updated` / `customer.subscription.deleted` /
`invoice.paid` / `invoice.payment_failed`), and acknowledges everything
else. Every delivery is verified against `STRIPE_WEBHOOK_SECRET` (Stripe's
v1 signing scheme, implemented in `Services/Payments/StripeWebhook.ts`)
before any processing; without the secret the endpoint refuses.

**On Spaceboy no Stripe webhook secret is delivered to apps** (`STRIPE_`
names are reserved for the platform), so the endpoint stays dormant there
and payment state comes from the success page's server-side check (step 3
of "The flow"): send the buyer on with `returnPath` and re-read
`checkoutSession(id)` on your page. Do not build features that depend on the
webhook firing on a Spaceboy deploy.

The webhook is **optional for one-off sales**: server-side verification on
the success page already converges payment state. Configure it (Stripe
Dashboard → Webhooks → the deployed function URL) when the app must observe
payment without the buyer returning — fulfillment flows, digital delivery
notifications, membership activation — and whenever the app sells
subscriptions, so PAST_DUE/CANCELED transitions land without the user
visiting.

## Session-gated delivery

The "purchase unlocks content" primitive: `GET /delivery?session=<id>`
verifies the session is `PAID` server-side, then streams the product's
delivery file — the single file in
`firebase/functions/delivery/<productKey>/`. Adding a deliverable to a
product is dropping a file in that directory, not writing code; products
without a directory simply have no delivery (`CheckoutSession.deliveryAvailable`
is false and no link renders).

On the web, derive the endpoint with `derivePaymentsEndpoint` and build the
link with `buildDeliveryUrl` (both in `@base/core`); the kernel's success page
is the exemplar. Full-resolution files stay out of the public web bundle by
construction — they live with the functions package and are only ever
streamed through the paid-session check.

## Invariants — keep these

- **Prices live server-side** in the consumer's catalog
  (`Services/Shop/ShopCatalog.ts`, `Services/Saas/SaasPlanCatalog.ts`). The
  client sends a `productKey`, never an amount; changing the displayed price
  cannot change the charge.
- **The one-off checkout operations are public by design** (buyers are
  anonymous); they are declared `publicField(...)` in `paymentsAuthorization` /
  `shopAuthorization` (see `docs/authorization.md`). Anything added
  to the public checkout surface must stay safe without a principal. The
  `purchases` ledger query is `operatorOnly()`: it lists every buyer's email.
- **Subscription checkout is never anonymous.** Every subscription
  operation (`createSubscriptionCheckoutSession`, `mySubscription`,
  `createBillingPortalSession`, `cancelTestSubscription`) is authenticated
  and stays out of the public allowlist; the service requires the acting
  `userId`.
- **Test completion and test cancellation refuse outside local mode.**
  `completeTestCheckoutSession` and `cancelTestSubscription` throw
  `FAILED_PRECONDITION` when `PAYMENTS_MODE=stripe`, so a deployed session
  can never be faked to PAID and a deployed subscription can only be
  cancelled through Stripe's Billing Portal.
- **Return paths are same-origin paths only**, validated server-side before
  storage and re-checked by the pages; never accept a full URL.
- **Sessions snapshot the product** (key, name, amount, currency, interval, successMessage)
  so catalog edits never rewrite order history; purchases and subscriptions
  copy the snapshot again.
- **Entitlement checks always go through `hasActiveSubscription`.** Domains
  gate subscriber features on
  `paymentsService.hasActiveSubscription(userId, productKey)`, never on a
  redirect, a client claim, or ad-hoc table reads.
- **Webhook deliveries are never processed unverified.** Signature first,
  parsing second.
- **Delivery trusts only the database.** The gate re-verifies `PAID`
  server-side on every request; possession of the success URL alone unlocks
  nothing until payment settles.

## Growing a paid product

- **More products**: add entries to `ShopCatalog.ts` (or your own domain's
  catalog) and pass their keys through
  `CreateCheckoutSessionFields.productKey`; sessions and purchases already
  carry per-product snapshots.
- **A new selling domain** (e.g. a gallery, tips, bookings): mirror the shop
  shape — a catalog module, a thin service that resolves the product and
  delegates to `paymentsService`, and your own GraphQL create mutation.
  Do not fork session/webhook/ledger plumbing.
- **Digital delivery**: drop the file in
  `firebase/functions/delivery/<productKey>/` and render the success-page
  link when `deliveryAvailable` is true.
- **A new subscription plan or subscribing domain**: mirror the saas shape —
  a plan catalog of `kind: "subscription"` products
  (`Services/Saas/SaasPlanCatalog.ts`), a thin service delegating to
  `paymentsService.createSubscriptionCheckoutSession`, an authenticated
  mutation, and `hasActiveSubscription` for the entitlement gate. The
  subscribe journey (`/subscribe` → checkout → `/checkout/success`) and the
  settings Billing card already work for any registered plan.
- The checkout journey pages' copy needs no rewrite: it follows the
  product and project name. Give a product its own confirmation with
  `successMessage`, and send buyers back with `returnPath`.
