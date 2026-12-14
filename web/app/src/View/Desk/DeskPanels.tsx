import React, { useEffect, useRef, useState } from "react"
import type { DeskFeedQuery } from "../../generated/graphql/types"
import { clock, compact, price, quantity, signed, tone } from "./deskFormat"
import * as styles from "./DeskPage.styles.css"
import { palette } from "./DeskPage.styles.css"

type Snapshot = DeskFeedQuery["marketSnapshot"]
export type Quote = Snapshot["quotes"][number]
export type Trade = Snapshot["tape"][number]
type Depth = DeskFeedQuery["marketDepth"]
type Order = DeskFeedQuery["myMarketOrders"][number]
type Position = DeskFeedQuery["myMarketPositions"][number]

/** Remembers the previous value per key, to flash cells that ticked. */
function usePrevious<T>(value: T): T | undefined {
    const ref = useRef<T | undefined>(undefined)
    const previous = ref.current
    useEffect(() => {
        ref.current = value
    })
    return previous
}

/** Ids first seen after the first render: new rows flash. */
function useFreshIds(ids: string[]): Set<string> {
    const seen = useRef<Set<string> | null>(null)
    const fresh = new Set<string>()
    if (seen.current !== null) {
        for (const id of ids) {
            if (!seen.current.has(id)) {
                fresh.add(id)
            }
        }
    }
    useEffect(() => {
        seen.current = new Set([...(seen.current ?? []), ...ids])
    })
    return fresh
}

