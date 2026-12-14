import { expect } from "chai"
import { StripeApiWrapper } from "../../src/DependencyWrappers/StripeWrapper/index.js"

type Reply = { status: number; body: unknown } | Error

/** Stubs global fetch with scripted replies keyed by "METHOD path-suffix"; restores afterwards. */
async function withStubbedFetch(
    replies: Record<string, Reply>,
    block: (calls: string[]) => Promise<void>,
): Promise<void> {
    const originalFetch = globalThis.fetch
    const originalKey = process.env.STRIPE_SECRET_KEY
    const calls: string[] = []
    // Placeholder built at run time; never a real key.
    process.env.STRIPE_SECRET_KEY = ["placeholder", "key", String(Date.now())].join("_")
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        const key = `${init?.method ?? "GET"} ${String(url).replace("https://api.stripe.com/v1", "")}`
        calls.push(key)
        const reply = replies[key]
        if (reply === undefined) {
            throw new Error(`unexpected request ${key}`)
        }
        if (reply instanceof Error) {
            throw reply
        }
        return new Response(JSON.stringify(reply.body), { status: reply.status })
    }) as typeof fetch
    try {
        await block(calls)
    } finally {
        globalThis.fetch = originalFetch
        if (originalKey === undefined) {
            delete process.env.STRIPE_SECRET_KEY
        } else {
            process.env.STRIPE_SECRET_KEY = originalKey
        }
    }
}

const refused = { status: 400, body: { error: { message: "Stripe can reword this at any time." } } }
const expirePath = "POST /checkout/sessions/cs_x/expire"
const getPath = "GET /checkout/sessions/cs_x"

describe("StripeApiWrapper.expireCheckoutSession", function () {
    it("open session: expires it", async function () {
        await withStubbedFetch(
            {
                [expirePath]: {
                    status: 200,
                    body: { id: "cs_x", status: "expired", payment_status: "unpaid" },
                },
            },
            async () => {
                const result = await new StripeApiWrapper().expireCheckoutSession!("cs_x")
                expect(result.outcome).to.equal("EXPIRED")
            },
        )
    })

    it("already expired: ALREADY_EXPIRED, decided from the session status", async function () {
        await withStubbedFetch(
            {
                [expirePath]: refused,
                [getPath]: { status: 200, body: { id: "cs_x", status: "expired", payment_status: "unpaid" } },
            },
            async () => {
                const result = await new StripeApiWrapper().expireCheckoutSession!("cs_x")
                expect(result.outcome).to.equal("ALREADY_EXPIRED")
            },
        )
    })

    it("complete and paid: PAID", async function () {
        await withStubbedFetch(
            {
                [expirePath]: refused,
                [getPath]: { status: 200, body: { id: "cs_x", status: "complete", payment_status: "paid" } },
            },
            async () => {
                const result = await new StripeApiWrapper().expireCheckoutSession!("cs_x")
                expect(result.outcome).to.equal("PAID")
            },
        )
    })

    it("still-open session whose expire failed: rethrows the original error", async function () {
        await withStubbedFetch(
            {
                [expirePath]: refused,
                [getPath]: { status: 200, body: { id: "cs_x", status: "open", payment_status: "unpaid" } },
            },
            async () => {
                let message = ""
                try {
                    await new StripeApiWrapper().expireCheckoutSession!("cs_x")
                } catch (error) {
                    message = (error as Error).message
                }
                expect(message).to.contain("Stripe can reword this at any time.")
            },
        )
    })

    it("network error: throws, never reports a state", async function () {
        await withStubbedFetch(
            { [expirePath]: new Error("socket hang up"), [getPath]: new Error("socket hang up") },
            async () => {
                let message = ""
                try {
                    await new StripeApiWrapper().expireCheckoutSession!("cs_x")
                } catch (error) {
                    message = (error as Error).message
                }
                expect(message).to.contain("socket hang up")
            },
        )
    })
})
