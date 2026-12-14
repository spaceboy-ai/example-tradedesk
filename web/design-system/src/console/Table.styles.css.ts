import { globalStyle, style } from "@vanilla-extract/css"
import { atDrawer, ck, inDirection } from "./consoleTheme.css"

export const wrap = style({ margin: 0, background: ck.surface, minWidth: 0 })
export const wrapFramed = style({
    border: `1px solid ${ck.line}`,
    borderRadius: ck.radius.md,
    overflow: "hidden",
})
// With a direction: the frame takes its outline width and shadow.
globalStyle(`${inDirection} ${wrapFramed}`, {
    borderWidth: "var(--sb-outline-width)",
    boxShadow: "var(--sb-shadow)",
})

export const table = style({ width: "100%", borderCollapse: "collapse", fontVariantNumeric: "tabular-nums" })

globalStyle(`${table} th`, {
    padding: "10px 16px",
    textAlign: "left",
    font: `600 10px/1.3 ${ck.mono}`,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: ck.quiet,
    borderBottom: `1px solid ${ck.line}`,
    whiteSpace: "nowrap",
    background: "transparent",
})
globalStyle(`${table} th button`, {
    all: "unset",
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
})
globalStyle(`${table} th button:focus-visible`, { outline: `2px solid ${ck.focus}`, outlineOffset: "2px" })
globalStyle(`${table} th button:hover, ${table} th[aria-sort]`, { color: ck.ink })
globalStyle(`${table} td`, {
    padding: "10px 16px",
    borderBottom: `1px solid ${ck.line}`,
    whiteSpace: "nowrap",
    verticalAlign: "middle",
    color: ck.ink,
    fontVariantNumeric: "tabular-nums lining-nums",
})
globalStyle(`${table} tbody tr:last-child td`, { borderBottom: 0 })
globalStyle(`${table} tbody tr[data-clickable="true"]`, { cursor: "pointer" })
globalStyle(`${table} tbody tr[data-clickable="true"]:hover td`, { background: ck.side })
globalStyle(`${table} a`, { fontWeight: 600, textDecoration: "none" })
globalStyle(`${table} a:hover`, { textDecoration: "underline", textDecorationColor: ck.accent })

export const right = style({})
globalStyle(`${table} ${right}`, { textAlign: "right" })
export const cellWrap = style({})
globalStyle(`${table} td${cellWrap}`, { whiteSpace: "normal", minWidth: "16em" })
export const cellMono = style({})
globalStyle(`${table} td${cellMono}`, { fontFamily: ck.mono, fontSize: "13px" })
export const cellQuiet = style({})
globalStyle(`${table} td${cellQuiet}`, { color: ck.quiet })

export const compact = style({})
globalStyle(`${compact} th`, { padding: "7px 12px" })
globalStyle(`${compact} td`, { padding: "4px 12px", fontSize: "13px", lineHeight: 1.35 })

/* A row that opens: the chevron leads it, the detail runs full width under it. */
export const expander = style({})
globalStyle(`${table} ${expander}`, { width: "40px", paddingRight: 0 })
export const toggle = style({
    display: "grid",
    placeItems: "center",
    width: "24px",
    height: "24px",
    padding: 0,
    border: 0,
    borderRadius: ck.radius.sm,
    background: "transparent",
    color: ck.quiet,
    cursor: "pointer",
    ":hover": { background: ck.band, color: ck.ink },
})
globalStyle(`${toggle}[aria-expanded="true"] svg`, { transform: "rotate(90deg)" })
globalStyle(`${table} tr[data-open="true"] td`, { borderBottom: 0 })
export const detail = style({})
globalStyle(`${table} ${detail} > td`, { padding: "0 16px 16px", whiteSpace: "normal" })

/* Scrolling in its own frame: header in view, leading columns frozen. */
export const scrollFrame = style({
    position: "relative",
    minWidth: 0,
    display: "grid",
    gridTemplateRows: "minmax(0, 1fr) auto",
    "::after": {
        content: "",
        position: "absolute",
        top: 0,
        right: 0,
        bottom: "var(--ck-foot, 0px)",
        width: "18px",
        pointerEvents: "none",
        background: `linear-gradient(to left, color-mix(in srgb, ${ck.ink} 12%, transparent), transparent)`,
        opacity: 0,
        transition: `opacity ${ck.fast}`,
    },
    selectors: { "&[data-right='true']::after": { opacity: 1 } },
})
export const scroller = style({
    minWidth: 0,
    overflow: "auto",
    overscrollBehaviorX: "contain",
    scrollbarWidth: "thin",
    ":focus-visible": { outline: `2px solid ${ck.focus}`, outlineOffset: "-2px" },
})
export const tableScroll = style({ width: "max-content", minWidth: "100%" })
globalStyle(`${tableScroll} thead th`, {
    position: "sticky",
    top: 0,
    zIndex: 2,
    background: ck.surface,
    boxShadow: `inset 0 -1px 0 ${ck.line}`,
    borderBottom: 0,
})
export const frozen = style({ position: "sticky", left: 0, zIndex: 1, background: ck.surface })
globalStyle(`${tableScroll} thead th${frozen}`, { zIndex: 3 })
export const frozenLast = style({})
globalStyle(`${scrollFrame}[data-left="true"] ${frozenLast}`, {
    boxShadow: `inset -1px 0 0 ${ck.line2}, 8px 0 8px -8px color-mix(in srgb, ${ck.ink} 22%, transparent)`,
})

