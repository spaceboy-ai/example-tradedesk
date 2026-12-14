import { expect } from "chai"
import { GqlMarketDepth, GqlMarketSnapshot, GqlUser } from "../../generated/GraphqlResolverTypes.js"
import { accountService } from "../../src/Services/Identity/AccountService.js"
import { userService } from "../../src/Services/Identity/UserService.js"
import { matchIncoming, RestingOrder } from "../../src/Services/Market/MarketEngine.js"
import { marketService } from "../../src/Services/Market/index.js"
import { newIdempotencyKey, randomEmail } from "../Utils/Factories/RandomValues.js"
import { asUser, executeGql, executeGqlAt, firstGqlError } from "../Utils/Gql/GqlUtils.js"

type Person = Pick<GqlUser, "id" | "email">

interface PlaceResult {
    order: { id: string; status: string; filledQuantity: number; averageFillPrice: number | null }
    fills: { price: number; quantity: number; buyerName: string | null; sellerName: string | null }[]
}

async function signUp(displayName: string): Promise<Person> {
    const account = await accountService.createAccount({
        idempotencyKey: newIdempotencyKey(),
        fields: { name: `${displayName}'s desk` },
    })
    return await userService.createUser({
        idempotencyKey: newIdempotencyKey(),
        fields: { accountId: account.id, email: randomEmail(), displayName },
    })
}

const snapshotQuery = `query {
    marketSnapshot {
        tick
        quotes { symbol lastPrice bid ask }
        traderTape { symbol price quantity buyerName sellerName mine mySide }
    }
}`
const depthQuery = `query($symbol: String!) {
    marketDepth(symbol: $symbol) { symbol bids { price quantity mine } asks { price quantity } candles { close } }
}`
const placeMutation = `mutation($input: PlaceMarketOrderInput!) {
    placeMarketOrder(input: $input) {
        order { id status filledQuantity averageFillPrice }
        fills { price quantity buyerName sellerName }
    }
}`

