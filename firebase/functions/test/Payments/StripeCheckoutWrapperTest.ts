import { expect } from "chai"
import {
    CreateStripeCheckoutSessionRequest,
    StripeApiWrapper,
} from "../../src/DependencyWrappers/StripeWrapper/index.js"

/** Stubs global fetch, captures the form body of POST /checkout/sessions, restores afterwards. */
async function sentBody(request: CreateStripeCheckoutSessionRequest): Promise<URLSearchParams> {
    const originalFetch = globalThis.fetch
    const originalKey = process.env.STRIPE_SECRET_KEY
    let body: URLSearchParams | undefined
    // Placeholder built at run time; never a real key.
    process.env.STRIPE_SECRET_KEY = ["placeholder", "key", String(Date.now())].join("_")
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        expect(String(url)).to.equal("https://api.stripe.com/v1/checkout/sessions")
        body = init?.body as URLSearchParams
        return new Response(
            JSON.stringify({
                id: "cs_x",
                url: "https://checkout.stripe.com/c/pay/cs_x",
                payment_status: "unpaid",
            }),
            { status: 200 },
        )
    }) as typeof fetch
    try {
        await new StripeApiWrapper().createCheckoutSession(request)
    } finally {
        globalThis.fetch = originalFetch
        if (originalKey === undefined) {
            delete process.env.STRIPE_SECRET_KEY
        } else {
            process.env.STRIPE_SECRET_KEY = originalKey
        }
    }
    return body!
}

const base: CreateStripeCheckoutSessionRequest = {
    productName: "Santa video",
    amountMinorUnits: 1500,
    currency: "usd",
    successUrl: "https://app.example/checkout/success?session=s1",
    cancelUrl: "https://app.example/checkout/cancelled",
}

describe("StripeApiWrapper.createCheckoutSession form body", function () {
    it("without new fields: one product line, no locale, no customer_email", async function () {
        const body = await sentBody(base)
        expect(Object.fromEntries(body)).to.deep.equal({
            mode: "payment",
            success_url: base.successUrl,
            cancel_url: base.cancelUrl,
            "line_items[0][quantity]": "1",
            "line_items[0][price_data][currency]": "usd",
            "line_items[0][price_data][unit_amount]": "1500",
            "line_items[0][price_data][product_data][name]": "Santa video",
        })
    })

    it("sends customer_email and locale when given", async function () {
        const body = await sentBody({ ...base, customerEmail: "buyer@example.com", locale: "fr" })
        expect(body.get("customer_email")).to.equal("buyer@example.com")
        expect(body.get("locale")).to.equal("fr")
    })

    it("sends each line item in the session currency", async function () {
        const body = await sentBody({
            ...base,
            lineItems: [
                { name: "Santa video", unitAmountMinorUnits: 1000, quantity: 1 },
                { name: "Extra name", unitAmountMinorUnits: 250, quantity: 2 },
            ],
        })
        expect(body.get("line_items[0][price_data][product_data][name]")).to.equal("Santa video")
        expect(body.get("line_items[0][price_data][unit_amount]")).to.equal("1000")
        expect(body.get("line_items[1][price_data][product_data][name]")).to.equal("Extra name")
        expect(body.get("line_items[1][price_data][unit_amount]")).to.equal("250")
        expect(body.get("line_items[1][quantity]")).to.equal("2")
        expect(body.get("line_items[1][price_data][currency]")).to.equal("usd")
        expect(body.has("line_items[2][quantity]")).to.equal(false)
    })

    it("subscription mode refuses more than one line", async function () {
        let status: string | undefined
        try {
            await sentBody({
                ...base,
                mode: "subscription",
                recurringInterval: "month",
                lineItems: [
                    { name: "A", unitAmountMinorUnits: 750, quantity: 1 },
                    { name: "B", unitAmountMinorUnits: 750, quantity: 1 },
                ],
            })
        } catch (error) {
            status = (error as { status?: string }).status
        }
        expect(status).to.equal("INVALID_ARGUMENT")
    })
})