/* Phone width: each row a block of labelled lines. */
export const stack = style({})
globalStyle(`${stack} thead`, { "@media": { [atDrawer]: { display: "none" } } })
globalStyle(`${stack}, ${stack} tbody, ${stack} tr, ${stack} td`, {
    "@media": { [atDrawer]: { display: "block", width: "100%" } },
})
globalStyle(`${stack} tbody tr`, {
    "@media": { [atDrawer]: { padding: "10px 14px", borderBottom: `1px solid ${ck.line}` } },
})
globalStyle(`${stack} tbody tr:last-child`, { "@media": { [atDrawer]: { borderBottom: 0 } } })
globalStyle(`${stack} td`, {
    "@media": {
        [atDrawer]: {
            display: "grid",
            gridTemplateColumns: "104px minmax(0, 1fr)",
            gap: "12px",
            padding: "3px 0",
            border: 0,
            whiteSpace: "normal",
            overflowWrap: "anywhere",
            textAlign: "left",
            minWidth: 0,
        },
    },
})
globalStyle(`${stack} td::before`, {
    "@media": {
        [atDrawer]: {
            content: "attr(data-label)",
            font: `600 10px/1.9 ${ck.mono}`,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: ck.quiet,
        },
    },
})
globalStyle(`${stack} td[data-label=""]`, {
    "@media": { [atDrawer]: { gridTemplateColumns: "minmax(0, 1fr)" } },
})
globalStyle(`${stack} td[data-label=""]::before`, { "@media": { [atDrawer]: { display: "none" } } })
globalStyle(`${stack} td:empty`, { "@media": { [atDrawer]: { display: "none" } } })
globalStyle(`${stack} td${right}`, { "@media": { [atDrawer]: { textAlign: "left" } } })

/* Under a table: which rows are shown, and Previous and Next. */
export const pager = style({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    padding: "10px 16px",
    borderTop: `1px solid ${ck.line}`,
    fontSize: "13px",
    color: ck.quiet,
    fontVariantNumeric: "tabular-nums",
})
export const pagerBare = style({ padding: 0, borderTop: 0, marginLeft: "auto" })
export const pagerButtons = style({ display: "inline-flex", gap: "6px" })
export const foot = style({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    minHeight: "44px",
    padding: "6px 12px 6px 16px",
    borderTop: `1px solid ${ck.line}`,
    background: ck.surface,
    fontSize: "13px",
    color: ck.quiet,
})
export const footSide = style({
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "8px",
    minWidth: 0,
})

/* One row's actions: small, even, at the right edge, never wrapping. */
export const rowActions = style({
    display: "flex",
    flexWrap: "nowrap",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: "6px",
    "@media": { [atDrawer]: { justifyContent: "flex-start", flexWrap: "wrap", marginTop: "4px" } },
})
export const actionsCell = style({})
globalStyle(`${table} td${actionsCell}`, { width: "1%", paddingTop: "6px", paddingBottom: "6px" })
globalStyle(`${table} td${actionsCell}`, { "@media": { [atDrawer]: { width: "auto" } } })

export const menuButton = style({
    display: "inline-grid",
    placeItems: "center",
    width: "28px",
    height: "28px",
    padding: 0,
    border: "1px solid transparent",
    borderRadius: ck.radius.sm,
    background: "transparent",
    color: ck.quiet,
    cursor: "pointer",
    ":hover": { background: ck.band, borderColor: ck.line, color: ck.ink },
    selectors: { "&[aria-expanded='true']": { background: ck.band, borderColor: ck.line, color: ck.ink } },
})
export const menu = style({
    position: "fixed",
    zIndex: 60,
    minWidth: "180px",
    padding: "6px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.md,
    background: ck.surface,
    boxShadow: ck.menuShadow,
    display: "grid",
    gap: "1px",
})
export const menuItem = style({
    display: "flex",
    alignItems: "center",
    gap: "10px",
    width: "100%",
    minHeight: "32px",
    padding: "0 8px",
    border: 0,
    borderRadius: ck.radius.sm,
    background: "transparent",
    color: ck.text,
    font: `500 13px/1.3 ${ck.sans}`,
    textAlign: "left",
    cursor: "pointer",
    selectors: {
        "&:hover, &:focus-visible": { background: ck.band, color: ck.ink, outline: "none" },
        "&[data-danger='true']": { color: ck.bad },
    },
})
export const menuRule = style({ height: "1px", margin: "4px 2px", background: ck.line })
