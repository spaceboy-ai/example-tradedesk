import {
    GqlMarketOrder,
    GqlMarketQuote,
    GqlMarketTrade,
    GqlResolvers,
} from "../../../../generated/GraphqlResolverTypes.js"
import { MarketFill, MarketInstrument, MarketOrder } from "../../../Data/Market/Market.js"
import { liveService } from "../../../Services/Live/LiveService.js"
import { InstrumentQuote, MARKET_CANDLE_SECONDS, marketService } from "../../../Services/Market/index.js"
import { RpcError } from "../../../Utils/RpcError.js"
import { memberOnly, ownData, RootFieldAuthorization, workspaceShared } from "../../GraphqlAuthorization.js"
import { GraphqlRequestContext } from "../../GraphqlServer.js"

const MARKET_IS_APP_WIDE =
    "The simulated market (quotes, book, tape, news) is one market every signed-in trader sees alike; it holds no personal data (traders appear by display name only)."

function requireUserId(context: GraphqlRequestContext): string {
    const userId = context.principal?.userId
    if (userId === undefined) {
        throw new RpcError("UNAUTHENTICATED", "Sign in to trade.")
    }
    return userId
}

const dollars = (cents: number): number => Math.round(cents) / 100

/** A trader's name for the tape: their display name, never an email address. */
async function traderName(context: GraphqlRequestContext, userId: string | null): Promise<string | null> {
    if (userId === null) {
        return null
    }
    try {
        const user = await context.userDataloader.load(userId)
        const name = user.displayName.trim()
        if (name.length === 0) {
            return "Trader"
        }
        return name.includes("@") ? (name.split("@")[0] ?? "Trader") : name
    } catch {
        return "Trader"
    }
}

function toQuote(quote: InstrumentQuote): GqlMarketQuote {
    const row = quote.instrument
    const change = row.lastPriceCents - row.prevCloseCents
    return {
        id: row.id,
        symbol: row.symbol,
        name: row.name,
        sector: row.sector,
        lastPrice: dollars(row.lastPriceCents),
        prevClose: dollars(row.prevCloseCents),
        change: dollars(change),
        changePercent: Math.round((change / row.prevCloseCents) * 10000) / 100,
        bid: quote.bidCents === null ? undefined : dollars(quote.bidCents),
        ask: quote.askCents === null ? undefined : dollars(quote.askCents),
        dayHigh: dollars(row.dayHighCents),
        dayLow: dollars(row.dayLowCents),
        volume: row.volume,
        tickDirection: row.lastTickDirection,
    }
}

async function toTrades(
    context: GraphqlRequestContext,
    fills: MarketFill[],
    symbolById: Map<string, string>,
): Promise<GqlMarketTrade[]> {
    const userId = context.principal?.userId ?? null
    return await Promise.all(
        fills.map(async (fill) => {
            const mine = userId !== null && (fill.buyerUserId === userId || fill.sellerUserId === userId)
            return {
                id: fill.id,
                symbol: symbolById.get(fill.instrumentId) ?? "?",
                price: dollars(fill.priceCents),
                quantity: fill.quantity,
                aggressorSide: fill.aggressorSide,
                buyerName: (await traderName(context, fill.buyerUserId)) ?? undefined,
                sellerName: (await traderName(context, fill.sellerUserId)) ?? undefined,
                mine,
                mySide: !mine ? undefined : fill.buyerUserId === userId ? "BUY" : "SELL",
                time: fill.rowCreatedAt,
            }
        }),
    )
}

function toOrder(order: MarketOrder, symbolById: Map<string, string>): GqlMarketOrder {
    return {
        id: order.id,
        symbol: symbolById.get(order.instrumentId) ?? "?",
        side: order.side,
        orderType: order.orderType,
        limitPrice: order.limitPriceCents === null ? undefined : dollars(order.limitPriceCents),
        quantity: order.quantity,
        filledQuantity: order.filledQuantity,
        averageFillPrice:
            order.filledQuantity > 0 ? dollars(order.filledNotionalCents / order.filledQuantity) : undefined,
        status: order.status,
        createdTime: order.rowCreatedAt,
    }
}

async function symbolsFor(rows: { instrumentId: string }[]): Promise<Map<string, string>> {
    const instruments: Map<string, MarketInstrument> = await marketService.instrumentsByIds([
        ...new Set(rows.map((row) => row.instrumentId)),
    ])
    return new Map([...instruments.values()].map((row) => [row.id, row.symbol]))
}

/**
 * The quotes every desk shows, sent with the "market" change (docs/live.md:
 * app-wide, argument-free, run as a neutral caller), so watchlists move
 * without a round trip. Desks still refetch the book and tape.
 */
const LIVE_MARKET_QUOTES = `query LiveMarketQuotes {
    marketSnapshot {
        tick
        quotes { __typename id symbol lastPrice change changePercent bid ask dayHigh dayLow volume tickDirection }
    }
}`

