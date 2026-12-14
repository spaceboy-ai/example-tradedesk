import { globalStyle, keyframes, style, styleVariants } from "@vanilla-extract/css"

// The desk is a terminal: its own dense palette on near-black, one amber
// accent (the brand), green/red for ticks. Monospace everywhere numbers live.
export const palette = {
    ground: "#07090c",
    panel: "#0c1015",
    panelHead: "#121821",
    rule: "#1d2530",
    ruleStrong: "#2a3440",
    ink: "#d7dee7",
    inkDim: "#7d8a99",
    inkFaint: "#4f5b69",
    amber: "#ff9f1a",
    amberDim: "#7a4c0c",
    up: "#22d37a",
    upDim: "rgba(34, 211, 122, 0.16)",
    down: "#ff4d5e",
    downDim: "rgba(255, 77, 94, 0.16)",
    blue: "#4ea1ff",
}

const mono = `"JetBrains Mono", "SF Mono", "Menlo", "Consolas", ui-monospace, monospace`

export const desk = style({
    position: "relative",
    display: "grid",
    gridTemplateRows: "30px 24px minmax(0, 1fr)",
    // The minimal shell's top bar is 56px; the desk owns the rest of the screen.
    height: "calc(100vh - 56px)",
    background: palette.ground,
    color: palette.ink,
    fontFamily: mono,
    fontSize: 11.5,
    lineHeight: 1.35,
    fontVariantNumeric: "tabular-nums",
    overflow: "hidden",
})

export const topBar = style({
    display: "flex",
    alignItems: "center",
    gap: 14,
    padding: "0 10px",
    background: palette.panelHead,
    borderBottom: `1px solid ${palette.ruleStrong}`,
    whiteSpace: "nowrap",
    overflow: "hidden",
})

export const brand = style({
    color: palette.ground,
    background: palette.amber,
    fontWeight: 800,
    letterSpacing: "0.08em",
    padding: "1px 6px",
})

export const topLabel = style({ color: palette.inkDim })
export const topValue = style({ color: palette.ink })
export const topAmber = style({ color: palette.amber, fontWeight: 700 })
export const spacer = style({ flex: 1 })
export const topQuote = style({ "@media": { "screen and (max-width: 1100px)": { display: "none" } } })

export const simTag = style({
    fontSize: 9.5,
    letterSpacing: "0.08em",
    color: palette.inkDim,
    border: `1px solid ${palette.rule}`,
    padding: "0 5px",
    textTransform: "uppercase",
})

export const liveDot = style({
    display: "inline-block",
    width: 7,
    height: 7,
    borderRadius: 7,
    background: palette.up,
    marginRight: 5,
    boxShadow: `0 0 6px ${palette.up}`,
})

export const staleDot = style([liveDot, { background: palette.amber, boxShadow: `0 0 6px ${palette.amber}` }])

const crawl = keyframes({
    from: { transform: "translateX(0)" },
    to: { transform: "translateX(-50%)" },
})

export const newsBar = style({
    position: "relative",
    display: "flex",
    alignItems: "center",
    overflow: "hidden",
    background: "#0a0d11",
    borderBottom: `1px solid ${palette.rule}`,
})

export const newsLabel = style({
    zIndex: 1,
    flex: "none",
    padding: "0 8px",
    height: "100%",
    display: "flex",
    alignItems: "center",
    background: palette.amber,
    color: palette.ground,
    fontWeight: 800,
    letterSpacing: "0.06em",
})

export const newsTrack = style({
    display: "flex",
    gap: 36,
    whiteSpace: "nowrap",
    paddingLeft: 24,
    animation: `${crawl} 90s linear infinite`,
})

export const newsItem = style({ color: palette.ink })
export const newsTime = style({ color: palette.inkFaint, marginRight: 6 })
export const newsSymbol = style({ color: palette.amber, marginRight: 6, fontWeight: 700 })

export const body = style({
    display: "grid",
    gridTemplateColumns: "minmax(250px, 22%) minmax(0, 1fr)",
    minHeight: 0,
    gap: 1,
    background: palette.rule,
    "@media": {
        // A narrow window (three desks side by side, a phone): the monitor
        // becomes a symbol strip above the chart.
        "screen and (max-width: 820px)": {
            gridTemplateColumns: "minmax(0, 1fr)",
            gridTemplateRows: "minmax(0, 1fr)",
        },
    },
})

export const symbolStrip = style({
    display: "none",
    "@media": {
        "screen and (max-width: 820px)": {
            display: "flex",
            gap: 1,
            overflowX: "auto",
            background: palette.rule,
            scrollbarWidth: "none",
        },
    },
})

