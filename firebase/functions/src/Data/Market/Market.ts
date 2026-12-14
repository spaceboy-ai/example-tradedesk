import { sql } from "drizzle-orm"
import {
    bigint,
    check,
    doublePrecision,
    index,
    integer,
    text,
    timestamp,
    uniqueIndex,
} from "drizzle-orm/pg-core"
import { baseTable } from "../BaseTable.js"

// The Market domain: a simulated market of made-up instruments. Prices are
// integer cents. Matches migrations/20261211T213000__create_market.sql exactly.

export const allMarketSides = ["BUY", "SELL"] as const
export type MarketSide = (typeof allMarketSides)[number]
export const allMarketOrderTypes = ["LIMIT", "MARKET"] as const
export type MarketOrderType = (typeof allMarketOrderTypes)[number]
export const allMarketOrderStatuses = ["OPEN", "FILLED", "CANCELLED"] as const
export type MarketOrderStatus = (typeof allMarketOrderStatuses)[number]

/** One tradable, made-up instrument and its running state. */
export const marketInstrumentsTable = baseTable(
    "market_instruments",
    {
        symbol: text("symbol").notNull(),
        name: text("name").notNull(),
        sector: text("sector").notNull(),
        sortOrder: integer("sort_order").notNull(),
        prevCloseCents: integer("prev_close_cents").notNull(),
        lastPriceCents: integer("last_price_cents").notNull(),
        /** The simulation's hidden fair value; the liquidity provider quotes around it. */
        fairValueCents: doublePrecision("fair_value_cents").notNull(),
        dayHighCents: integer("day_high_cents").notNull(),
        dayLowCents: integer("day_low_cents").notNull(),
        volume: bigint("volume", { mode: "number" }).notNull().default(0),
        /** Per-second standard deviation of the fair value's log return. */
        volatility: doublePrecision("volatility").notNull(),
        lastTickDirection: integer("last_tick_direction").notNull().default(0),
    },
    (table) => [uniqueIndex("market_instruments_symbol_idx").on(table.symbol)],
)

/**
 * An order on the book. ownerUserId is the trader (references users.id by
 * convention); null means the simulated liquidity provider.
 */
export const marketOrdersTable = baseTable(
    "market_orders",
    {
        instrumentId: text("instrument_id").notNull(),
        ownerUserId: text("owner_user_id"),
        side: text("side", { enum: allMarketSides }).notNull(),
        orderType: text("order_type", { enum: allMarketOrderTypes }).notNull(),
        limitPriceCents: integer("limit_price_cents"),
        quantity: integer("quantity").notNull(),
        filledQuantity: integer("filled_quantity").notNull().default(0),
        filledNotionalCents: bigint("filled_notional_cents", { mode: "number" }).notNull().default(0),
        status: text("status", { enum: allMarketOrderStatuses }).notNull(),
    },
    (table) => [
        index("market_orders_book_idx").on(table.instrumentId, table.status, table.side),
        index("market_orders_owner_idx").on(table.ownerUserId, table.rowCreatedAt),
        check("market_orders_side_check", sql`${table.side} IN ('BUY', 'SELL')`),
        check("market_orders_order_type_check", sql`${table.orderType} IN ('LIMIT', 'MARKET')`),
        check("market_orders_quantity_check", sql`${table.quantity} > 0`),
        check("market_orders_status_check", sql`${table.status} IN ('OPEN', 'FILLED', 'CANCELLED')`),
    ],
)

/** A trade: what printed on the tape. A null user id is the simulated market. */
export const marketFillsTable = baseTable(
    "market_fills",
    {
        instrumentId: text("instrument_id").notNull(),
        priceCents: integer("price_cents").notNull(),
        quantity: integer("quantity").notNull(),
        aggressorSide: text("aggressor_side", { enum: allMarketSides }).notNull(),
        buyOrderId: text("buy_order_id"),
        sellOrderId: text("sell_order_id"),
        buyerUserId: text("buyer_user_id"),
        sellerUserId: text("seller_user_id"),
    },
    (table) => [
        index("market_fills_created_idx").on(table.rowCreatedAt),
        index("market_fills_buyer_idx").on(table.buyerUserId),
        index("market_fills_seller_idx").on(table.sellerUserId),
        check("market_fills_quantity_check", sql`${table.quantity} > 0`),
        check("market_fills_aggressor_side_check", sql`${table.aggressorSide} IN ('BUY', 'SELL')`),
    ],
)

/** OHLCV per instrument per bucket (MARKET_CANDLE_SECONDS). */
export const marketCandlesTable = baseTable(
    "market_candles",
    {
        instrumentId: text("instrument_id").notNull(),
        bucketStart: timestamp("bucket_start", { withTimezone: true }).notNull(),
        openCents: integer("open_cents").notNull(),
        highCents: integer("high_cents").notNull(),
        lowCents: integer("low_cents").notNull(),
        closeCents: integer("close_cents").notNull(),
        volume: bigint("volume", { mode: "number" }).notNull().default(0),
    },
    (table) => [uniqueIndex("market_candles_bucket_idx").on(table.instrumentId, table.bucketStart)],
)

/** A made-up headline the simulation published (it moves the instrument). */
export const marketNewsTable = baseTable(
    "market_news",
    {
        instrumentId: text("instrument_id"),
        headline: text("headline").notNull(),
        sentiment: integer("sentiment").notNull().default(0),
    },
    (table) => [index("market_news_created_idx").on(table.rowCreatedAt)],
)

/** One row ("mclk_main"): when the simulation last advanced. */
export const marketClockTable = baseTable("market_clock", {
    lastTickAt: timestamp("last_tick_at", { withTimezone: true }).notNull().defaultNow(),
    tickCount: bigint("tick_count", { mode: "number" }).notNull().default(0),
})

export type MarketInstrument = typeof marketInstrumentsTable.$inferSelect
export type MarketOrder = typeof marketOrdersTable.$inferSelect
export type NewMarketOrder = typeof marketOrdersTable.$inferInsert
export type MarketFill = typeof marketFillsTable.$inferSelect
export type NewMarketFill = typeof marketFillsTable.$inferInsert
export type MarketCandle = typeof marketCandlesTable.$inferSelect
export type MarketNews = typeof marketNewsTable.$inferSelect
