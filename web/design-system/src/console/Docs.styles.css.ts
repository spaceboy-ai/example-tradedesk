import { globalStyle, style } from "@vanilla-extract/css"
import { box as codeBox } from "./Code.styles.css"
import { atDrawer, atPhone, ck } from "./consoleTheme.css"

export const frame = style({ minHeight: "100dvh", background: ck.ground, fontSize: "16px" })

export const head = style({
    position: "sticky",
    top: 0,
    zIndex: 20,
    display: "flex",
    alignItems: "center",
    gap: "20px",
    height: "60px",
    padding: "0 24px",
    borderBottom: `1px solid ${ck.line}`,
    background: ck.ground,
    "@media": { [atDrawer]: { padding: "0 16px", gap: "12px" } },
})
export const tag = style({
    padding: "3px 7px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.sm,
    font: `600 11px/1.3 ${ck.mono}`,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: ck.text,
    textDecoration: "none",
})
export const headLinks = style({
    display: "flex",
    gap: "20px",
    marginLeft: "12px",
    fontSize: "14px",
    "@media": { [atDrawer]: { display: "none" } },
})
globalStyle(`${headLinks} a`, { color: ck.text, textDecoration: "none" })
globalStyle(`${headLinks} a:hover`, { color: ck.ink })
export const headActions = style({ marginLeft: "auto", display: "flex", alignItems: "center", gap: "12px" })
export const menuButton = style({
    display: "none",
    padding: "6px 10px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.sm,
    background: "transparent",
    color: ck.ink,
    font: `500 13px/1 ${ck.sans}`,
    cursor: "pointer",
    "@media": { [atDrawer]: { display: "inline-block", marginLeft: "auto" } },
})

export const body = style({
    display: "grid",
    gridTemplateColumns: "248px minmax(0, 1fr)",
    minHeight: "calc(100dvh - 60px)",
    "@media": { [atDrawer]: { gridTemplateColumns: "minmax(0, 1fr)" } },
})

/* The sections, fixed on the left while the page scrolls. */
export const side = style({
    position: "sticky",
    top: "60px",
    alignSelf: "start",
    height: "calc(100dvh - 60px)",
    overflowY: "auto",
    display: "grid",
    alignContent: "start",
    gap: "18px",
    padding: "24px 14px 40px",
    borderRight: `1px solid ${ck.line}`,
    background: ck.side,
    fontSize: "14px",
    "@media": {
        [atDrawer]: {
            display: "none",
            position: "fixed",
            inset: "60px 0 0 0",
            zIndex: 19,
            height: "auto",
            padding: "16px",
            borderRight: 0,
        },
    },
})
export const sideOpen = style({ "@media": { [atDrawer]: { display: "grid" } } })
export const find = style({
    width: "100%",
    height: "36px",
    padding: "0 10px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.sm,
    background: ck.surface,
    color: ck.ink,
    font: `14px/1 ${ck.sans}`,
})
export const sideSection = style({ display: "grid", gap: "1px" })
export const sideLabel = style({
    padding: "0 10px 6px",
    font: `600 10px/1.3 ${ck.mono}`,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: ck.quiet,
})
export const sideLink = style({
    display: "block",
    padding: "6px 10px",
    borderRadius: ck.radius.sm,
    textDecoration: "none",
    color: ck.text,
    ":hover": { background: ck.sideHover, color: ck.ink },
    selectors: {
        "&[aria-current='page']": {
            background: ck.surface,
            color: ck.ink,
            fontWeight: 600,
            boxShadow: `inset 0 0 0 1px ${ck.line}`,
        },
    },
    "@media": { [atDrawer]: { padding: "9px 10px", fontSize: "15px" } },
})
export const found = style({ display: "grid", gap: "2px", overflowWrap: "anywhere" })
globalStyle(`${found} span`, { fontSize: "12px", color: ck.quiet })

export const content = style({
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "minmax(0, 860px) 180px",
    gap: "40px",
    alignItems: "start",
    padding: "40px 40px 96px",
    "@media": {
        "screen and (max-width: 1180px)": { gridTemplateColumns: "minmax(0, 1fr)" },
        [atDrawer]: { padding: "28px 16px 64px" },
    },
})
export const mainColumn = style({ minWidth: 0 })

