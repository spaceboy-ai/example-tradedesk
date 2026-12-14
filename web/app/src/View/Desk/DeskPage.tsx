import { gql } from "@apollo/client"
import React, { useEffect, useMemo, useState } from "react"
import {
    useCancelMarketOrderMutation,
    useCurrentUserQuery,
    useDeskFeedQuery,
    usePlaceMarketOrderMutation,
    useUpdateUserMutation,
} from "../../generated/graphql/types"
import { runtime } from "../../Config/Runtime"
import { useLive } from "../../Live/useLive"
import { CandleChart } from "./CandleChart"
import { clock, compact, price, quantity, signed, tone } from "./deskFormat"
import {
    Blotter,
    HandlePrompt,
    NewsCrawl,
    OrderBook,
    Tape,
    Ticket,
    TicketState,
    Watchlist,
} from "./DeskPanels"
import * as styles from "./DeskPage.styles.css"

/** Without live updates the desk polls this often; each read also advances the simulated market. */
const POLL_MS = 1000
/**
 * With live updates on, traders' orders and fills arrive as live events
 * (docs/live.md); this slow read only keeps the simulated market (which
 * advances on reads) moving while nobody trades.
 */
const LIVE_IDLE_POLL_MS = 10_000

interface LiveQuoteRow {
    __typename?: string
    id: string
}

const LIVE_QUOTE_FRAGMENT = gql`
    fragment LiveQuote on MarketQuote {
        id
        symbol
        lastPrice
        change
        changePercent
        bid
        ask
        dayHigh
        dayLow
        volume
        tickDirection
    }
`

function readSelectedSymbol(): string {
    try {
        return window.localStorage.getItem("desk.symbol") ?? "AUR7"
    } catch {
        return "AUR7"
    }
}

/**
 * The trading desk: one dark terminal over the simulated market. It follows
 * two live topics: "market" (app-wide; quotes arrive with the change) and
 * "orders" (the trader's own blotter). Until the live stream connects (or if
 * live updates are off) it polls DeskFeed every second.
 */