describe("Market", function () {
    it("matches a trader's order against another trader's resting order, on everyone's tape", async function () {
        const ava = await signUp("Ava")
        const ben = await signUp("Ben")

        const first = await executeGqlAt<GqlMarketSnapshot>(
            this.apolloServer,
            snapshotQuery,
            {},
            "marketSnapshot",
            asUser(ava),
        )
        expect(first.quotes).to.have.length(20)
        const quote = first.quotes.find((row) => row.symbol === "AUR7")!
        expect(quote.bid).to.be.a("number")
        expect(quote.ask).to.be.greaterThan(quote.bid!)

        const depth = await executeGqlAt<GqlMarketDepth>(
            this.apolloServer,
            depthQuery,
            { symbol: "AUR7" },
            "marketDepth",
            asUser(ava),
        )
        expect(depth.bids.length).to.be.greaterThan(3)
        expect(depth.candles.length).to.be.greaterThan(50)

        // Ava improves the bid by a cent: it rests inside the spread.
        const bidPrice = Math.round((quote.bid! + 0.01) * 100) / 100
        const resting = await executeGqlAt<PlaceResult>(
            this.apolloServer,
            placeMutation,
            {
                input: {
                    idempotencyKey: newIdempotencyKey(),
                    symbol: "AUR7",
                    side: "BUY",
                    orderType: "LIMIT",
                    quantity: 100,
                    limitPrice: bidPrice,
                },
            },
            "placeMarketOrder",
            asUser(ava),
        )
        expect(resting.order.status).to.equal("OPEN")
        expect(resting.fills).to.have.length(0)

        // Ben sells at market: he hits Ava's bid first (best price).
        const sold = await executeGqlAt<PlaceResult>(
            this.apolloServer,
            placeMutation,
            {
                input: {
                    idempotencyKey: newIdempotencyKey(),
                    symbol: "AUR7",
                    side: "SELL",
                    orderType: "MARKET",
                    quantity: 100,
                },
            },
            "placeMarketOrder",
            asUser(ben),
        )
        expect(sold.order.status).to.equal("FILLED")
        expect(sold.fills).to.have.length(1)
        expect(sold.fills[0].price).to.equal(bidPrice)
        expect(sold.fills[0].buyerName).to.equal("Ava")
        expect(sold.fills[0].sellerName).to.equal("Ben")

        const seenByAva = await executeGqlAt<GqlMarketSnapshot>(
            this.apolloServer,
            snapshotQuery,
            {},
            "marketSnapshot",
            asUser(ava),
        )
        const print = seenByAva.traderTape.find((trade) => trade.symbol === "AUR7")!
        expect(print.mine).to.equal(true)
        expect(print.mySide).to.equal("BUY")
        expect(print.sellerName).to.equal("Ben")
        expect(JSON.stringify(seenByAva)).to.not.include("@")
    })

    it("fills a marketable order against the simulated liquidity and refuses bad orders", async function () {
        const ava = await signUp("Ava")
        await executeGqlAt<GqlMarketSnapshot>(
            this.apolloServer,
            snapshotQuery,
            {},
            "marketSnapshot",
            asUser(ava),
        )
        const bought = await executeGqlAt<PlaceResult>(
            this.apolloServer,
            placeMutation,
            {
                input: {
                    idempotencyKey: newIdempotencyKey(),
                    symbol: "VEL3",
                    side: "BUY",
                    orderType: "MARKET",
                    quantity: 300,
                },
            },
            "placeMarketOrder",
            asUser(ava),
        )
        expect(bought.order.filledQuantity).to.equal(300)
        expect(bought.fills.every((fill) => fill.sellerName === null)).to.equal(true)

        const refused = await executeGql(
            this.apolloServer,
            placeMutation,
            {
                input: {
                    idempotencyKey: newIdempotencyKey(),
                    symbol: "VEL3",
                    side: "BUY",
                    orderType: "LIMIT",
                    quantity: 10,
                },
            },
            asUser(ava),
        )
        expect(firstGqlError(refused).code).to.equal("INVALID_ARGUMENT")

        // Anonymous callers are refused by the execution gate before any resolver runs.
        let anonymousRefused = false
        try {
            const anonymous = await executeGql(this.apolloServer, snapshotQuery, {}, null)
            anonymousRefused = firstGqlError(anonymous).code === "UNAUTHENTICATED"
        } catch (error) {
            anonymousRefused =
                (error as { extensions?: { code?: string } }).extensions?.code === "UNAUTHENTICATED"
        }
        expect(anonymousRefused).to.equal(true)
    })

    it("the simulated liquidity joins a trader's bid instead of stepping ahead of it", async function () {
        const ava = await signUp("Ava")
        const ben = await signUp("Ben")
        const first = await executeGqlAt<GqlMarketSnapshot>(
            this.apolloServer,
            snapshotQuery,
            {},
            "marketSnapshot",
            asUser(ava),
        )
        const quote = first.quotes.find((row) => row.symbol === "AUR7")!
        const bidPrice = Math.round((quote.bid! + 0.01) * 100) / 100
        await executeGqlAt<PlaceResult>(
            this.apolloServer,
            placeMutation,
            {
                input: {
                    idempotencyKey: newIdempotencyKey(),
                    symbol: "AUR7",
                    side: "BUY",
                    orderType: "LIMIT",
                    quantity: 100,
                    limitPrice: bidPrice,
                },
            },
            "placeMarketOrder",
            asUser(ava),
        )
        // Two calm steps of the simulation (no random moves, no simulated prints).
        const calm = (): number => 0.9999999
        await marketService.advanceMarket(new Date(Date.now() + 1500), calm)
        await marketService.advanceMarket(new Date(Date.now() + 3000), calm)
        const sold = await executeGqlAt<PlaceResult>(
            this.apolloServer,
            placeMutation,
            {
                input: {
                    idempotencyKey: newIdempotencyKey(),
                    symbol: "AUR7",
                    side: "SELL",
                    orderType: "MARKET",
                    quantity: 100,
                },
            },
            "placeMarketOrder",
            asUser(ben),
        )
        expect(sold.fills[0].buyerName).to.equal("Ava")
        expect(sold.fills[0].price).to.equal(bidPrice)
    })

    it("only the owner can cancel an order", async function () {
        const ava = await signUp("Ava")
        const ben = await signUp("Ben")
        await executeGqlAt<GqlMarketSnapshot>(
            this.apolloServer,
            snapshotQuery,
            {},
            "marketSnapshot",
            asUser(ava),
        )
        const resting = await executeGqlAt<PlaceResult>(
            this.apolloServer,
            placeMutation,
            {
                input: {
                    idempotencyKey: newIdempotencyKey(),
                    symbol: "QSM1",
                    side: "BUY",
                    orderType: "LIMIT",
                    quantity: 50,
                    limitPrice: 1,
                },
            },
            "placeMarketOrder",
            asUser(ava),
        )
        const cancel = `mutation($input: CancelMarketOrderInput!) { cancelMarketOrder(input: $input) { status } }`
        const refused = await executeGql(
            this.apolloServer,
            cancel,
            { input: { orderId: resting.order.id } },
            asUser(ben),
        )
        expect(firstGqlError(refused).code).to.equal("NOT_FOUND")
        const cancelled = await executeGqlAt<{ status: string }>(
            this.apolloServer,
            cancel,
            { input: { orderId: resting.order.id } },
            "cancelMarketOrder",
            asUser(ava),
        )
        expect(cancelled.status).to.equal("CANCELLED")
    })
})

describe("Market engine", function () {
    const resting: RestingOrder[] = [
        { id: "a1", ownerUserId: null, side: "SELL", limitPriceCents: 101, remaining: 100, sequence: 2 },
        { id: "a2", ownerUserId: "user_x", side: "SELL", limitPriceCents: 100, remaining: 50, sequence: 3 },
        { id: "a3", ownerUserId: null, side: "SELL", limitPriceCents: 100, remaining: 50, sequence: 1 },
    ]

    it("fills best price first, then earliest, at the resting price", function () {
        const result = matchIncoming(
            {
                id: "b",
                ownerUserId: "user_y",
                side: "BUY",
                orderType: "LIMIT",
                limitPriceCents: 101,
                quantity: 120,
            },
            resting,
        )
        expect(
            result.fills.map((fill) => [fill.restingOrderId, fill.quantity, fill.priceCents]),
        ).to.deep.equal([
            ["a3", 50, 100],
            ["a2", 50, 100],
            ["a1", 20, 101],
        ])
        expect(result.remaining).to.equal(0)
    })

    it("never trades a trader with themselves and respects the limit", function () {
        const result = matchIncoming(
            {
                id: "b",
                ownerUserId: "user_x",
                side: "BUY",
                orderType: "LIMIT",
                limitPriceCents: 100,
                quantity: 120,
            },
            resting,
        )
        expect(result.fills.map((fill) => fill.restingOrderId)).to.deep.equal(["a3"])
        expect(result.remaining).to.equal(70)
    })
})