export const stripItem = style({
    flex: "none",
    display: "grid",
    gap: 0,
    padding: "3px 8px",
    background: palette.panel,
    cursor: "pointer",
    border: "none",
    font: "inherit",
    color: palette.ink,
    textAlign: "left",
})

export const watchlistWide = style({
    display: "flex",
    minHeight: 0,
    "@media": { "screen and (max-width: 820px)": { display: "none" } },
})

export const focusBody = style({
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) clamp(260px, 26%, 420px)",
    minHeight: 0,
    gap: 1,
    background: palette.rule,
})

export const right = style({
    display: "grid",
    gridTemplateRows: "minmax(0, 58fr) minmax(0, 42fr)",
    minHeight: 0,
    gap: 1,
})

export const upper = style({
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) clamp(210px, 24%, 320px)",
    minHeight: 0,
    gap: 1,
    "@media": { "screen and (max-width: 820px)": { gridTemplateColumns: "minmax(0, 1fr) 200px" } },
})

export const lower = style({
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
    minHeight: 0,
    gap: 1,
})

export const stack = style({
    display: "grid",
    gridTemplateRows: "minmax(0, 1fr) auto",
    minHeight: 0,
    gap: 1,
})

export const panel = style({
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    minWidth: 0,
    background: palette.panel,
})

export const panelHead = style({
    flex: "none",
    display: "flex",
    alignItems: "center",
    gap: 10,
    height: 22,
    padding: "0 8px",
    background: palette.panelHead,
    borderBottom: `1px solid ${palette.rule}`,
    color: palette.inkDim,
    fontSize: 10,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    whiteSpace: "nowrap",
})

export const panelTitle = style({ color: palette.amber, fontWeight: 700 })

export const panelScroll = style({
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    overflowX: "hidden",
    scrollbarWidth: "thin",
    scrollbarColor: `${palette.ruleStrong} transparent`,
})

export const table = style({
    width: "100%",
    borderCollapse: "collapse",
    tableLayout: "fixed",
})

globalStyle(`${table} th`, {
    position: "sticky",
    top: 0,
    background: palette.panel,
    color: palette.inkFaint,
    fontWeight: 500,
    fontSize: 10,
    textAlign: "right",
    padding: "3px 4px",
    borderBottom: `1px solid ${palette.rule}`,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
})

globalStyle(`${table} td`, {
    padding: "2px 4px",
    textAlign: "right",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    borderBottom: `1px solid #10151c`,
})

globalStyle(`${table} th:first-child, ${table} td:first-child`, { textAlign: "left" })

export const row = style({ cursor: "pointer", selectors: { "&:hover": { background: "#121a24" } } })
export const rowSelected = style({ background: "#1a2433", boxShadow: `inset 2px 0 0 ${palette.amber}` })

export const symbol = style({ color: palette.amber, fontWeight: 700 })
export const dim = style({ color: palette.inkDim })
export const faint = style({ color: palette.inkFaint })
export const up = style({ color: palette.up })
export const down = style({ color: palette.down })
export const flat = style({ color: palette.ink })

const flashUpFrames = keyframes({
    from: { background: "rgba(34, 211, 122, 0.45)" },
    to: { background: "transparent" },
})
const flashDownFrames = keyframes({
    from: { background: "rgba(255, 77, 94, 0.45)" },
    to: { background: "transparent" },
})
const flashNewFrames = keyframes({
    "0%": { background: "rgba(255, 159, 26, 0.55)" },
    "100%": { background: "transparent" },
})

export const flash = styleVariants({
    up: { animation: `${flashUpFrames} 0.9s ease-out` },
    down: { animation: `${flashDownFrames} 0.9s ease-out` },
    none: {},
})

export const freshRow = style({ animation: `${flashNewFrames} 2.4s ease-out` })

export const mineRow = style({ background: "rgba(255, 159, 26, 0.07)" })

// Chart
export const chartWrap = style({ position: "relative", flex: 1, minHeight: 0 })
export const chartSvg = style({
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    display: "block",
})

export const quoteStrip = style({
    flex: "none",
    display: "flex",
    alignItems: "baseline",
    gap: 14,
    padding: "6px 10px 4px",
    borderBottom: `1px solid ${palette.rule}`,
    whiteSpace: "nowrap",
    overflow: "hidden",
})