/* Article typography (markdown output, or your own JSX inside DocsArticle). */
export const article = style({ fontSize: "16px", lineHeight: 1.65, color: ck.text })
globalStyle(`${article} [id]`, { scrollMarginTop: "96px" })
globalStyle(`${article} > :first-child`, { marginTop: 0 })
globalStyle(`${article} p, ${article} ul, ${article} ol`, { margin: "0 0 16px" })
globalStyle(`${article} ul, ${article} ol`, { paddingLeft: "22px" })
globalStyle(`${article} li + li`, { marginTop: "6px" })
globalStyle(`${article} strong`, { color: ck.ink, fontWeight: 600 })
globalStyle(`${article} h1`, {
    margin: "0 0 12px",
    color: ck.ink,
    fontSize: "clamp(30px, 3.6vw, 40px)",
    lineHeight: 1.12,
    letterSpacing: "-0.03em",
    fontWeight: 650,
})
globalStyle(`${article} h1 + p`, { fontSize: "18px", lineHeight: 1.55 })
globalStyle(`${article} h2`, {
    position: "relative",
    margin: "44px 0 12px",
    color: ck.ink,
    fontSize: "22px",
    lineHeight: 1.25,
    letterSpacing: "-0.015em",
    fontWeight: 650,
})
globalStyle(`${article} h3`, {
    position: "relative",
    margin: "28px 0 8px",
    color: ck.ink,
    fontSize: "17px",
    lineHeight: 1.35,
    fontWeight: 600,
})
globalStyle(`${article} h4`, { margin: "22px 0 6px", color: ck.ink, fontSize: "15px", fontWeight: 600 })
globalStyle(`${article} :where(a)`, {
    color: ck.ink,
    textDecorationColor: ck.accent,
    textDecorationThickness: "1.5px",
})
globalStyle(`${article} :not(pre) > code`, {
    padding: "1px 5px",
    borderRadius: "4px",
    background: ck.band,
    border: `1px solid ${ck.line}`,
    color: ck.ink,
    fontSize: "0.86em",
    overflowWrap: "anywhere",
})
globalStyle(`${article} ${codeBox}`, { margin: "0 0 20px" })
globalStyle(`${article} hr`, { margin: "36px 0", border: 0, borderTop: `1px solid ${ck.line}` })
globalStyle(`${article} blockquote`, {
    margin: "0 0 20px",
    padding: "14px 16px",
    border: `1px solid ${ck.line}`,
    borderLeft: `3px solid ${ck.accent}`,
    borderRadius: ck.radius.button,
    background: ck.band,
})
globalStyle(`${article} blockquote p`, { margin: 0, color: ck.ink })
export const anchor = style({
    position: "absolute",
    left: "-20px",
    color: ck.quiet,
    textDecoration: "none",
    opacity: 0,
    ":focus-visible": { opacity: 1 },
    "@media": { [atDrawer]: { display: "none" } },
})
globalStyle(`${article} h2:hover ${anchor}, ${article} h3:hover ${anchor}`, { opacity: 1 })

export const table = style({
    margin: "0 0 20px",
    overflowX: "auto",
    border: `1px solid ${ck.line}`,
    borderRadius: ck.radius.md,
})
globalStyle(`${table} table`, {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: "14px",
    lineHeight: 1.5,
})
globalStyle(`${table} th`, {
    padding: "10px 14px",
    textAlign: "left",
    font: `600 10px/1.3 ${ck.mono}`,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: ck.quiet,
    background: ck.band,
    borderBottom: `1px solid ${ck.line}`,
    whiteSpace: "nowrap",
})
globalStyle(`${table} td`, {
    padding: "10px 14px",
    verticalAlign: "top",
    borderBottom: `1px solid ${ck.line}`,
    minWidth: "120px",
    overflowWrap: "anywhere",
})
globalStyle(`${table} tr:last-child td`, { borderBottom: 0 })
/* On a phone a table in a page is read row by row: each cell under its column's name. */
globalStyle(`${table} table, ${table} tbody, ${table} tr, ${table} td`, {
    "@media": { [atPhone]: { display: "block" } },
})
globalStyle(`${table} thead`, {
    "@media": {
        [atPhone]: {
            position: "absolute",
            width: "1px",
            height: "1px",
            overflow: "hidden",
            clipPath: "inset(50%)",
        },
    },
})
globalStyle(`${table} tr`, {
    "@media": { [atPhone]: { padding: "12px 14px", borderBottom: `1px solid ${ck.line}` } },
})
globalStyle(`${table} td`, { "@media": { [atPhone]: { minWidth: 0, padding: 0, border: 0 } } })
globalStyle(`${table} td + td`, { "@media": { [atPhone]: { marginTop: "8px" } } })
globalStyle(`${table} td::before`, {
    "@media": {
        [atPhone]: {
            content: "attr(data-label)",
            display: "block",
            marginBottom: "2px",
            font: `600 10px/1.3 ${ck.mono}`,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: ck.quiet,
        },
    },
})

export const pager = style({
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: "12px",
    marginTop: "40px",
})
globalStyle(`${pager} a`, {
    display: "grid",
    gap: "2px",
    padding: "14px 16px",
    border: `1px solid ${ck.line}`,
    borderRadius: ck.radius.md,
    textDecoration: "none",
    color: ck.ink,
})
globalStyle(`${pager} a:hover`, { borderColor: ck.ink })
export const pagerNext = style({ textAlign: "right", gridColumn: 2 })
export const source = style({
    margin: "48px 0 0",
    paddingTop: "16px",
    borderTop: `1px solid ${ck.line}`,
    font: `13px/1.5 ${ck.mono}`,
    color: ck.quiet,
})

export const toc = style({
    position: "sticky",
    top: "100px",
    maxHeight: "calc(100dvh - 124px)",
    overflowY: "auto",
    display: "grid",
    gap: "2px",
    fontSize: "13px",
    "@media": { "screen and (max-width: 1180px)": { display: "none" } },
})
globalStyle(`${toc} a`, {
    display: "block",
    padding: "3px 0 3px 10px",
    borderLeft: "2px solid transparent",
    color: ck.text,
    textDecoration: "none",
})
globalStyle(`${toc} a:hover`, { color: ck.ink })
globalStyle(`${toc} a[aria-current="true"]`, { borderLeftColor: ck.accent, color: ck.ink, fontWeight: 600 })
