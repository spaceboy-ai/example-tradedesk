import { sql } from "drizzle-orm"
import { createDomainDatabase } from "./BaseDatabase.js"
import { idempotencyKeysTable } from "./IdempotencyKeys.js"
import {
    marketCandlesTable,
    marketClockTable,
    marketFillsTable,
    marketInstrumentsTable,
    marketNewsTable,
    marketOrdersTable,
} from "./Market/Market.js"
import { DatabaseOrTransaction } from "./Utils/DrizzleUtils.js"

// The Market domain's database handle. Shares the common pool today.
export const marketDb = createDomainDatabase({
    marketInstrumentsTable,
    marketOrdersTable,
    marketFillsTable,
    marketCandlesTable,
    marketNewsTable,
    marketClockTable,
    idempotencyKeysTable,
})

export type MarketDatabase = typeof marketDb

/** Serializes every change to the book (ticks and orders) in one transaction. */
const MARKET_LOCK_KEY = "market:book"

export async function lockMarket(tx: DatabaseOrTransaction): Promise<void> {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${MARKET_LOCK_KEY}))`)
}

/** Takes the lock only if nobody holds it; false means another caller is advancing. */
export async function tryLockMarket(tx: DatabaseOrTransaction): Promise<boolean> {
    const result = await tx.execute<{ locked: boolean }>(
        sql`select pg_try_advisory_xact_lock(hashtext(${MARKET_LOCK_KEY})) as locked`,
    )
    return result.rows[0]?.locked === true
}

export interface PositionAggregateRow {
    instrumentId: string
    boughtQuantity: number
    boughtNotionalCents: number
    soldQuantity: number
    soldNotionalCents: number
}

/** The caller's bought and sold totals per instrument, from their fills. */
export async function aggregatePositions(userId: string): Promise<PositionAggregateRow[]> {
    const result = await marketDb.execute<{
        instrument_id: string
        bought_qty: string
        bought_notional: string
        sold_qty: string
        sold_notional: string
    }>(sql`
        select instrument_id,
            coalesce(sum(case when buyer_user_id = ${userId} then quantity end), 0) as bought_qty,
            coalesce(sum(case when buyer_user_id = ${userId} then quantity::bigint * price_cents end), 0) as bought_notional,
            coalesce(sum(case when seller_user_id = ${userId} then quantity end), 0) as sold_qty,
            coalesce(sum(case when seller_user_id = ${userId} then quantity::bigint * price_cents end), 0) as sold_notional
        from market_fills
        where buyer_user_id = ${userId} or seller_user_id = ${userId}
        group by instrument_id
    `)
    return result.rows.map((row) => ({
        instrumentId: row.instrument_id,
        boughtQuantity: Number(row.bought_qty),
        boughtNotionalCents: Number(row.bought_notional),
        soldQuantity: Number(row.sold_qty),
        soldNotionalCents: Number(row.sold_notional),
    }))
}

export interface CandleDelta {
    instrumentId: string
    bucketStart: Date
    openCents: number
    highCents: number
    lowCents: number
    closeCents: number
    volume: number
}

/** Adds trades to their candles: keeps the bucket's open, widens high/low, moves close, adds volume. */
export async function upsertCandles(
    tx: DatabaseOrTransaction,
    candles: (CandleDelta & { id: string })[],
): Promise<void> {
    if (candles.length === 0) {
        return
    }
    await tx
        .insert(marketCandlesTable)
        .values(candles)
        .onConflictDoUpdate({
            target: [marketCandlesTable.instrumentId, marketCandlesTable.bucketStart],
            set: {
                highCents: sql`greatest(${marketCandlesTable.highCents}, excluded.high_cents)`,
                lowCents: sql`least(${marketCandlesTable.lowCents}, excluded.low_cents)`,
                closeCents: sql`excluded.close_cents`,
                volume: sql`${marketCandlesTable.volume} + excluded.volume`,
                rowUpdatedAt: sql`now()`,
            },
        })
}

export interface BookLevelRow {
    side: "BUY" | "SELL"
    priceCents: number
    quantity: number
    orders: number
    mineQuantity: number
}

/** Open quantity per price level for one instrument, best levels first. */
export async function bookLevels(
    instrumentId: string,
    userId: string | null,
    depth: number,
): Promise<BookLevelRow[]> {
    const result = await marketDb.execute<{
        side: "BUY" | "SELL"
        price: number
        qty: string
        orders: string
        mine: string
    }>(sql`
        (select side, limit_price_cents as price, sum(quantity - filled_quantity) as qty, count(*) as orders,
            coalesce(sum(case when owner_user_id = ${userId} then quantity - filled_quantity end), 0) as mine
         from market_orders
         where instrument_id = ${instrumentId} and status = 'OPEN' and side = 'BUY'
         group by side, limit_price_cents order by limit_price_cents desc limit ${depth})
        union all
        (select side, limit_price_cents as price, sum(quantity - filled_quantity) as qty, count(*) as orders,
            coalesce(sum(case when owner_user_id = ${userId} then quantity - filled_quantity end), 0) as mine
         from market_orders
         where instrument_id = ${instrumentId} and status = 'OPEN' and side = 'SELL'
         group by side, limit_price_cents order by limit_price_cents asc limit ${depth})
    `)
    return result.rows.map((row) => ({
        side: row.side,
        priceCents: Number(row.price),
        quantity: Number(row.qty),
        orders: Number(row.orders),
        mineQuantity: Number(row.mine),
    }))
}

/** Best bid and ask of every instrument. */
export async function bestQuotes(): Promise<
    Map<string, { bidCents: number | null; askCents: number | null }>
> {
    const result = await marketDb.execute<{
        instrument_id: string
        bid: number | null
        ask: number | null
    }>(sql`
        select instrument_id,
            max(case when side = 'BUY' then limit_price_cents end) as bid,
            min(case when side = 'SELL' then limit_price_cents end) as ask
        from market_orders where status = 'OPEN'
        group by instrument_id
    `)
    return new Map(
        result.rows.map((row) => [
            row.instrument_id,
            {
                bidCents: row.bid === null ? null : Number(row.bid),
                askCents: row.ask === null ? null : Number(row.ask),
            },
        ]),
    )
}

/** Drops the simulated market's old history so the tables stay small. */
export async function pruneHistory(tx: DatabaseOrTransaction): Promise<void> {
    await tx.execute(sql`
        delete from market_fills
        where buyer_user_id is null and seller_user_id is null and row_created_at < now() - interval '30 minutes'
    `)
    await tx.execute(sql`delete from market_candles where bucket_start < now() - interval '6 hours'`)
    await tx.execute(sql`delete from market_news where row_created_at < now() - interval '6 hours'`)
    await tx.execute(sql`
        delete from market_orders where owner_user_id is null and status <> 'OPEN'
    `)
}
