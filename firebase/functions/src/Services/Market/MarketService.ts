import { and, asc, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm"
import { newRowIdForTable } from "../../Data/BaseTable.js"
import { idempotencyKeysTable } from "../../Data/IdempotencyKeys.js"
import {
    MarketCandle,
    marketCandlesTable,
    marketClockTable,
    MarketFill,
    marketFillsTable,
    MarketInstrument,
    marketInstrumentsTable,
    MarketNews,
    marketNewsTable,
    MarketOrder,
    marketOrdersTable,
    MarketOrderType,
    MarketSide,
    NewMarketFill,
    NewMarketOrder,
} from "../../Data/Market/Market.js"
import {
    aggregatePositions,
    bestQuotes,
    bookLevels,
    BookLevelRow,
    CandleDelta,
    lockMarket,
    marketDb,
    pruneHistory,
    tryLockMarket,
    upsertCandles,
} from "../../Data/MarketDatabase.js"
import { DatabaseOrTransaction } from "../../Data/Utils/DrizzleUtils.js"
import { RpcError } from "../../Utils/RpcError.js"
import {
    buildLadder,
    EngineFill,
    matchIncoming,
    priceStepCents,
    randomNormal,
    RestingOrder,
} from "./MarketEngine.js"
import { companyHeadline, macroHeadline } from "./MarketHeadlines.js"

/** How often the simulation advances: at most one step per second. */
export const MARKET_TICK_MS = 1000
/** Candle width. Short, so the chart visibly moves while someone watches. */
export const MARKET_CANDLE_SECONDS = 10
const LADDER_LEVELS = 8
const MAX_CATCH_UP_STEPS = 3
const HISTORY_CANDLES = 90
const CLOCK_ID = "mclk_main"
const MAX_ORDER_QUANTITY = 100_000
/** Scales each instrument's per-second volatility: lively but tradable by hand. */
const VOLATILITY_SCALE = 0.22

export interface InstrumentQuote {
    instrument: MarketInstrument
    bidCents: number | null
    askCents: number | null
}

export interface MarketSnapshot {
    serverTime: Date
    tick: number
    quotes: InstrumentQuote[]
    tape: MarketFill[]
    traderTape: MarketFill[]
    news: (MarketNews & { symbol: string | null })[]
}

export interface MarketDepth {
    instrument: MarketInstrument
    bids: BookLevelRow[]
    asks: BookLevelRow[]
    candles: MarketCandle[]
}

export interface MarketPosition {
    instrument: MarketInstrument
    quantity: number
    averageCostCents: number
    realizedPnlCents: number
    unrealizedPnlCents: number
}

export interface PlaceOrderRequest {
    requestingUserId: string
    idempotencyKey: string
    symbol: string
    side: MarketSide
    orderType: MarketOrderType
    quantity: number
    limitPrice?: number | null
}

export interface PlaceOrderResult {
    order: MarketOrder
    fills: MarketFill[]
}

function bucketStartFor(time: Date): Date {
    const width = MARKET_CANDLE_SECONDS * 1000
    return new Date(Math.floor(time.getTime() / width) * width)
}

/** Running state of one instrument while a tick or an order is applied. */
interface InstrumentState {
    row: MarketInstrument
    changed: boolean
}

/** Collects trades into candle deltas and instrument stats. */
class TradeRecorder {
    readonly candles = new Map<string, CandleDelta>()

    record(state: InstrumentState, priceCents: number, quantity: number, at: Date): void {
        const row = state.row
        row.lastTickDirection = Math.sign(priceCents - row.lastPriceCents) || row.lastTickDirection
        row.lastPriceCents = priceCents
        row.volume += quantity
        row.dayHighCents = Math.max(row.dayHighCents, priceCents)
        row.dayLowCents = Math.min(row.dayLowCents, priceCents)
        state.changed = true
        const bucketStart = bucketStartFor(at)
        const key = `${row.id}|${bucketStart.getTime()}`
        const candle = this.candles.get(key)
        if (candle === undefined) {
            this.candles.set(key, {
                instrumentId: row.id,
                bucketStart,
                openCents: priceCents,
                highCents: priceCents,
                lowCents: priceCents,
                closeCents: priceCents,
                volume: quantity,
            })
        } else {
            candle.highCents = Math.max(candle.highCents, priceCents)
            candle.lowCents = Math.min(candle.lowCents, priceCents)
            candle.closeCents = priceCents
            candle.volume += quantity
        }
    }

    async flush(tx: DatabaseOrTransaction): Promise<void> {
        await upsertCandles(
            tx,
            [...this.candles.values()].map((candle) => ({
                ...candle,
                id: newRowIdForTable(marketCandlesTable),
            })),
        )
    }
}

function toResting(order: MarketOrder): RestingOrder {
    return {
        id: order.id,
        ownerUserId: order.ownerUserId,
        side: order.side,
        limitPriceCents: order.limitPriceCents ?? 0,
        remaining: order.quantity - order.filledQuantity,
        sequence: order.rowCreatedAt.getTime(),
    }
}

/**
 * The simulated market. Market data (instruments, book, tape, news, candles)
 * is app-wide: every signed-in trader sees the same market. Orders, fills and
 * positions are read only by their owner; the tape shows other traders by
 * display name only.
 *
 * Every change to the book happens inside one transaction holding the
 * market lock (Data/MarketDatabase.ts), so ticks and orders never interleave.
 */
class MarketService {
    /**
     * Advances the simulation to now: at most one step per MARKET_TICK_MS,
     * catching up a few steps after a quiet spell. Called on every market
     * read, so the market moves while anyone is watching. Returns false when
     * it was not time yet or another request was already advancing.
     */
    async advanceMarket(now: Date = new Date(), random: () => number = Math.random): Promise<boolean> {
        return await marketDb.transaction(async (tx) => {
            if (!(await tryLockMarket(tx))) {
                // Another request is advancing the market: wait for it to commit so
                // this caller reads the same step (the lock is released at commit).
                await lockMarket(tx)
                return false
            }
            const [clock] = await tx.select().from(marketClockTable).where(eq(marketClockTable.id, CLOCK_ID))
            if (clock === undefined) {
                throw new RpcError("FAILED_PRECONDITION", "The market clock row is missing.")
            }
            const elapsed = now.getTime() - clock.lastTickAt.getTime()
            if (clock.tickCount > 0 && elapsed < MARKET_TICK_MS) {
                return false
            }
            const steps =
                clock.tickCount === 0 ? 1 : Math.min(MAX_CATCH_UP_STEPS, Math.floor(elapsed / MARKET_TICK_MS))

            const instruments = await tx
                .select()
                .from(marketInstrumentsTable)
                .orderBy(asc(marketInstrumentsTable.sortOrder))
            const states = new Map<string, InstrumentState>(
                instruments.map((row) => [row.id, { row, changed: false }]),
            )
            if (clock.tickCount === 0) {
                await this.seedHistory(tx, instruments, now, random)
                await tx.insert(marketNewsTable).values(this.openingHeadlines(instruments, now, random))
            }

            const recorder = new TradeRecorder()
            const fills: NewMarketFill[] = []
            const news: (typeof marketNewsTable.$inferInsert)[] = []
            for (let step = 0; step < steps; step++) {
                const stepTime = new Date(now.getTime() - (steps - 1 - step) * MARKET_TICK_MS)
                for (const state of states.values()) {
                    this.stepFairValue(state.row, random)
                    // Simulated order flow: a market participant hits the bid or lifts the offer.
                    if (random() < 0.55) {
                        const side: MarketSide = random() < 0.5 ? "BUY" : "SELL"
                        const ladder = buildLadder(state.row.fairValueCents, 1, random)
                        const level = ladder.find((entry) => entry.side !== side) ?? ladder[0]
                        const quantity = (1 + Math.floor(random() * 6)) * 100
                        recorder.record(state, level.priceCents, quantity, stepTime)
                        fills.push({
                            id: newRowIdForTable(marketFillsTable),
                            instrumentId: state.row.id,
                            priceCents: level.priceCents,
                            quantity,
                            aggressorSide: side,
                            rowCreatedAt: stepTime,
                        })
                    }
                }
                if (random() < 0.08) {
                    const pick = instruments[Math.floor(random() * instruments.length)]
                    if (pick !== undefined && random() < 0.8) {
                        const headline = companyHeadline(pick.name, pick.symbol, random)
                        const state = states.get(pick.id)
                        if (state !== undefined) {
                            state.row.fairValueCents *= 1 + headline.sentiment * (0.002 + random() * 0.004)
                            state.changed = true
                        }
                        news.push({
                            id: newRowIdForTable(marketNewsTable),
                            instrumentId: pick.id,
                            headline: headline.text,
                            sentiment: headline.sentiment,
                            rowCreatedAt: stepTime,
                        })
                    } else {
                        const headline = macroHeadline(random)
                        news.push({
                            id: newRowIdForTable(marketNewsTable),
                            headline: headline.text,
                            sentiment: 0,
                            rowCreatedAt: stepTime,
                        })
                    }
                }
            }

            // The liquidity provider re-quotes around the new fair values. It
            // never trades through a trader's resting order (traders keep the
            // top of the book until another trader takes them), unless the
            // market has run through that order by three price steps: then the
            // simulated flow takes it.
            await tx
                .delete(marketOrdersTable)
                .where(and(isNull(marketOrdersTable.ownerUserId), eq(marketOrdersTable.status, "OPEN")))
            const traderOrders = await tx
                .select()
                .from(marketOrdersTable)
                .where(and(isNotNull(marketOrdersTable.ownerUserId), eq(marketOrdersTable.status, "OPEN")))
            const restingByInstrument = new Map<string, RestingOrder[]>()
            for (const order of traderOrders) {
                const list = restingByInstrument.get(order.instrumentId) ?? []
                list.push(toResting(order))
                restingByInstrument.set(order.instrumentId, list)
            }
            const touched = new Map<string, { remaining: number; notionalCents: number; filled: number }>()
            const newQuotes: NewMarketOrder[] = []
            for (const state of states.values()) {
                const fair = state.row.fairValueCents
                const step = priceStepCents(fair)
                const resting = restingByInstrument.get(state.row.id) ?? []
                const runOver = resting.filter((order) =>
                    order.side === "BUY"
                        ? order.limitPriceCents >= fair + 3 * step
                        : order.limitPriceCents <= fair - 3 * step,
                )
                for (const order of runOver) {
                    const match = matchIncoming(
                        {
                            id: newRowIdForTable(marketOrdersTable),
                            ownerUserId: null,
                            side: order.side === "BUY" ? "SELL" : "BUY",
                            orderType: "LIMIT",
                            limitPriceCents: order.limitPriceCents,
                            quantity: order.remaining,
                        },
                        [order],
                    )
                    this.applyMatch(match.fills, match.touched, resting, touched, state, recorder, fills, now)
                }
                const live = resting.filter((order) => order.remaining > 0)
                const traderBids = live
                    .filter((order) => order.side === "BUY")
                    .map((order) => order.limitPriceCents)
                const traderAsks = live
                    .filter((order) => order.side === "SELL")
                    .map((order) => order.limitPriceCents)
                const ladder = buildLadder(fair, LADDER_LEVELS, random)
                const ladderAsk = Math.min(
                    ...ladder.filter((level) => level.side === "SELL").map((level) => level.priceCents),
                )
                const ladderBid = Math.max(
                    ...ladder.filter((level) => level.side === "BUY").map((level) => level.priceCents),
                )
                // Never quote through a trader's order...
                let askShift =
                    traderBids.length > 0 ? Math.max(0, Math.max(...traderBids) + step - ladderAsk) : 0
                let bidShift =
                    traderAsks.length > 0 ? Math.max(0, ladderBid - (Math.min(...traderAsks) - step)) : 0
                // ...and never step ahead of a trader who is making the market
                // near fair value: join their price, behind them in time.
                const nearBids = traderBids.filter((priceCents) => priceCents >= fair - 6 * step)
                const nearAsks = traderAsks.filter((priceCents) => priceCents <= fair + 6 * step)
                if (nearBids.length > 0) {
                    bidShift = Math.max(bidShift, ladderBid - Math.max(...nearBids))
                }
                if (nearAsks.length > 0) {
                    askShift = Math.max(askShift, Math.min(...nearAsks) - ladderAsk)
                }
                for (const level of ladder) {
                    const priceCents = Math.max(
                        1,
                        level.side === "SELL" ? level.priceCents + askShift : level.priceCents - bidShift,
                    )
                    newQuotes.push({
                        id: newRowIdForTable(marketOrdersTable),
                        instrumentId: state.row.id,
                        ownerUserId: null,
                        side: level.side,
                        orderType: "LIMIT",
                        limitPriceCents: priceCents,
                        quantity: level.quantity,
                        filledQuantity: 0,
                        filledNotionalCents: 0,
                        status: "OPEN",
                        rowCreatedAt: now,
                    })
                }
            }

            await this.persistTouched(tx, touched, traderOrders)
            if (newQuotes.length > 0) {
                await tx.insert(marketOrdersTable).values(newQuotes)
            }
            if (fills.length > 0) {
                await tx.insert(marketFillsTable).values(fills)
            }
            if (news.length > 0) {
                await tx.insert(marketNewsTable).values(news)
            }
            await recorder.flush(tx)
            await this.persistInstruments(tx, states, true)
            await tx
                .update(marketClockTable)
                .set({ lastTickAt: now, tickCount: clock.tickCount + steps })
                .where(eq(marketClockTable.id, CLOCK_ID))
            if ((clock.tickCount + steps) % 60 < steps) {
                await pruneHistory(tx)
            }
            return true
        })
    }

    /** The morning's news, so the crawl is not empty on the first tick. */
    private openingHeadlines(
        instruments: MarketInstrument[],
        now: Date,
        random: () => number,
    ): (typeof marketNewsTable.$inferInsert)[] {
        return [0, 1, 2, 3, 4, 5].map((index) => {
            const pick = instruments[Math.floor(random() * instruments.length)]
            const headline =
                index % 3 === 2 || pick === undefined
                    ? macroHeadline(random)
                    : companyHeadline(pick.name, pick.symbol, random)
            return {
                id: newRowIdForTable(marketNewsTable),
                instrumentId: headline.sentiment === 0 ? null : (pick?.id ?? null),
                headline: headline.text,
                sentiment: headline.sentiment,
                rowCreatedAt: new Date(now.getTime() - (6 - index) * 45_000),
            }
        })
    }

    /** Geometric random walk with a gentle pull back toward the previous close. */
    private stepFairValue(row: MarketInstrument, random: () => number): void {
        const pull = 0.0008 * Math.log(row.prevCloseCents / row.fairValueCents)
        row.fairValueCents = Math.max(
            50,
            row.fairValueCents * Math.exp(row.volatility * VOLATILITY_SCALE * randomNormal(random) + pull),
        )
    }

    /** First tick ever: a stretch of candle history so the chart is not empty. */
    private async seedHistory(
        tx: DatabaseOrTransaction,
        instruments: MarketInstrument[],
        now: Date,
        random: () => number,
    ): Promise<void> {
        const rows: (typeof marketCandlesTable.$inferInsert)[] = []
        const current = bucketStartFor(now).getTime()
        for (const instrument of instruments) {
            let close = instrument.fairValueCents
            for (let back = 1; back <= HISTORY_CANDLES; back++) {
                const drift = instrument.volatility * VOLATILITY_SCALE * Math.sqrt(MARKET_CANDLE_SECONDS)
                const open = close * Math.exp(drift * randomNormal(random))
                const high = Math.max(open, close) * (1 + Math.abs(randomNormal(random)) * drift * 0.5)
                const low = Math.min(open, close) * (1 - Math.abs(randomNormal(random)) * drift * 0.5)
                rows.push({
                    id: newRowIdForTable(marketCandlesTable),
                    instrumentId: instrument.id,
                    bucketStart: new Date(current - back * MARKET_CANDLE_SECONDS * 1000),
                    openCents: Math.round(open),
                    highCents: Math.round(high),
                    lowCents: Math.round(low),
                    closeCents: Math.round(close),
                    volume: Math.round(random() * 2400 + 800),
                })
                close = open
            }
        }
        for (let start = 0; start < rows.length; start += 500) {
            await tx
                .insert(marketCandlesTable)
                .values(rows.slice(start, start + 500))
                .onConflictDoNothing()
        }
    }

    private applyMatch(
        engineFills: EngineFill[],
        touchedNow: Map<string, number>,
        resting: RestingOrder[],
        touched: Map<string, { remaining: number; notionalCents: number; filled: number }>,
        state: InstrumentState,
        recorder: TradeRecorder,
        fills: NewMarketFill[],
        now: Date,
    ): void {
        for (const fill of engineFills) {
            const previous = touched.get(fill.restingOrderId) ?? { remaining: 0, notionalCents: 0, filled: 0 }
            touched.set(fill.restingOrderId, {
                remaining: touchedNow.get(fill.restingOrderId) ?? previous.remaining,
                notionalCents: previous.notionalCents + fill.priceCents * fill.quantity,
                filled: previous.filled + fill.quantity,
            })
            recorder.record(state, fill.priceCents, fill.quantity, now)
            fills.push({
                id: newRowIdForTable(marketFillsTable),
                instrumentId: state.row.id,
                priceCents: fill.priceCents,
                quantity: fill.quantity,
                aggressorSide: fill.aggressorSide,
                buyOrderId: fill.buyOrderId,
                sellOrderId: fill.sellOrderId,
                buyerUserId: fill.buyerUserId,
                sellerUserId: fill.sellerUserId,
                rowCreatedAt: now,
            })
        }
        for (const order of resting) {
            const remaining = touchedNow.get(order.id)
            if (remaining !== undefined) {
                order.remaining = remaining
            }
        }
    }

    private async persistTouched(
        tx: DatabaseOrTransaction,
        touched: Map<string, { remaining: number; notionalCents: number; filled: number }>,
        orders: MarketOrder[],
    ): Promise<void> {
        const byId = new Map(orders.map((order) => [order.id, order]))
        for (const [orderId, change] of touched) {
            const order = byId.get(orderId)
            if (order === undefined) {
                continue
            }
            await tx
                .update(marketOrdersTable)
                .set({
                    filledQuantity: order.filledQuantity + change.filled,
                    filledNotionalCents: order.filledNotionalCents + change.notionalCents,
                    status: change.remaining === 0 ? "FILLED" : "OPEN",
                })
                .where(eq(marketOrdersTable.id, orderId))
        }
    }

    private async persistInstruments(
        tx: DatabaseOrTransaction,
        states: Map<string, InstrumentState>,
        fairValueMoved: boolean,
    ): Promise<void> {
        for (const state of states.values()) {
            if (!state.changed && !fairValueMoved) {
                continue
            }
            const row = state.row
            await tx
                .update(marketInstrumentsTable)
                .set({
                    lastPriceCents: row.lastPriceCents,
                    fairValueCents: row.fairValueCents,
                    dayHighCents: row.dayHighCents,
                    dayLowCents: row.dayLowCents,
                    volume: row.volume,
                    lastTickDirection: row.lastTickDirection,
                })
                .where(eq(marketInstrumentsTable.id, row.id))
        }
    }

    /** A trader's order: matched at once against the book, any rest of a limit order rests. */
    async placeOrder(request: PlaceOrderRequest): Promise<PlaceOrderResult> {
        const symbol = request.symbol.trim().toUpperCase()
        const quantity = request.quantity
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ORDER_QUANTITY) {
            throw new RpcError(
                "INVALID_ARGUMENT",
                `Quantity must be a whole number from 1 to ${MAX_ORDER_QUANTITY}.`,
            )
        }
        let limitPriceCents: number | null = null
        if (request.orderType === "LIMIT") {
            const limitPrice = request.limitPrice
            if (
                limitPrice === null ||
                limitPrice === undefined ||
                !(limitPrice > 0) ||
                limitPrice > 100_000
            ) {
                throw new RpcError("INVALID_ARGUMENT", "A limit order needs a price above zero.")
            }
            limitPriceCents = Math.round(limitPrice * 100)
        }
        if (request.idempotencyKey.trim().length === 0) {
            throw new RpcError("INVALID_ARGUMENT", "idempotencyKey must not be empty.")
        }

        return await marketDb.transaction(async (tx) => {
            await lockMarket(tx)
            const orderId = newRowIdForTable(marketOrdersTable)
            const claimed = await tx
                .insert(idempotencyKeysTable)
                .values({ key: request.idempotencyKey, rowId: orderId })
                .onConflictDoNothing({ target: idempotencyKeysTable.key })
                .returning()
            if (claimed.length === 0) {
                const [existingKey] = await tx
                    .select()
                    .from(idempotencyKeysTable)
                    .where(eq(idempotencyKeysTable.key, request.idempotencyKey))
                const [existing] = await tx
                    .select()
                    .from(marketOrdersTable)
                    .where(eq(marketOrdersTable.id, existingKey?.rowId ?? ""))
                if (existing === undefined || existing.ownerUserId !== request.requestingUserId) {
                    throw new RpcError("FAILED_PRECONDITION", "That idempotency key was already used.")
                }
                const existingFills = await tx
                    .select()
                    .from(marketFillsTable)
                    .where(
                        or(
                            eq(marketFillsTable.buyOrderId, existing.id),
                            eq(marketFillsTable.sellOrderId, existing.id),
                        ),
                    )
                return { order: existing, fills: existingFills }
            }

            const [instrument] = await tx
                .select()
                .from(marketInstrumentsTable)
                .where(eq(marketInstrumentsTable.symbol, symbol))
            if (instrument === undefined) {
                throw new RpcError("NOT_FOUND", `No instrument ${symbol} in the simulated market.`)
            }
            const oppositeSide: MarketSide = request.side === "BUY" ? "SELL" : "BUY"
            const restingOrders = await tx
                .select()
                .from(marketOrdersTable)
                .where(
                    and(
                        eq(marketOrdersTable.instrumentId, instrument.id),
                        eq(marketOrdersTable.status, "OPEN"),
                        eq(marketOrdersTable.side, oppositeSide),
                    ),
                )
            const resting = restingOrders.map(toResting)
            const now = new Date()
            const match = matchIncoming(
                {
                    id: orderId,
                    ownerUserId: request.requestingUserId,
                    side: request.side,
                    orderType: request.orderType,
                    limitPriceCents,
                    quantity,
                },
                resting,
            )
            const state: InstrumentState = { row: instrument, changed: false }
            const recorder = new TradeRecorder()
            const fills: NewMarketFill[] = []
            const touched = new Map<string, { remaining: number; notionalCents: number; filled: number }>()
            this.applyMatch(match.fills, match.touched, resting, touched, state, recorder, fills, now)

            const filled = quantity - match.remaining
            const notional = match.fills.reduce((sum, fill) => sum + fill.priceCents * fill.quantity, 0)
            // A trader's flow moves the simulated fair value a little (market impact).
            if (filled > 0) {
                const direction = request.side === "BUY" ? 1 : -1
                const impact = Math.min(0.004, filled / 250_000)
                instrument.fairValueCents = Math.max(50, instrument.fairValueCents * (1 + direction * impact))
                state.changed = true
            }
            const [order] = await tx
                .insert(marketOrdersTable)
                .values({
                    id: orderId,
                    instrumentId: instrument.id,
                    ownerUserId: request.requestingUserId,
                    side: request.side,
                    orderType: request.orderType,
                    limitPriceCents,
                    quantity,
                    filledQuantity: filled,
                    filledNotionalCents: notional,
                    // A market order's unfilled rest is cancelled (immediate or cancel).
                    status:
                        match.remaining === 0
                            ? "FILLED"
                            : request.orderType === "LIMIT"
                              ? "OPEN"
                              : "CANCELLED",
                    rowCreatedAt: now,
                })
                .returning()
            await this.persistTouched(tx, touched, restingOrders)
            const inserted =
                fills.length > 0 ? await tx.insert(marketFillsTable).values(fills).returning() : []
            await recorder.flush(tx)
            await this.persistInstruments(tx, new Map([[instrument.id, state]]), false)
            return { order, fills: inserted }
        })
    }

    async cancelOrder(request: { requestingUserId: string; orderId: string }): Promise<MarketOrder> {
        return await marketDb.transaction(async (tx) => {
            await lockMarket(tx)
            const [order] = await tx
                .select()
                .from(marketOrdersTable)
                .where(eq(marketOrdersTable.id, request.orderId))
            if (order === undefined || order.ownerUserId !== request.requestingUserId) {
                throw new RpcError("NOT_FOUND", "No such order of yours.")
            }
            if (order.status !== "OPEN") {
                return order
            }
            const [cancelled] = await tx
                .update(marketOrdersTable)
                .set({ status: "CANCELLED" })
                .where(eq(marketOrdersTable.id, order.id))
                .returning()
            return cancelled
        })
    }

    async snapshot(): Promise<MarketSnapshot> {
        await this.advanceMarket()
        const [clock] = await marketDb
            .select()
            .from(marketClockTable)
            .where(eq(marketClockTable.id, CLOCK_ID))
        const instruments = await marketDb
            .select()
            .from(marketInstrumentsTable)
            .orderBy(asc(marketInstrumentsTable.sortOrder))
        const quotes = await bestQuotes()
        const tape = await marketDb
            .select()
            .from(marketFillsTable)
            .orderBy(desc(marketFillsTable.rowCreatedAt))
            .limit(40)
        const traderTape = await marketDb
            .select()
            .from(marketFillsTable)
            .where(or(isNotNull(marketFillsTable.buyerUserId), isNotNull(marketFillsTable.sellerUserId)))
            .orderBy(desc(marketFillsTable.rowCreatedAt))
            .limit(30)
        const news = await marketDb
            .select()
            .from(marketNewsTable)
            .orderBy(desc(marketNewsTable.rowCreatedAt))
            .limit(16)
        const symbolById = new Map(instruments.map((row) => [row.id, row.symbol]))
        return {
            serverTime: new Date(),
            tick: clock?.tickCount ?? 0,
            quotes: instruments.map((instrument) => ({
                instrument,
                bidCents: quotes.get(instrument.id)?.bidCents ?? null,
                askCents: quotes.get(instrument.id)?.askCents ?? null,
            })),
            tape,
            traderTape,
            news: news.map((item) => ({
                ...item,
                symbol: item.instrumentId === null ? null : (symbolById.get(item.instrumentId) ?? null),
            })),
        }
    }

    async depth(request: { symbol: string; requestingUserId: string | null }): Promise<MarketDepth> {
        // Read the same step as a snapshot fetched alongside (see advanceMarket).
        await this.advanceMarket()
        const instrument = await this.instrumentBySymbolOrThrow(request.symbol)
        const levels = await bookLevels(instrument.id, request.requestingUserId, 12)
        const candles = await marketDb
            .select()
            .from(marketCandlesTable)
            .where(eq(marketCandlesTable.instrumentId, instrument.id))
            .orderBy(desc(marketCandlesTable.bucketStart))
            .limit(HISTORY_CANDLES)
        return {
            instrument,
            bids: levels.filter((level) => level.side === "BUY"),
            asks: levels.filter((level) => level.side === "SELL"),
            candles: candles.reverse(),
        }
    }

    async instrumentBySymbolOrThrow(symbol: string): Promise<MarketInstrument> {
        const [instrument] = await marketDb
            .select()
            .from(marketInstrumentsTable)
            .where(eq(marketInstrumentsTable.symbol, symbol.trim().toUpperCase()))
        if (instrument === undefined) {
            throw new RpcError("NOT_FOUND", `No instrument ${symbol} in the simulated market.`)
        }
        return instrument
    }

    async instrumentsByIds(ids: readonly string[]): Promise<Map<string, MarketInstrument>> {
        if (ids.length === 0) {
            return new Map()
        }
        const rows = await marketDb
            .select()
            .from(marketInstrumentsTable)
            .where(inArray(marketInstrumentsTable.id, [...ids]))
        return new Map(rows.map((row) => [row.id, row]))
    }

    async listMyOrders(request: { requestingUserId: string; limit: number }): Promise<MarketOrder[]> {
        return await marketDb
            .select()
            .from(marketOrdersTable)
            .where(eq(marketOrdersTable.ownerUserId, request.requestingUserId))
            .orderBy(desc(marketOrdersTable.rowCreatedAt))
            .limit(Math.min(Math.max(request.limit, 1), 200))
    }

    async listMyFills(request: { requestingUserId: string; limit: number }): Promise<MarketFill[]> {
        return await marketDb
            .select()
            .from(marketFillsTable)
            .where(
                or(
                    eq(marketFillsTable.buyerUserId, request.requestingUserId),
                    eq(marketFillsTable.sellerUserId, request.requestingUserId),
                ),
            )
            .orderBy(desc(marketFillsTable.rowCreatedAt))
            .limit(Math.min(Math.max(request.limit, 1), 200))
    }

    async listMyPositions(request: { requestingUserId: string }): Promise<MarketPosition[]> {
        const aggregates = await aggregatePositions(request.requestingUserId)
        const instruments = await this.instrumentsByIds(aggregates.map((row) => row.instrumentId))
        return aggregates.flatMap((row) => {
            const instrument = instruments.get(row.instrumentId)
            if (instrument === undefined) {
                return []
            }
            const net = row.boughtQuantity - row.soldQuantity
            const buyAverage = row.boughtQuantity > 0 ? row.boughtNotionalCents / row.boughtQuantity : 0
            const sellAverage = row.soldQuantity > 0 ? row.soldNotionalCents / row.soldQuantity : 0
            const closed = Math.min(row.boughtQuantity, row.soldQuantity)
            const averageCost = net >= 0 ? buyAverage : sellAverage
            return [
                {
                    instrument,
                    quantity: net,
                    averageCostCents: net === 0 ? 0 : averageCost,
                    realizedPnlCents: closed * (sellAverage - buyAverage),
                    unrealizedPnlCents: net * (instrument.lastPriceCents - averageCost),
                },
            ]
        })
    }
}

export const marketService = new MarketService()