export default function DeskPage(): React.ReactElement {
    const [symbol, setSymbol] = useState(readSelectedSymbol)
    const [ticket, setTicket] = useState<TicketState>({
        side: "BUY",
        orderType: "LIMIT",
        quantity: "100",
        limitPrice: "",
    })
    const [status, setStatus] = useState<React.ReactNode>(null)
    const [now, setNow] = useState(() => new Date())
    const [lastUpdate, setLastUpdate] = useState<number>(0)
    // ?view=chart: the chart and book on their own (a torn-off chart window).
    const [focus] = useState(() => new URLSearchParams(window.location.search).get("view") === "chart")

    const [liveConnected, setLiveConnected] = useState(false)
    const feed = useDeskFeedQuery({
        variables: { symbol },
        pollInterval: liveConnected ? LIVE_IDLE_POLL_MS : POLL_MS,
        fetchPolicy: "network-only",
        nextFetchPolicy: "network-only",
        notifyOnNetworkStatusChange: false,
    })
    const currentUser = useCurrentUserQuery()
    const [updateUser] = useUpdateUserMutation()
    const [placeOrder, placeState] = usePlaceMarketOrderMutation()
    const [cancelOrder] = useCancelMarketOrderMutation()

    useLive([{ key: "market" }, { key: "orders" }], {
        onChanged: () => {
            setLiveConnected(true)
            void feed.refetch()
        },
        // The market change carries the new quotes: move the watchlist at
        // once, then refetch the book, tape and blotter.
        onRows: ({ data }) => {
            setLiveConnected(true)
            const quotes = (data as { marketSnapshot?: { quotes?: LiveQuoteRow[] } } | null)?.marketSnapshot
                ?.quotes
            for (const row of quotes ?? []) {
                runtime.apolloClient.cache.writeFragment({
                    id: runtime.apolloClient.cache.identify({ ...row, __typename: "MarketQuote" }),
                    fragment: LIVE_QUOTE_FRAGMENT,
                    data: { ...row, __typename: "MarketQuote" },
                })
            }
            void feed.refetch()
        },
    })

    useEffect(() => {
        const timer = window.setInterval(() => setNow(new Date()), 1000)
        return () => window.clearInterval(timer)
    }, [])

    useEffect(() => {
        try {
            window.localStorage.setItem("desk.symbol", symbol)
        } catch {
            // Remembering the symbol is a convenience only.
        }
    }, [symbol])

    const data = feed.data ?? feed.previousData
    useEffect(() => {
        if (feed.data !== undefined) {
            setLastUpdate(Date.now())
        }
    }, [feed.data])
    const snapshot = data?.marketSnapshot
    const quotes = useMemo(() => snapshot?.quotes ?? [], [snapshot])
    const quote = quotes.find((entry) => entry.symbol === symbol)
    const depth = data?.marketDepth?.symbol === symbol ? data.marketDepth : undefined

    // Seed the ticket's limit price from the touch when the instrument changes.
    useEffect(() => {
        if (quote !== undefined) {
            setTicket((current) =>
                current.limitPrice === ""
                    ? {
                          ...current,
                          limitPrice: (current.side === "BUY" ? quote.bid : quote.ask)?.toFixed(2) ?? "",
                      }
                    : current,
            )
        }
    }, [quote, symbol])

    const user = currentUser.data?.currentUser
    const rawName = user?.displayName ?? ""
    const needsHandle = user !== undefined && (rawName.trim() === "" || rawName.includes("@"))
    const handle = rawName.includes("@") ? rawName.split("@")[0] : rawName

    const selectSymbol = (next: string): void => {
        setSymbol(next)
        const nextQuote = quotes.find((entry) => entry.symbol === next)
        setTicket((current) => ({
            ...current,
            limitPrice: (current.side === "BUY" ? nextQuote?.bid : nextQuote?.ask)?.toFixed(2) ?? "",
        }))
    }

    const submit = async (): Promise<void> => {
        const quantityValue = Number(ticket.quantity)
        const limitValue = Number(ticket.limitPrice)
        if (!(quantityValue > 0)) {
            setStatus(<span className={styles.errorLine}>Enter a quantity.</span>)
            return
        }
        if (ticket.orderType === "LIMIT" && !(limitValue > 0)) {
            setStatus(<span className={styles.errorLine}>Enter a limit price.</span>)
            return
        }
        try {
            const result = await placeOrder({
                variables: {
                    input: {
                        idempotencyKey: crypto.randomUUID(),
                        symbol,
                        side: ticket.side,
                        orderType: ticket.orderType,
                        quantity: quantityValue,
                        limitPrice: ticket.orderType === "LIMIT" ? limitValue : undefined,
                    },
                },
            })
            const order = result.data?.placeMarketOrder.order
            if (order !== undefined) {
                const tone = order.side === "BUY" ? styles.up : styles.down
                setStatus(
                    <span>
                        <span className={tone}>{order.side}</span> {order.symbol}{" "}
                        {order.status === "FILLED"
                            ? `FILLED ${quantity(order.filledQuantity)} @ ${price(order.averageFillPrice)}`
                            : order.status === "OPEN"
                              ? `WORKING ${quantity(order.quantity - order.filledQuantity)} @ ${price(order.limitPrice)}${order.filledQuantity > 0 ? ` (${quantity(order.filledQuantity)} filled)` : ""}`
                              : `${order.status} (${quantity(order.filledQuantity)} filled)`}
                    </span>,
                )
            }
            void feed.refetch()
        } catch (caught) {
            setStatus(
                <span className={styles.errorLine}>
                    {caught instanceof Error ? caught.message : "Order refused."}
                </span>,
            )
        }
    }

    const chartPanel = (
        <section className={styles.panel} data-region="chart">
            <div className={styles.symbolStrip}>
                {quotes.map((entry) => (
                    <button
                        type="button"
                        key={entry.symbol}
                        className={`${styles.stripItem} ${entry.symbol === symbol ? styles.rowSelected : ""}`}
                        onClick={() => selectSymbol(entry.symbol)}
                    >
                        <span className={styles.symbol}>{entry.symbol}</span>
                        <span className={styles[tone(entry.changePercent)]}>{price(entry.lastPrice)}</span>
                    </button>
                ))}
            </div>
            <div className={styles.quoteStrip}>
                <span className={styles.bigSymbol}>{symbol}</span>
                <span className={styles.bigName}>{quote?.name ?? depth?.name ?? ""}</span>
                <span className={`${styles.bigPrice} ${styles[tone(quote?.tickDirection ?? 0)]}`}>
                    {price(quote?.lastPrice)}
                </span>
                {quote ? (
                    <>
                        <span className={styles[tone(quote.change)]}>
                            {signed(quote.change)} {signed(quote.changePercent)}%
                        </span>
                        <span>
                            <span className={styles.statLabel}>HI</span>
                            {price(quote.dayHigh)}
                        </span>
                        <span>
                            <span className={styles.statLabel}>LO</span>
                            {price(quote.dayLow)}
                        </span>
                        <span>
                            <span className={styles.statLabel}>VOL</span>
                            {compact(quote.volume)}
                        </span>
                        <span>
                            <span className={styles.statLabel}>{quote.sector.toUpperCase()}</span>
                        </span>
                    </>
                ) : null}
            </div>
            <CandleChart
                candles={depth?.candles ?? []}
                lastPrice={quote?.lastPrice ?? null}
                candleSeconds={depth?.candleSeconds ?? 10}
            />
        </section>
    )
    const orderBook = (
        <OrderBook
            depth={depth}
            lastPrice={quote?.lastPrice ?? null}
            onPickPrice={(picked) =>
                setTicket((current) => ({
                    ...current,
                    orderType: "LIMIT",
                    limitPrice: picked.toFixed(2),
                }))
            }
        />
    )

    const stale =
        lastUpdate > 0 && now.getTime() - lastUpdate > (liveConnected ? LIVE_IDLE_POLL_MS + 5000 : 5000)

    return (
        <div className={styles.desk} data-region="desk">
            <header className={styles.topBar}>
                <span className={styles.brand}>KESTREL</span>
                <span className={styles.topAmber}>DESK</span>
                <span className={styles.simTag}>Simulated market · made-up instruments</span>
                {quote ? (
                    <span className={styles.topQuote}>
                        <span className={styles.topLabel}>{quote.symbol} </span>
                        <span className={styles[tone(quote.change)]}>
                            {price(quote.lastPrice)} {signed(quote.change)} ({signed(quote.changePercent)}%)
                        </span>
                    </span>
                ) : null}
                <span className={styles.spacer} />
                <span>
                    <span className={stale || feed.error ? styles.staleDot : styles.liveDot} />
                    <span className={styles.topLabel}>
                        {feed.error ? "RECONNECTING" : stale ? "DELAYED" : "LIVE"}
                    </span>
                </span>
                <span>
                    <span className={styles.topLabel}>TICK </span>
                    <span className={styles.topValue}>{snapshot?.tick ?? "—"}</span>
                </span>
                {handle ? (
                    <span>
                        <span className={styles.topLabel}>TRADER </span>
                        <span className={styles.topAmber}>{handle.toUpperCase()}</span>
                    </span>
                ) : null}
                <span className={styles.topValue}>{clock(now)}</span>
            </header>
            <NewsCrawl news={snapshot?.news ?? []} />
            {focus ? (
                <div className={styles.focusBody}>
                    {chartPanel}
                    {orderBook}
                </div>
            ) : (
                <div className={styles.body}>
                    <div className={styles.watchlistWide}>
                        <Watchlist quotes={quotes} selected={symbol} onSelect={selectSymbol} />
                    </div>
                    <div className={styles.right}>
                        <div className={styles.upper}>
                            {chartPanel}
                            <div className={styles.stack}>
                                {orderBook}
                                <Ticket
                                    symbol={symbol}
                                    state={ticket}
                                    onChange={setTicket}
                                    onSubmit={() => void submit()}
                                    submitting={placeState.loading}
                                    status={status}
                                />
                            </div>
                        </div>
                        <div className={styles.lower}>
                            <Tape traderTape={snapshot?.traderTape ?? []} allTape={snapshot?.tape ?? []} />
                            <Blotter
                                orders={data?.myMarketOrders ?? []}
                                trades={data?.myMarketTrades ?? []}
                                positions={data?.myMarketPositions ?? []}
                                onCancel={(orderId) => {
                                    void cancelOrder({ variables: { input: { orderId } } }).then(() =>
                                        feed.refetch(),
                                    )
                                }}
                            />
                        </div>
                    </div>
                </div>
            )}
            {needsHandle && user ? (
                <HandlePrompt
                    onSave={async (name) => {
                        await updateUser({
                            variables: {
                                input: {
                                    objectId: user.id,
                                    idempotencyKey: crypto.randomUUID(),
                                    fields: { displayName: name },
                                },
                            },
                        })
                        await currentUser.refetch()
                    }}
                />
            ) : null}
            {!data && feed.loading ? (
                <div className={styles.overlay}>CONNECTING TO THE SIMULATED MARKET…</div>
            ) : null}
        </div>
    )
}
