import { randomUUID } from "node:crypto"
import { expect } from "chai"
import { setStripeWrapperForTests } from "../../src/DependencyWrappers/StripeWrapper/index.js"
import { CheckoutLineItem, paymentsService } from "../../src/Services/Payments/index.js"
import { resetValidatedEnvForTests } from "../../src/Utils/Env.js"
import { FakeStripeWrapper } from "../Utils/Helpers/FakeStripeWrapper.js"

const product = {
    key: "locale-lines-product",
    name: "Santa video",
    priceMinorUnits: 1500,
    currency: "usd",
}

const subscriptionProduct = {
    key: "locale-lines-plan",
    name: "Locale plan",
    priceMinorUnits: 900,
    currency: "usd",
    kind: "subscription" as const,
    interval: "month" as const,
}

function request(fields: { locale?: string | null; lineItems?: CheckoutLineItem[] | null } = {}) {
    return { idempotencyKey: randomUUID(), origin: "http://localhost:5173", product, ...fields }
}

async function withPaymentsMode(mode: "local" | "stripe", block: () => Promise<void>): Promise<void> {
    const original = process.env.PAYMENTS_MODE
    process.env.PAYMENTS_MODE = mode
    resetValidatedEnvForTests()
    try {
        await block()
    } finally {
        if (original === undefined) {
            delete process.env.PAYMENTS_MODE
        } else {
            process.env.PAYMENTS_MODE = original
        }
        resetValidatedEnvForTests()
        setStripeWrapperForTests(undefined)
    }
}

async function statusOf(block: () => Promise<unknown>): Promise<string | undefined> {
    try {
        await block()
    } catch (error) {
        return (error as { status?: string }).status
    }
    return undefined
}

describe("Checkout locale and line items", function () {
    it("passes locale to Stripe, and omits it when absent or empty", async function () {
        const fake = new FakeStripeWrapper()
        setStripeWrapperForTests(fake)
        await withPaymentsMode("stripe", async () => {
            await paymentsService.createCheckoutSession(request({ locale: "pt-BR" }))
            await paymentsService.createCheckoutSession(request())
            await paymentsService.createCheckoutSession(request({ locale: " " }))
            await paymentsService.createSubscriptionCheckoutSession({
                idempotencyKey: randomUUID(),
                origin: "http://localhost:5173",
                product: subscriptionProduct,
                userId: "user-locale",
                locale: "fr",
            })
        })
        expect(fake.createdRequests[0].locale).to.equal("pt-BR")
        expect(fake.createdRequests[1]).to.not.have.property("locale")
        expect(fake.createdRequests[2]).to.not.have.property("locale")
        expect(fake.createdRequests[3].locale).to.equal("fr")
    })

    it("rejects a locale Stripe does not support with INVALID_ARGUMENT in both modes", async function () {
        for (const mode of ["local", "stripe"] as const) {
            setStripeWrapperForTests(new FakeStripeWrapper())
            await withPaymentsMode(mode, async () => {
                for (const locale of ["klingon", "pt-br", "en-US"]) {
                    const status = await statusOf(() =>
                        paymentsService.createCheckoutSession(request({ locale })),
                    )
                    expect(status, `${mode} ${locale}`).to.equal("INVALID_ARGUMENT")
                }
            })
        }
    })

    it("sends line items that add up to the price, and leaves the session row on the product", async function () {
        const fake = new FakeStripeWrapper()
        setStripeWrapperForTests(fake)
        await withPaymentsMode("stripe", async () => {
            const session = await paymentsService.createCheckoutSession(
                request({
                    lineItems: [
                        { name: "Santa video", amountMinorUnits: 1000 },
                        { name: "Extra name", amountMinorUnits: 250, quantity: 2 },
                    ],
                }),
            )
            expect(session.amountTotal).to.equal(1500)
            expect(session.productName).to.equal("Santa video")
            expect(session.productKey).to.equal("locale-lines-product")
        })
        const sent = fake.createdRequests[0]
        expect(sent.amountMinorUnits).to.equal(1500)
        expect(sent.lineItems).to.deep.equal([
            { name: "Santa video", unitAmountMinorUnits: 1000, quantity: 1 },
            { name: "Extra name", unitAmountMinorUnits: 250, quantity: 2 },
        ])
    })

    it("omits line items when absent or empty", async function () {
        const fake = new FakeStripeWrapper()
        setStripeWrapperForTests(fake)
        await withPaymentsMode("stripe", async () => {
            await paymentsService.createCheckoutSession(request())
            await paymentsService.createCheckoutSession(request({ lineItems: [] }))
        })
        expect(fake.createdRequests[0]).to.not.have.property("lineItems")
        expect(fake.createdRequests[1]).to.not.have.property("lineItems")
    })

    it("refuses line items that do not add up, are malformed, or are too many, in both modes", async function () {
        const tooMany = Array.from({ length: 11 }, (_, index) => ({
            name: `Line ${index}`,
            amountMinorUnits: index === 0 ? 1500 : 0,
        }))
        const invalid: CheckoutLineItem[][] = [
            [{ name: "Short", amountMinorUnits: 1400 }],
            [{ name: "Over", amountMinorUnits: 800, quantity: 2 }],
            [{ name: "", amountMinorUnits: 1500 }],
            [
                { name: "Fraction", amountMinorUnits: 1499.5 },
                { name: "Half", amountMinorUnits: 0.5 },
            ],
            [
                { name: "Negative", amountMinorUnits: 2000 },
                { name: "Discount", amountMinorUnits: -500 },
            ],
            [{ name: "Zero qty", amountMinorUnits: 1500, quantity: 0 }],
            tooMany,
        ]
        for (const mode of ["local", "stripe"] as const) {
            const fake = new FakeStripeWrapper()
            setStripeWrapperForTests(fake)
            await withPaymentsMode(mode, async () => {
                for (const lineItems of invalid) {
                    const status = await statusOf(() =>
                        paymentsService.createCheckoutSession(request({ lineItems })),
                    )
                    expect(status, `${mode} ${JSON.stringify(lineItems).slice(0, 80)}`).to.equal(
                        "INVALID_ARGUMENT",
                    )
                }
            })
            expect(fake.createdRequests, mode).to.have.length(0)
        }
    })

    it("local sandbox accepts both fields and keeps the test checkout unchanged", async function () {
        await withPaymentsMode("local", async () => {
            const session = await paymentsService.createCheckoutSession(
                request({
                    locale: "de",
                    lineItems: [
                        { name: "A", amountMinorUnits: 500 },
                        { name: "B", amountMinorUnits: 1000 },
                    ],
                }),
            )
            expect(session.checkoutUrl).to.equal(`http://localhost:5173/checkout/test?session=${session.id}`)
            expect(session.amountTotal).to.equal(1500)
            const paid = await paymentsService.completeTestCheckoutSession(session.id)
            expect(paid.status).to.equal("PAID")
        })
    })

    it("same idempotency key returns the same session whatever the lines", async function () {
        const fake = new FakeStripeWrapper()
        setStripeWrapperForTests(fake)
        await withPaymentsMode("stripe", async () => {
            const idempotencyKey = randomUUID()
            const first = await paymentsService.createCheckoutSession({
                ...request({ lineItems: [{ name: "A", amountMinorUnits: 1500 }] }),
                idempotencyKey,
            })
            const second = await paymentsService.createCheckoutSession({
                ...request({ locale: "fr" }),
                idempotencyKey,
            })
            expect(second.id).to.equal(first.id)
            expect(second.amountTotal).to.equal(1500)
        })
    })
})
