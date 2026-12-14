import { randomUUID } from "node:crypto"
import { expect } from "chai"
import { setStripeWrapperForTests } from "../../src/DependencyWrappers/StripeWrapper/index.js"
import { MAX_RETURN_PATH_LENGTH, paymentsService } from "../../src/Services/Payments/PaymentsService.js"
import { resetValidatedEnvForTests } from "../../src/Utils/Env.js"
import { asUser, executeGql, executeGqlAt, firstGqlError } from "../Utils/Gql/GqlUtils.js"
import { FakeStripeWrapper } from "../Utils/Helpers/FakeStripeWrapper.js"
import { addDefaults } from "../Utils/TestContext.js"

const createCheckoutSessionMutation = `
    mutation CreateCheckoutSession($input: CreateCheckoutSessionInput!) {
        createCheckoutSession(input: $input) { id checkoutUrl returnPath successMessage }
    }
`

const createSubscriptionCheckoutSessionMutation = `
    mutation CreateSubscriptionCheckoutSession($input: CreateSubscriptionCheckoutSessionInput!) {
        createSubscriptionCheckoutSession(input: $input) { id returnPath }
    }
`

const checkoutSessionQuery = `
    query CheckoutSession($id: Id!) {
        checkoutSession(id: $id) { id status returnPath successMessage }
    }
`

interface GqlSession {
    id: string
    status?: string
    checkoutUrl?: string
    returnPath: string | null
    successMessage?: string | null
}

function sessionInput(fields: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        input: {
            idempotencyKey: randomUUID(),
            fields: { origin: "http://localhost:5173", ...fields },
        },
    }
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
    }
}

describe("Checkout return path", function () {
    it("stores a valid returnPath and exposes it on the session", async function () {
        const created = await executeGqlAt<GqlSession>(
            this.apolloServer,
            createCheckoutSessionMutation,
            sessionInput({ returnPath: "/orders/thanks?from=checkout#top" }),
            "createCheckoutSession",
        )
        expect(created.returnPath).to.equal("/orders/thanks?from=checkout#top")

        const loaded = await executeGqlAt<GqlSession>(
            this.apolloServer,
            checkoutSessionQuery,
            { id: created.id },
            "checkoutSession",
        )
        expect(loaded.returnPath).to.equal("/orders/thanks?from=checkout#top")
    })

    it("leaves returnPath null when omitted or empty, and the test checkout URL unchanged", async function () {
        for (const fields of [{}, { returnPath: "" }, { returnPath: null }]) {
            const created = await executeGqlAt<GqlSession>(
                this.apolloServer,
                createCheckoutSessionMutation,
                sessionInput(fields),
                "createCheckoutSession",
            )
            expect(created.returnPath).to.equal(null)
            expect(created.checkoutUrl).to.equal(`http://localhost:5173/checkout/test?session=${created.id}`)
        }
    })

    const rejected: [string, string][] = [
        ["an absolute URL", "https://evil.example/phish"],
        ["a protocol-relative URL", "//evil.example/phish"],
        ["a javascript: URL", "javascript:alert(1)"],
        ["a relative path without a leading slash", "orders"],
        ["a backslash trick", "/\\evil.example"],
        ["whitespace", "/orders page"],
        ["a control character", "/orders\nSet-Cookie: x"],
        ["an over-long path", `/${"a".repeat(MAX_RETURN_PATH_LENGTH)}`],
    ]
    for (const [label, returnPath] of rejected) {
        it(`rejects ${label} with INVALID_ARGUMENT`, async function () {
            const response = await executeGql(
                this.apolloServer,
                createCheckoutSessionMutation,
                sessionInput({ returnPath }),
            )
            expect(firstGqlError(response).code).to.equal("INVALID_ARGUMENT")
        })
    }

    it("accepts a path exactly at the length cap", async function () {
        const returnPath = `/${"a".repeat(MAX_RETURN_PATH_LENGTH - 1)}`
        const created = await executeGqlAt<GqlSession>(
            this.apolloServer,
            createCheckoutSessionMutation,
            sessionInput({ returnPath }),
            "createCheckoutSession",
        )
        expect(created.returnPath).to.equal(returnPath)
    })

    it("stores and validates returnPath on subscription checkout too", async function () {
        await addDefaults(this, ["account", "user"])
        const principal = asUser(this.defaults.user!)
        const created = await executeGqlAt<GqlSession>(
            this.apolloServer,
            createSubscriptionCheckoutSessionMutation,
            sessionInput({ returnPath: "/app/welcome" }),
            "createSubscriptionCheckoutSession",
            principal,
        )
        expect(created.returnPath).to.equal("/app/welcome")

        const response = await executeGql(
            this.apolloServer,
            createSubscriptionCheckoutSessionMutation,
            sessionInput({ returnPath: "//evil.example" }),
            principal,
        )
        expect(firstGqlError(response).code).to.equal("INVALID_ARGUMENT")
    })

    it("routes Stripe's cancel URL through the session only when a return path is set", async function () {
        const fakeStripe = new FakeStripeWrapper()
        setStripeWrapperForTests(fakeStripe)
        try {
            await withPaymentsMode("stripe", async () => {
                const plain = await executeGqlAt<GqlSession>(
                    this.apolloServer,
                    createCheckoutSessionMutation,
                    sessionInput(),
                    "createCheckoutSession",
                )
                const withReturn = await executeGqlAt<GqlSession>(
                    this.apolloServer,
                    createCheckoutSessionMutation,
                    sessionInput({ returnPath: "/orders" }),
                    "createCheckoutSession",
                )
                const [plainRequest, returnRequest] = fakeStripe.createdRequests
                // Success always lands on the kernel page first: it verifies payment server-side.
                expect(plainRequest!.successUrl).to.equal(
                    `http://localhost:5173/checkout/success?session=${plain.id}`,
                )
                expect(plainRequest!.cancelUrl).to.equal("http://localhost:5173/checkout/cancelled")
                expect(returnRequest!.successUrl).to.equal(
                    `http://localhost:5173/checkout/success?session=${withReturn.id}`,
                )
                expect(returnRequest!.cancelUrl).to.equal(
                    `http://localhost:5173/checkout/cancelled?session=${withReturn.id}`,
                )
            })
        } finally {
            setStripeWrapperForTests(undefined)
        }
    })

    it("snapshots the product's successMessage onto the session", async function () {
        const session = await paymentsService.createCheckoutSession({
            idempotencyKey: randomUUID(),
            origin: "http://localhost:5173",
            product: {
                key: "return-path-test",
                name: "Team plan setup",
                priceMinorUnits: 1500,
                currency: "usd",
                successMessage: "Your workspace is ready.",
            },
        })
        const loaded = await executeGqlAt<GqlSession>(
            this.apolloServer,
            checkoutSessionQuery,
            { id: session.id },
            "checkoutSession",
        )
        expect(loaded.successMessage).to.equal("Your workspace is ready.")
    })
})