export function Watchlist(props: {
    quotes: Quote[]
    selected: string
    onSelect: (symbol: string) => void
}): React.ReactElement {
    const previous = usePrevious(new Map(props.quotes.map((quote) => [quote.symbol, quote.lastPrice])))
    return (
        <section className={styles.panel} data-region="watchlist">
            <div className={styles.panelHead}>
                <span className={styles.panelTitle}>Monitor</span>
                <span>{props.quotes.length} instruments</span>
            </div>
            <div className={styles.panelScroll}>
                <table className={styles.table}>
                    <colgroup>
                        <col style={{ width: "24%" }} />
                        <col style={{ width: "26%" }} />
                        <col style={{ width: "22%" }} />
                        <col style={{ width: "28%" }} />
                    </colgroup>
                    <thead>
                        <tr>
                            <th>Sym</th>
                            <th>Last</th>
                            <th>Chg%</th>
                            <th>Bid / Ask</th>
                        </tr>
                    </thead>
                    <tbody>
                        {props.quotes.map((quote) => {
                            const before = previous?.get(quote.symbol)
                            const move =
                                before === undefined || before === quote.lastPrice
                                    ? "none"
                                    : quote.lastPrice > before
                                      ? "up"
                                      : "down"
                            return (
                                <tr
                                    key={quote.symbol}
                                    className={`${styles.row} ${quote.symbol === props.selected ? styles.rowSelected : ""}`}
                                    onClick={() => props.onSelect(quote.symbol)}
                                >
                                    <td className={styles.symbol} title={quote.name}>
                                        {quote.symbol}
                                    </td>
                                    <td
                                        key={`${quote.symbol}-${quote.lastPrice}`}
                                        className={`${styles[tone(quote.tickDirection)]} ${styles.flash[move]}`}
                                    >
                                        {price(quote.lastPrice)}
                                    </td>
                                    <td className={styles[tone(quote.changePercent)]}>
                                        {signed(quote.changePercent)}
                                    </td>
                                    <td className={styles.dim}>
                                        {price(quote.bid)}
                                        <span className={styles.faint}>/</span>
                                        {quote.ask === null || quote.ask === undefined
                                            ? "—"
                                            : quote.ask.toFixed(2).slice(-3)}
                                    </td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
            </div>
        </section>
    )
}

export function OrderBook(props: {
    depth: Depth | undefined
    lastPrice: number | null
    onPickPrice: (price: number) => void
}): React.ReactElement {
    const asks = props.depth?.asks.slice(0, 12) ?? []
    const bids = props.depth?.bids.slice(0, 12) ?? []
    const maxQuantity = Math.max(
        1,
        ...asks.map((level) => level.quantity),
        ...bids.map((level) => level.quantity),
    )
    const bestBid = bids[0]?.price
    const bestAsk = asks[0]?.price
    const spread = bestBid !== undefined && bestAsk !== undefined ? bestAsk - bestBid : null
    const level = (side: "bid" | "ask", entry: Depth["bids"][number]) => (
        <div
            key={`${side}${entry.price}`}
            className={styles.bookRow}
            data-book-side={side}
            data-price={entry.price.toFixed(2)}
            onClick={() => props.onPickPrice(entry.price)}
        >
            <div
                className={styles.depthBar}
                style={{
                    width: `${(entry.quantity / maxQuantity) * 100}%`,
                    background: side === "bid" ? palette.upDim : palette.downDim,
                }}
            />
            <span className={`${styles.bookPrice} ${side === "bid" ? styles.up : styles.down}`}>
                {price(entry.price)}
            </span>
            <span className={styles.bookCell}>{quantity(entry.quantity)}</span>
            <span className={styles.mineMark}>{entry.mine > 0 ? "●" : ""}</span>
        </div>
    )
    return (
        <section className={styles.panel} data-region="order-book">
            <div className={styles.panelHead}>
                <span className={styles.panelTitle}>Book</span>
                <span>{props.depth?.symbol ?? ""}</span>
                <span className={styles.spacer} />
                <span>● mine</span>
            </div>
            <div className={styles.book}>
                <div className={styles.bookAsks}>
                    {[...asks].reverse().map((entry) => level("ask", entry))}
                </div>
                <div className={styles.spreadRow}>
                    <span className={styles.topAmber}>{price(props.lastPrice)}</span>
                    <span className={styles.dim}>spread {spread === null ? "—" : spread.toFixed(2)}</span>
                </div>
                <div className={styles.bookSide}>{bids.map((entry) => level("bid", entry))}</div>
            </div>
        </section>
    )
}

export interface TicketState {
    side: "BUY" | "SELL"
    orderType: "LIMIT" | "MARKET"
    quantity: string
    limitPrice: string
}

export function Ticket(props: {
    symbol: string
    state: TicketState
    onChange: (state: TicketState) => void
    onSubmit: () => void
    submitting: boolean
    status: React.ReactNode
}): React.ReactElement {
    const { state } = props
    const set = (patch: Partial<TicketState>) => props.onChange({ ...state, ...patch })
    return (
        <section className={styles.panel} data-region="ticket">
            <div className={styles.panelHead}>
                <span className={styles.panelTitle}>Ticket</span>
                <span>{props.symbol}</span>
            </div>
            <form
                className={styles.ticket}
                onSubmit={(event) => {
                    event.preventDefault()
                    props.onSubmit()
                }}
            >
                <div className={styles.ticketRow}>
                    <button
                        type="button"
                        className={`${styles.sideButton} ${state.side === "BUY" ? styles.sideBuyActive : ""}`}
                        onClick={() => set({ side: "BUY" })}
                    >
                        BUY
                    </button>
                    <button
                        type="button"
                        className={`${styles.sideButton} ${state.side === "SELL" ? styles.sideSellActive : ""}`}
                        onClick={() => set({ side: "SELL" })}
                    >
                        SELL
                    </button>
                </div>
                <div className={styles.ticketRow}>
                    <label className={styles.fieldLabel}>
                        Qty
                        <input
                            className={styles.input}
                            inputMode="numeric"
                            value={state.quantity}
                            onChange={(event) => set({ quantity: event.target.value.replace(/[^0-9]/g, "") })}
                            aria-label="Quantity"
                        />
                    </label>
                    <label className={styles.fieldLabel}>
                        {state.orderType === "LIMIT" ? "Limit" : "Price"}
                        <input
                            className={styles.input}
                            inputMode="decimal"
                            value={state.orderType === "LIMIT" ? state.limitPrice : "MKT"}
                            disabled={state.orderType === "MARKET"}
                            onChange={(event) =>
                                set({ limitPrice: event.target.value.replace(/[^0-9.]/g, "") })
                            }
                            aria-label="Limit price"
                        />
                    </label>
                </div>
                <div className={styles.ticketRow}>
                    <button
                        type="button"
                        className={`${styles.tab} ${state.orderType === "LIMIT" ? styles.tabActive : ""}`}
                        onClick={() => set({ orderType: "LIMIT" })}
                    >
                        Limit
                    </button>
                    <button
                        type="button"
                        className={`${styles.tab} ${state.orderType === "MARKET" ? styles.tabActive : ""}`}
                        onClick={() => set({ orderType: "MARKET" })}
                    >
                        Market
                    </button>
                </div>
                <button
                    type="submit"
                    className={state.side === "BUY" ? styles.submitBuy : styles.submitSell}
                    disabled={props.submitting}
                    data-testid="submit-order"
                >
                    {props.submitting ? "SENDING…" : `${state.side} ${state.quantity || 0} ${props.symbol}`}
                </button>
                <div className={styles.ticketStatus}>{props.status}</div>
            </form>
        </section>
    )
}

function TradeParty(props: { trade: Trade }): React.ReactElement {
    const { trade } = props
    const buyer = trade.buyerName ?? "MKT"
    const seller = trade.sellerName ?? "MKT"
    return (
        <span>
            <span className={trade.buyerName ? styles.up : styles.faint}>{buyer}</span>
            <span className={styles.faint}> ← </span>
            <span className={trade.sellerName ? styles.down : styles.faint}>{seller}</span>
        </span>
    )
}

export function Tape(props: { traderTape: Trade[]; allTape: Trade[] }): React.ReactElement {
    const [view, setView] = useState<"desk" | "all">("desk")
    const trades = view === "desk" ? props.traderTape : props.allTape
    const fresh = useFreshIds(trades.map((trade) => trade.id))
    return (
        <section className={styles.panel} data-region="tape">
            <div className={styles.panelHead}>
                <span className={styles.panelTitle}>Tape</span>
                <button
                    type="button"
                    className={`${styles.tab} ${view === "desk" ? styles.tabActive : ""}`}
                    onClick={() => setView("desk")}
                >
                    Desk fills
                </button>
                <button
                    type="button"
                    className={`${styles.tab} ${view === "all" ? styles.tabActive : ""}`}
                    onClick={() => setView("all")}
                >
                    All prints
                </button>
            </div>
            <div className={styles.panelScroll}>
                {trades.length === 0 ? (
                    <div className={styles.empty}>
                        No trader fills yet. Place an order: every desk sees it here.
                    </div>
                ) : (
                    <table className={styles.table}>
                        <colgroup>
                            <col style={{ width: "20%" }} />
                            <col style={{ width: "13%" }} />
                            <col style={{ width: "12%" }} />
                            <col style={{ width: "18%" }} />
                            <col style={{ width: "37%" }} />
                        </colgroup>
                        <thead>
                            <tr>
                                <th>Time</th>
                                <th>Sym</th>
                                <th>Qty</th>
                                <th>Px</th>
                                <th>Buyer ← Seller</th>
                            </tr>
                        </thead>
                        <tbody>
                            {trades.map((trade) => (
                                <tr
                                    key={trade.id}
                                    className={`${fresh.has(trade.id) ? styles.freshRow : ""} ${trade.mine ? styles.mineRow : ""}`}
                                >
                                    <td className={styles.faint}>{clock(trade.time)}</td>
                                    <td className={styles.symbol}>{trade.symbol}</td>
                                    <td>{quantity(trade.quantity)}</td>
                                    <td className={trade.aggressorSide === "BUY" ? styles.up : styles.down}>
                                        {price(trade.price)}
                                    </td>
                                    <td>
                                        <TradeParty trade={trade} />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </section>
    )
}

export function Blotter(props: {
    orders: Order[]
    trades: Trade[]
    positions: Position[]
    onCancel: (orderId: string) => void
}): React.ReactElement {
    const [view, setView] = useState<"orders" | "fills" | "positions">("orders")
    const freshTrades = useFreshIds(props.trades.map((trade) => trade.id))
    const totalPnl = props.positions.reduce(
        (sum, position) => sum + position.realizedPnl + position.unrealizedPnl,
        0,
    )
    return (
        <section className={styles.panel} data-region="blotter">
            <div className={styles.panelHead}>
                <span className={styles.panelTitle}>Blotter</span>
                {(["orders", "fills", "positions"] as const).map((name) => (
                    <button
                        key={name}
                        type="button"
                        className={`${styles.tab} ${view === name ? styles.tabActive : ""}`}
                        onClick={() => setView(name)}
                    >
                        {name}
                    </button>
                ))}
                <span className={styles.spacer} />
                <span>
                    P&amp;L <span className={styles[tone(totalPnl)]}>{signed(totalPnl)}</span>
                </span>
            </div>
            <div className={styles.panelScroll}>
                {view === "orders" ? (
                    props.orders.length === 0 ? (
                        <div className={styles.empty}>No orders yet.</div>
                    ) : (
                        <table className={styles.table}>
                            <colgroup>
                                <col style={{ width: "19%" }} />
                                <col style={{ width: "13%" }} />
                                <col style={{ width: "13%" }} />
                                <col style={{ width: "17%" }} />
                                <col style={{ width: "17%" }} />
                                <col style={{ width: "21%" }} />
                            </colgroup>
                            <thead>
                                <tr>
                                    <th>Time</th>
                                    <th>Sym</th>
                                    <th>Side</th>
                                    <th>Filled</th>
                                    <th>Px</th>
                                    <th>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {props.orders.map((order) => (
                                    <tr key={order.id}>
                                        <td className={styles.faint}>{clock(order.createdTime)}</td>
                                        <td className={styles.symbol}>{order.symbol}</td>
                                        <td className={order.side === "BUY" ? styles.up : styles.down}>
                                            {order.side}
                                        </td>
                                        <td>
                                            {order.filledQuantity === order.quantity
                                                ? quantity(order.quantity)
                                                : `${compact(order.filledQuantity)}/${compact(order.quantity)}`}
                                        </td>
                                        <td>
                                            {order.averageFillPrice
                                                ? price(order.averageFillPrice)
                                                : order.orderType === "MARKET"
                                                  ? "MKT"
                                                  : price(order.limitPrice)}
                                        </td>
                                        <td>
                                            {order.status === "OPEN" ? (
                                                <>
                                                    <span className={styles.topAmber}>WORK </span>
                                                    <button
                                                        type="button"
                                                        className={styles.cancelButton}
                                                        onClick={() => props.onCancel(order.id)}
                                                    >
                                                        CXL
                                                    </button>
                                                </>
                                            ) : (
                                                <span
                                                    className={
                                                        order.status === "FILLED" ? styles.up : styles.faint
                                                    }
                                                >
                                                    {order.status === "CANCELLED" ? "CXLD" : order.status}
                                                </span>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )
                ) : view === "fills" ? (
                    props.trades.length === 0 ? (
                        <div className={styles.empty}>No fills yet.</div>
                    ) : (
                        <table className={styles.table}>
                            <colgroup>
                                <col style={{ width: "20%" }} />
                                <col style={{ width: "14%" }} />
                                <col style={{ width: "12%" }} />
                                <col style={{ width: "16%" }} />
                                <col style={{ width: "16%" }} />
                                <col style={{ width: "22%" }} />
                            </colgroup>
                            <thead>
                                <tr>
                                    <th>Time</th>
                                    <th>Sym</th>
                                    <th>Side</th>
                                    <th>Qty</th>
                                    <th>Px</th>
                                    <th>Contra</th>
                                </tr>
                            </thead>
                            <tbody>
                                {props.trades.map((trade) => (
                                    <tr
                                        key={trade.id}
                                        className={freshTrades.has(trade.id) ? styles.freshRow : ""}
                                    >
                                        <td className={styles.faint}>{clock(trade.time)}</td>
                                        <td className={styles.symbol}>{trade.symbol}</td>
                                        <td className={trade.mySide === "BUY" ? styles.up : styles.down}>
                                            {trade.mySide}
                                        </td>
                                        <td>{quantity(trade.quantity)}</td>
                                        <td>{price(trade.price)}</td>
                                        <td className={styles.dim}>
                                            {(trade.mySide === "BUY" ? trade.sellerName : trade.buyerName) ??
                                                "MKT"}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )
                ) : props.positions.length === 0 ? (
                    <div className={styles.empty}>Flat. No positions.</div>
                ) : (
                    <table className={styles.table}>
                        <thead>
                            <tr>
                                <th>Sym</th>
                                <th>Pos</th>
                                <th>Avg</th>
                                <th>Last</th>
                                <th>P&amp;L</th>
                            </tr>
                        </thead>
                        <tbody>
                            {props.positions.map((position) => {
                                const pnl = position.realizedPnl + position.unrealizedPnl
                                return (
                                    <tr key={position.symbol}>
                                        <td className={styles.symbol}>{position.symbol}</td>
                                        <td className={styles[tone(position.quantity)]}>
                                            {signed(position.quantity, 0)}
                                        </td>
                                        <td>{price(position.averageCost)}</td>
                                        <td>{price(position.lastPrice)}</td>
                                        <td className={styles[tone(pnl)]}>{signed(pnl)}</td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                )}
            </div>
        </section>
    )
}

export function NewsCrawl(props: { news: Snapshot["news"] }): React.ReactElement {
    const items = props.news.length > 0 ? props.news : []
    // The track holds the list twice so the loop is seamless at -50%.
    const track = [...items, ...items]
    return (
        <div className={styles.newsBar} data-region="news" data-design-volatile>
            <span className={styles.newsLabel}>NEWS</span>
            <div className={styles.newsTrack} key={items.map((item) => item.id).join("|")}>
                {track.map((item, index) => (
                    <span key={`${item.id}-${index}`} className={styles.newsItem}>
                        <span className={styles.newsTime}>{clock(item.time)}</span>
                        {item.symbol ? <span className={styles.newsSymbol}>{item.symbol}</span> : null}
                        <span
                            className={
                                item.sentiment > 0
                                    ? styles.up
                                    : item.sentiment < 0
                                      ? styles.down
                                      : styles.flat
                            }
                        >
                            {item.sentiment > 0 ? "▲ " : item.sentiment < 0 ? "▼ " : "■ "}
                        </span>
                        {item.headline}
                    </span>
                ))}
            </div>
        </div>
    )
}

export function HandlePrompt(props: { onSave: (handle: string) => Promise<void> }): React.ReactElement {
    const [handle, setHandle] = useState("")
    const [error, setError] = useState<string>()
    const [saving, setSaving] = useState(false)
    return (
        <div className={styles.overlay}>
            <form
                className={styles.dialog}
                onSubmit={(event) => {
                    event.preventDefault()
                    const trimmed = handle.trim()
                    if (trimmed.length < 2 || trimmed.length > 24) {
                        setError("2 to 24 characters.")
                        return
                    }
                    setSaving(true)
                    props.onSave(trimmed).catch((caught: unknown) => {
                        setError(caught instanceof Error ? caught.message : "Could not save.")
                        setSaving(false)
                    })
                }}
            >
                <div className={styles.dialogTitle}>PICK YOUR TRADER HANDLE</div>
                <div className={styles.dim}>
                    Other desks see this name on the tape when you trade. Your email is never shown.
                </div>
                <input
                    className={styles.input}
                    autoFocus
                    value={handle}
                    maxLength={24}
                    placeholder="e.g. Ava K"
                    onChange={(event) => setHandle(event.target.value)}
                    aria-label="Trader handle"
                />
                {error ? <div className={styles.errorLine}>{error}</div> : null}
                <button type="submit" className={styles.submitBuy} disabled={saving}>
                    {saving ? "SAVING…" : "START TRADING"}
                </button>
            </form>
        </div>
    )
}
