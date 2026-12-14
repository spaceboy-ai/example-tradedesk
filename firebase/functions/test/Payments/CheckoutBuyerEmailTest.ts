import { randomUUID } from "node:crypto"
import { expect } from "chai"
import { setStripeWrapperForTests } from "../../src/DependencyWrappers/StripeWrapper/index.js"
import { paymentsService } from "../../src/Services/Payments/index.js"
import { resetValidatedEnvForTests } from "../../src/Utils/Env.js"
import { FakeStripeWrapper } from "../Utils/Helpers/FakeStripeWrapper.js"

const product = {
    key: "buyer-email-product",
    name: "Buyer email product",
    priceMinorUnits: 1500,
    currency: "usd",
}

function request(fields: { buyerEmail?: string | null } = {}) {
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

describe("Checkout buyer email and expiry", function () {
    it("passes buyerEmail to Stripe as customerEmail, and omits it when absent", async function () {
        const fake = new FakeStripeWrapper()
        setStripeWrapperForTests(fake)
        await withPaymentsMode("stripe", async () => {
            await paymentsService.createCheckoutSession(request({ buyerEmail: " buyer@example.com " }))
            await paymentsService.createCheckoutSession(request())
            await paymentsService.createCheckoutSession(request({ buyerEmail: "" }))
        })
        expect(fake.createdRequests[0].customerEmail).to.equal("buyer@example.com")
        expect(fake.createdRequests[1]).to.not.have.property("customerEmail")
        expect(fake.createdRequests[2]).to.not.have.property("customerEmail")
    })

    it("rejects an invalid buyerEmail with INVALID_ARGUMENT in both modes", async function () {
        for (const mode of ["local", "stripe"] as const) {
            setStripeWrapperForTests(new FakeStripeWrapper())
            await withPaymentsMode(mode, async () => {
                let code: string | undefined
                try {
                    await paymentsService.createCheckoutSession(request({ buyerEmail: "not-an-email" }))
                } catch (error) {
                    code = (error as { status?: string }).status
                }
                expect(code, mode).to.equal("INVALID_ARGUMENT")
            })
        }
    })

    it("keeps the local test checkout URL unchanged and the email out of it", async function () {
        await withPaymentsMode("local", async () => {
            const session = await paymentsService.createCheckoutSession(
                request({ buyerEmail: "a@example.com" }),
            )
            expect(session.checkoutUrl).to.equal(`http://localhost:5173/checkout/test?session=${session.id}`)
        })
    })

    it("expireCheckout reports EXPIRED, ALREADY_EXPIRED and PAID (refreshing the row)", async function () {
        const fake = new FakeStripeWrapper()
        setStripeWrapperForTests(fake)
        await withPaymentsMode("stripe", async () => {
            const session = await paymentsService.createCheckoutSession(request())
            expect(await paymentsService.expireCheckout(session.id)).to.equal("EXPIRED")
            expect(fake.expiredSessionIds).to.deep.equal([session.stripeSessionId])
            fake.expireOutcome = "ALREADY_EXPIRED"
            expect(await paymentsService.expireCheckout(session.id)).to.equal("ALREADY_EXPIRED")
            fake.expireOutcome = "PAID"
            fake.paymentStatus = "paid"
            expect(await paymentsService.expireCheckout(session.id)).to.equal("PAID")
            expect((await paymentsService.getCheckoutSession(session.id)).status).to.equal("PAID")
        })
    })

    it("expireCheckout needs a wrapper that implements it", async function () {
        const fake = new FakeStripeWrapper()
        Object.defineProperty(fake, "expireCheckoutSession", { value: undefined })
        setStripeWrapperForTests(fake)
        await withPaymentsMode("stripe", async () => {
            const session = await paymentsService.createCheckoutSession(request())
            let status: string | undefined
            try {
                await paymentsService.expireCheckout(session.id)
            } catch (error) {
                status = (error as { status?: string }).status
            }
            expect(status).to.equal("FAILED_PRECONDITION")
        })
    })

    it("expireCheckout is a sandbox no-cancel for local sessions and PAID once paid", async function () {
        await withPaymentsMode("local", async () => {
            const session = await paymentsService.createCheckoutSession(request())
            expect(await paymentsService.expireCheckout(session.id)).to.equal("EXPIRED")
            await paymentsService.completeTestCheckoutSession(session.id)
            expect(await paymentsService.expireCheckout(session.id)).to.equal("PAID")
        })
    })
})
