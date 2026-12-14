import { MarketOrderType, MarketSide } from "../../Data/Market/Market.js"

// The matching engine: pure functions over an in-memory book, so the rules
// (price-time priority, self-trade prevention, fills at the resting price)
// are testable without a database. MarketService loads the book, calls these
// and persists the result inside the market lock.

export interface RestingOrder {
    id: string
    ownerUserId: string | null
    side: MarketSide
    limitPriceCents: number
    remaining: number
    /** Arrival order; lower is earlier (time priority). */
    sequence: number
}

export interface IncomingOrder {
    id: string
    ownerUserId: string | null
    side: MarketSide
    orderType: MarketOrderType
    /** Required for LIMIT; ignored for MARKET. */
    limitPriceCents: number | null
    quantity: number
}

export interface EngineFill {
    priceCents: number
    quantity: number
    aggressorSide: MarketSide
    buyOrderId: string
    sellOrderId: string
    buyerUserId: string | null
    sellerUserId: string | null
    restingOrderId: string
}

export interface MatchResult {
    fills: EngineFill[]
    /** Quantity of the incoming order left unfilled. */
    remaining: number
    /** Remaining quantity of every resting order this match touched, by id. */
    touched: Map<string, number>
}

function crosses(incoming: IncomingOrder, resting: RestingOrder): boolean {
    if (incoming.orderType === "MARKET" || incoming.limitPriceCents === null) {
        return true
    }
    return incoming.side === "BUY"
        ? resting.limitPriceCents <= incoming.limitPriceCents
        : resting.limitPriceCents >= incoming.limitPriceCents
}

/** Best price first, then earliest. */
export function sortOpposite(side: MarketSide, orders: RestingOrder[]): RestingOrder[] {
    return [...orders].sort((a, b) =>
        a.limitPriceCents === b.limitPriceCents
            ? a.sequence - b.sequence
            : side === "SELL"
              ? a.limitPriceCents - b.limitPriceCents
              : b.limitPriceCents - a.limitPriceCents,
    )
}

/**
 * Matches an incoming order against resting orders on the other side. Fills
 * trade at the resting order's price. A trader's order never trades with
 * their own resting order (it skips it). The resting list is not mutated.
 */
export function matchIncoming(incoming: IncomingOrder, resting: RestingOrder[]): MatchResult {
    const oppositeSide: MarketSide = incoming.side === "BUY" ? "SELL" : "BUY"
    const book = sortOpposite(
        oppositeSide,
        resting.filter((order) => order.side === oppositeSide && order.remaining > 0),
    )
    const fills: EngineFill[] = []
    const touched = new Map<string, number>()
    let remaining = incoming.quantity
    for (const order of book) {
        if (remaining === 0 || !crosses(incoming, order)) {
            break
        }
        if (incoming.ownerUserId !== null && order.ownerUserId === incoming.ownerUserId) {
            continue
        }
        const quantity = Math.min(remaining, order.remaining)
        remaining -= quantity
        touched.set(order.id, order.remaining - quantity)
        const incomingIsBuy = incoming.side === "BUY"
        fills.push({
            priceCents: order.limitPriceCents,
            quantity,
            aggressorSide: incoming.side,
            buyOrderId: incomingIsBuy ? incoming.id : order.id,
            sellOrderId: incomingIsBuy ? order.id : incoming.id,
            buyerUserId: incomingIsBuy ? incoming.ownerUserId : order.ownerUserId,
            sellerUserId: incomingIsBuy ? order.ownerUserId : incoming.ownerUserId,
            restingOrderId: order.id,
        })
    }
    return { fills, remaining, touched }
}

/** A standard normal sample (Box-Muller). */
export function randomNormal(random: () => number = Math.random): number {
    const u = Math.max(random(), 1e-12)
    const v = random()
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

/** The quoting increment for a price: about 3 basis points, at least one cent. */
export function priceStepCents(fairValueCents: number): number {
    return Math.max(1, Math.round(fairValueCents * 0.0003))
}

export interface LadderLevel {
    side: MarketSide
    priceCents: number
    quantity: number
}

/** The simulated liquidity provider's quotes: LEVELS each side around fair value. */
export function buildLadder(
    fairValueCents: number,
    levels: number,
    random: () => number = Math.random,
): LadderLevel[] {
    const step = priceStepCents(fairValueCents)
    const bestBid = Math.floor(fairValueCents - step / 2)
    const bestAsk = Math.max(bestBid + 1, Math.ceil(fairValueCents + step / 2))
    const ladder: LadderLevel[] = []
    for (let level = 0; level < levels; level++) {
        const depthScale = 1 + level * 0.6
        ladder.push({
            side: "BUY",
            priceCents: Math.max(1, bestBid - level * step),
            quantity: lotSize(random, depthScale),
        })
        ladder.push({
            side: "SELL",
            priceCents: bestAsk + level * step,
            quantity: lotSize(random, depthScale),
        })
    }
    return ladder
}

/** A round-lot size, larger deeper in the book. */
export function lotSize(random: () => number, scale = 1): number {
    return Math.max(100, Math.round(((random() * 1400 + 200) * scale) / 100) * 100)
}