export const bigSymbol = style({ fontSize: 18, fontWeight: 800, color: palette.amber })
export const bigName = style({ color: palette.inkDim, overflow: "hidden", textOverflow: "ellipsis" })
export const bigPrice = style({ fontSize: 22, fontWeight: 700 })
export const statLabel = style({ color: palette.inkFaint, marginRight: 4 })

// Order book
export const book = style({
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
})
export const bookSide = style({
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
})
export const bookAsks = style([bookSide, { justifyContent: "flex-end" }])

export const bookRow = style({
    position: "relative",
    display: "grid",
    gridTemplateColumns: "1fr 1fr 22px",
    padding: "1px 8px",
    cursor: "pointer",
    selectors: { "&:hover": { background: "#121a24" } },
})

export const depthBar = style({ position: "absolute", top: 1, bottom: 1, right: 0, pointerEvents: "none" })
export const bookCell = style({ position: "relative", textAlign: "right" })
export const bookPrice = style({ position: "relative", fontWeight: 600 })
export const mineMark = style({
    position: "relative",
    color: palette.amber,
    textAlign: "right",
    fontWeight: 700,
})

export const spreadRow = style({
    display: "flex",
    justifyContent: "space-between",
    padding: "3px 8px",
    borderTop: `1px solid ${palette.rule}`,
    borderBottom: `1px solid ${palette.rule}`,
    background: "#0f141b",
})

// Ticket
export const ticket = style({ display: "grid", gap: 6, padding: 8 })
export const ticketRow = style({ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 })

export const sideButton = style({
    font: "inherit",
    fontWeight: 800,
    letterSpacing: "0.08em",
    padding: "6px 0",
    border: `1px solid ${palette.ruleStrong}`,
    background: "transparent",
    color: palette.inkDim,
    cursor: "pointer",
})

export const sideBuyActive = style({ background: palette.up, color: "#04140b", borderColor: palette.up })
export const sideSellActive = style({ background: palette.down, color: "#1a0407", borderColor: palette.down })

export const fieldLabel = style({
    display: "grid",
    gap: 2,
    color: palette.inkFaint,
    fontSize: 10,
    textTransform: "uppercase",
})

export const input = style({
    font: "inherit",
    fontSize: 13,
    color: palette.ink,
    background: "#06080b",
    border: `1px solid ${palette.ruleStrong}`,
    padding: "4px 6px",
    width: "100%",
    boxSizing: "border-box",
    outline: "none",
    selectors: { "&:focus": { borderColor: palette.amber } },
})

export const submit = style({
    font: "inherit",
    fontWeight: 800,
    letterSpacing: "0.06em",
    padding: "7px 0",
    border: "none",
    cursor: "pointer",
    selectors: { "&:disabled": { opacity: 0.5, cursor: "default" } },
})

export const submitBuy = style([submit, { background: palette.up, color: "#04140b" }])
export const submitSell = style([submit, { background: palette.down, color: "#1a0407" }])

export const ticketStatus = style({
    minHeight: 15,
    fontSize: 10.5,
    color: palette.inkDim,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
})

// Tabs
export const tab = style({
    font: "inherit",
    fontSize: 10,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    background: "transparent",
    border: "none",
    color: palette.inkFaint,
    cursor: "pointer",
    padding: "0 2px",
    height: "100%",
})

export const tabActive = style({
    color: palette.amber,
    fontWeight: 700,
    boxShadow: `inset 0 -2px 0 ${palette.amber}`,
})

export const cancelButton = style({
    font: "inherit",
    fontSize: 10,
    color: palette.down,
    background: "transparent",
    border: `1px solid ${palette.downDim}`,
    cursor: "pointer",
    padding: "0 4px",
})

export const badge = style({ fontSize: 10, fontWeight: 700 })

// Handle prompt
export const overlay = style({
    position: "absolute",
    inset: 0,
    zIndex: 10,
    display: "grid",
    placeItems: "center",
    background: "rgba(3, 5, 8, 0.82)",
})

export const dialog = style({
    width: "min(360px, calc(100% - 32px))",
    display: "grid",
    gap: 10,
    padding: 16,
    background: palette.panel,
    border: `1px solid ${palette.amberDim}`,
    boxShadow: `0 0 0 1px ${palette.rule}, 0 20px 60px rgba(0,0,0,0.6)`,
})

export const dialogTitle = style({
    color: palette.amber,
    fontWeight: 800,
    letterSpacing: "0.06em",
    fontSize: 13,
})

export const empty = style({ padding: "14px 10px", color: palette.inkFaint })

export const errorLine = style({ color: palette.down })

globalStyle(`${desk} *`, { boxSizing: "border-box" })