/**
 * After an order or cancel commits: everyone's market changed, and the
 * blotters of the caller and of every trader on the other side of a fill.
 * Relay failures are logged by liveService, never thrown.
 */
async function publishMarketChange(
    context: GraphqlRequestContext,
    userIds: Iterable<string | null>,
): Promise<void> {
    const owners = new Set([...userIds].filter((id): id is string => id !== null))
    await Promise.all([
        liveService.publishQuery(context, { key: "market" }, LIVE_MARKET_QUOTES),
        ...[...owners].map((userId) => liveService.publish({ key: "orders", userId })),
    ])
}

export const marketResolvers: GqlResolvers = {
    Query: {
        marketSnapshot: async (_parent, _args, context) => {
            const snapshot = await marketService.snapshot()
            const symbolById = new Map(
                snapshot.quotes.map((quote) => [quote.instrument.id, quote.instrument.symbol]),
            )
            return {
                serverTime: snapshot.serverTime,
                tick: snapshot.tick,
                quotes: snapshot.quotes.map(toQuote),
                tape: await toTrades(context, snapshot.tape, symbolById),
                traderTape: await toTrades(context, snapshot.traderTape, symbolById),
                news: snapshot.news.map((item) => ({
                    id: item.id,
                    headline: item.headline,
                    symbol: item.symbol ?? undefined,
                    sentiment: item.sentiment,
                    time: item.rowCreatedAt,
                })),
            }
        },

        marketDepth: async (_parent, { symbol }, context) => {
            const depth = await marketService.depth({
                symbol,
                requestingUserId: context.principal?.userId ?? null,
            })
            const level = (row: {
                priceCents: number
                quantity: number
                orders: number
                mineQuantity: number
            }) => ({
                price: dollars(row.priceCents),
                quantity: row.quantity,
                orders: row.orders,
                mine: row.mineQuantity,
            })
            return {
                symbol: depth.instrument.symbol,
                name: depth.instrument.name,
                bids: depth.bids.map(level),
                asks: depth.asks.map(level),
                candles: depth.candles.map((candle) => ({
                    start: candle.bucketStart,
                    open: dollars(candle.openCents),
                    high: dollars(candle.highCents),
                    low: dollars(candle.lowCents),
                    close: dollars(candle.closeCents),
                    volume: candle.volume,
                })),
                candleSeconds: MARKET_CANDLE_SECONDS,
            }
        },

        myMarketOrders: async (_parent, { limit }, context) => {
            const orders = await marketService.listMyOrders({
                requestingUserId: requireUserId(context),
                limit: limit ?? 50,
            })
            const symbolById = await symbolsFor(orders)
            return orders.map((order) => toOrder(order, symbolById))
        },

        myMarketTrades: async (_parent, { limit }, context) => {
            const fills = await marketService.listMyFills({
                requestingUserId: requireUserId(context),
                limit: limit ?? 50,
            })
            return await toTrades(context, fills, await symbolsFor(fills))
        },

        myMarketPositions: async (_parent, _args, context) => {
            const positions = await marketService.listMyPositions({
                requestingUserId: requireUserId(context),
            })
            return positions.map((position) => ({
                symbol: position.instrument.symbol,
                quantity: position.quantity,
                averageCost: dollars(position.averageCostCents),
                lastPrice: dollars(position.instrument.lastPriceCents),
                realizedPnl: dollars(position.realizedPnlCents),
                unrealizedPnl: dollars(position.unrealizedPnlCents),
            }))
        },
    },

    Mutation: {
        placeMarketOrder: async (_parent, { input }, context) => {
            const result = await marketService.placeOrder({
                requestingUserId: requireUserId(context),
                idempotencyKey: input.idempotencyKey,
                symbol: input.symbol,
                side: input.side,
                orderType: input.orderType,
                quantity: input.quantity,
                limitPrice: input.limitPrice,
            })
            const symbolById = await symbolsFor([result.order])
            await publishMarketChange(context, [
                result.order.ownerUserId,
                ...result.fills.flatMap((fill) => [fill.buyerUserId, fill.sellerUserId]),
            ])
            return {
                order: toOrder(result.order, symbolById),
                fills: await toTrades(context, result.fills, symbolById),
            }
        },

        cancelMarketOrder: async (_parent, { input }, context) => {
            const order = await marketService.cancelOrder({
                requestingUserId: requireUserId(context),
                orderId: input.orderId,
            })
            await publishMarketChange(context, [order.ownerUserId])
            return toOrder(order, await symbolsFor([order]))
        },
    },
}

export const marketAuthorization: RootFieldAuthorization = {
    Query: {
        marketSnapshot: workspaceShared(MARKET_IS_APP_WIDE),
        marketDepth: workspaceShared(MARKET_IS_APP_WIDE),
        myMarketOrders: ownData(),
        myMarketTrades: ownData(),
        myMarketPositions: ownData(),
    },
    Mutation: {
        placeMarketOrder: ownData(),
        cancelMarketOrder: memberOnly("marketService.cancelOrder: the order's owner"),
    },
}
