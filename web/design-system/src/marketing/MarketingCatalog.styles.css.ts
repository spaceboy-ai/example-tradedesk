import { globalStyle, style } from "@vanilla-extract/css"
import { marketing } from "./theme/marketingTheme.css"
import { scaledSpace } from "./theme/feelBridge"
import { captionFontStack, ctaPrimary, section, sectionKicker, sectionTitle } from "./shared.css"

const PHONE = "(max-width: 700px)"
const NARROW = "(max-width: 980px)"

export const wrap = style([section, { textAlign: "left" }])
export const finder = style({})
export const index = style({})
export const specTable = style({})
export const library = style({})

export const header = style({ maxWidth: 760, marginBottom: scaledSpace(28) })
export const kicker = sectionKicker
export const title = style([sectionTitle, { margin: `0 0 ${scaledSpace(14)}` }])
export const body = style({
    fontSize: 16,
    lineHeight: 1.65,
    color: marketing.color.subtle,
    margin: 0,
})

/** The mono voice for series, part numbers and counts. */
const mono = {
    fontFamily: captionFontStack,
    fontSize: 12,
    letterSpacing: "0.02em",
}

export const meta = style({
    ...mono,
    display: "block",
    color: marketing.color.subtle,
    marginBottom: 6,
})

// ------------------------------------------------------------ filters
export const finderBar = style({
    display: "flex",
    flexWrap: "wrap",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: scaledSpace(16),
    marginBottom: scaledSpace(14),
})

export const chips = style({
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: scaledSpace(20),
    selectors: { [`${finderBar} &`]: { marginBottom: 0 } },
})

export const chip = style({
    fontFamily: marketing.font.body,
    fontSize: 14,
    fontWeight: 500,
    color: marketing.color.text,
    background: "transparent",
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusControl,
    padding: "8px 14px",
    cursor: "pointer",
    selectors: {
        "&:hover": { borderColor: marketing.color.subtle },
        "&:focus-visible": { outline: `2px solid ${marketing.color.accent}`, outlineOffset: 2 },
    },
})

export const chipOn = style({
    color: marketing.color.onAccent,
    background: marketing.color.accent,
    borderColor: marketing.color.accent,
    selectors: { "&:hover": { borderColor: marketing.color.accent } },
})

export const search = style({
    display: "grid",
    gap: 6,
    minWidth: "min(320px, 100%)",
    "@media": { [PHONE]: { width: "100%" } },
})

export const searchLabel = style({ ...mono, color: marketing.color.subtle })

export const searchInput = style({
    fontFamily: marketing.font.body,
    fontSize: 15,
    color: marketing.color.text,
    background: marketing.color.surface,
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusControl,
    padding: "10px 12px",
    width: "100%",
    boxSizing: "border-box",
    selectors: { "&:focus": { outline: `2px solid ${marketing.color.accent}`, outlineOffset: 1 } },
})

export const count = style({ ...mono, color: marketing.color.subtle, margin: `0 0 ${scaledSpace(10)}` })

export const empty = style({
    fontSize: 15,
    color: marketing.color.subtle,
    padding: `${scaledSpace(28)} 0`,
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    margin: 0,
})

// ------------------------------------------------------------ finder rows
export const rows = style({ listStyle: "none", margin: 0, padding: 0 })

export const row = style({
    display: "grid",
    gridTemplateColumns: "96px minmax(0, 1.5fr) minmax(0, 1.2fr) minmax(0, 0.8fr) auto",
    alignItems: "center",
    gap: scaledSpace(20),
    padding: `${scaledSpace(16)} 0`,
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    selectors: {
        "&:last-child": { borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}` },
    },
    "@media": {
        [NARROW]: { gridTemplateColumns: "80px minmax(0, 1fr) auto", rowGap: 12 },
        [PHONE]: { gridTemplateColumns: "64px minmax(0, 1fr)", columnGap: 14 },
    },
})

export const rowThumb = style({
    width: "100%",
    aspectRatio: "4 / 3",
    overflow: "hidden",
    borderRadius: marketing.shape.radiusCard,
    background: marketing.color.surface,
})

export const rowImg = style({ width: "100%", height: "100%", objectFit: "cover", display: "block" })

export const rowMain = style({ minWidth: 0 })

export const rowName = style({
    fontFamily: marketing.font.display,
    fontWeight: marketing.display.weight,
    letterSpacing: marketing.display.tracking,
    fontSize: 20,
    lineHeight: 1.2,
    color: marketing.color.text,
    margin: 0,
})

export const nameLink = style({
    color: "inherit",
    textDecoration: "none",
    selectors: { "&:hover": { textDecoration: "underline", textUnderlineOffset: 3 } },
})

export const rowSummary = style({
    fontSize: 14,
    lineHeight: 1.5,
    color: marketing.color.subtle,
    margin: "6px 0 0",
})

export const rowSpecs = style({
    display: "grid",
    gap: 4,
    margin: 0,
    "@media": {
        [NARROW]: { gridColumn: "2 / -1", gridTemplateColumns: "repeat(3, minmax(0, 1fr))" },
        [PHONE]: { gridColumn: "1 / -1", gridTemplateColumns: "minmax(0, 1fr)" },
    },
})

export const rowSpec = style({
    display: "flex",
    gap: 8,
    fontSize: 13,
    color: marketing.color.text,
    minWidth: 0,
})

globalStyle(`${rowSpec} dt`, { ...mono, color: marketing.color.subtle, flex: "0 0 auto" })
globalStyle(`${rowSpec} dd`, { margin: 0, overflow: "hidden", textOverflow: "ellipsis" })

export const rowPart = style({
    display: "grid",
    gap: 2,
    "@media": { [NARROW]: { gridColumn: "2 / 3" }, [PHONE]: { gridColumn: "1 / -1" } },
})

export const partLabel = style({ ...mono, fontSize: 11, color: marketing.color.subtle })

export const part = style({ ...mono, fontSize: 13, color: marketing.color.text, whiteSpace: "nowrap" })

export const rowActions = style({
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 14,
    "@media": {
        [NARROW]: { gridColumn: "3 / 4", gridRow: "1 / 2" },
        [PHONE]: { gridColumn: "1 / -1", gridRow: "auto", justifyContent: "space-between" },
    },
})

export const add = style({
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    fontFamily: marketing.font.body,
    fontSize: 14,
    fontWeight: 600,
    color: marketing.color.text,
    background: "transparent",
    border: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
    borderRadius: marketing.shape.radiusControl,
    padding: "8px 14px",
    whiteSpace: "nowrap",
    cursor: "pointer",
    selectors: {
        "&:hover": { background: marketing.color.text, color: marketing.color.pageBg },
        "&:focus-visible": { outline: `2px solid ${marketing.color.accent}`, outlineOffset: 2 },
    },
})

export const addOn = style({
    color: marketing.color.onAccent,
    background: marketing.color.accent,
    borderColor: marketing.color.accent,
    selectors: { "&:hover": { background: marketing.color.accent, color: marketing.color.onAccent } },
})

export const addMark = style({ ...mono, fontSize: 14, lineHeight: 1 })

export const view = style({
    fontSize: 14,
    fontWeight: 600,
    color: marketing.color.text,
    textDecoration: "none",
    whiteSpace: "nowrap",
    selectors: { "&:hover": { color: marketing.color.accent } },
})

export const tray = style({
    position: "sticky",
    bottom: 12,
    zIndex: 5,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    flexWrap: "wrap",
    marginTop: scaledSpace(20),
    padding: "12px 16px",
    color: marketing.color.pageBg,
    background: marketing.color.text,
    borderRadius: marketing.shape.radiusControl,
})

export const trayCount = style({ ...mono, fontSize: 13 })

export const trayLink = style({
    fontWeight: 700,
    fontSize: 14,
    color: "inherit",
    textDecoration: "none",
    selectors: { "&:hover": { textDecoration: "underline" } },
})

// ------------------------------------------------------------ index
export const group = style({ marginTop: scaledSpace(36), scrollMarginTop: 96 })

export const groupHead = style({
    display: "grid",
    gridTemplateColumns: "auto minmax(0, 1fr) minmax(0, 1.4fr)",
    alignItems: "baseline",
    gap: scaledSpace(20),
    paddingTop: scaledSpace(14),
    marginBottom: scaledSpace(20),
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
    "@media": { [PHONE]: { gridTemplateColumns: "auto minmax(0, 1fr)", rowGap: 8 } },
})

export const groupNumber = style({ ...mono, fontSize: 13, color: marketing.color.accent })

export const groupTitle = style({
    fontFamily: marketing.font.display,
    fontWeight: marketing.display.weight,
    letterSpacing: marketing.display.tracking,
    fontSize: "clamp(22px, 2.6vw, 30px)",
    color: marketing.color.text,
    margin: 0,
})

export const groupSummary = style({
    fontSize: 15,
    lineHeight: 1.55,
    color: marketing.color.subtle,
    margin: 0,
    "@media": { [PHONE]: { gridColumn: "1 / -1" } },
})

export const cards = style({
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    gap: scaledSpace(28),
    "@media": {
        [NARROW]: { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
        [PHONE]: { gridTemplateColumns: "1fr" },
    },
})

export const card = style({ minWidth: 0 })

export const cardMedia = style({
    aspectRatio: "4 / 3",
    overflow: "hidden",
    borderRadius: marketing.shape.radiusCard,
    background: marketing.color.surface,
    marginBottom: 14,
})

export const cardImg = style({ width: "100%", height: "100%", objectFit: "cover", display: "block" })

export const cardName = style({
    fontFamily: marketing.font.display,
    fontWeight: marketing.display.weight,
    letterSpacing: marketing.display.tracking,
    fontSize: 22,
    lineHeight: 1.2,
    color: marketing.color.text,
    margin: 0,
})

export const cardLink = style({
    color: "inherit",
    textDecoration: "none",
    selectors: {
        "&::after": { content: '" →"', color: marketing.color.accent },
        "&:hover": { textDecoration: "underline", textUnderlineOffset: 3 },
    },
})

export const cardSummary = style({
    fontSize: 15,
    lineHeight: 1.55,
    color: marketing.color.subtle,
    margin: "8px 0 0",
})

export const badges = style({
    listStyle: "none",
    display: "flex",
    flexWrap: "wrap",
    gap: 6,
    margin: "12px 0 0",
    padding: 0,
})

export const badge = style({
    ...mono,
    fontSize: 11,
    color: marketing.color.text,
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusControl,
    padding: "3px 8px",
})

// ------------------------------------------------------------ spec table
export const sheet = style({
    marginTop: scaledSpace(28),
    paddingTop: scaledSpace(20),
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
    scrollMarginTop: 96,
})

export const sheetHead = style({ maxWidth: 760, marginBottom: scaledSpace(18) })

export const sheetName = style({
    fontFamily: marketing.font.display,
    fontWeight: marketing.display.weight,
    letterSpacing: marketing.display.tracking,
    fontSize: "clamp(22px, 2.6vw, 30px)",
    color: marketing.color.text,
    margin: 0,
})

export const sheetSummary = style({
    fontSize: 15,
    lineHeight: 1.6,
    color: marketing.color.subtle,
    margin: "8px 0 0",
})

export const specs = style({
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
    margin: `0 0 ${scaledSpace(20)}`,
    "@media": { [PHONE]: { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" } },
    borderLeft: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
})

export const spec = style({
    padding: "10px 14px",
    borderRight: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
})

export const specLabel = style({ ...mono, fontSize: 11, color: marketing.color.subtle })

export const specValue = style({ fontSize: 15, color: marketing.color.text, margin: "4px 0 0" })

export const table = style({
    width: "100%",
    borderCollapse: "collapse",
    fontSize: 14,
    color: marketing.color.text,
})

globalStyle(`${table} thead th`, {
    ...mono,
    fontSize: 11,
    fontWeight: 400,
    textAlign: "left",
    color: marketing.color.subtle,
    padding: "8px 12px 8px 0",
    borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
})

globalStyle(`${table} tbody th, ${table} tbody td`, {
    textAlign: "left",
    fontWeight: 400,
    padding: "12px 12px 12px 0",
    borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    verticalAlign: "middle",
})

globalStyle(`${table} tbody th`, { fontWeight: 500, width: "40%" })

export const tableAction = style({ textAlign: "right", width: 1, whiteSpace: "nowrap" })

globalStyle(`${table} ${tableAction}`, { textAlign: "right", paddingRight: 0 })

// Phones: each line a stacked card, its cells labeled from the headers.
globalStyle(`${table} thead`, { "@media": { [PHONE]: { display: "none" } } })
globalStyle(`${table} tbody tr`, {
    "@media": {
        [PHONE]: {
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "6px 12px",
            padding: "14px 0",
            borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
        },
    },
})
globalStyle(`${table} tbody th, ${table} tbody td`, {
    "@media": { [PHONE]: { display: "block", padding: 0, border: "none", width: "auto" } },
})
globalStyle(`${table} tbody th`, { "@media": { [PHONE]: { gridColumn: "1 / -1" } } })
globalStyle(`${table} tbody td[data-label]::before`, {
    "@media": {
        [PHONE]: {
            content: "attr(data-label)",
            display: "block",
            ...mono,
            fontSize: 11,
            color: marketing.color.subtle,
            marginBottom: 2,
        },
    },
})
globalStyle(`${table} tbody ${tableAction}`, {
    "@media": { [PHONE]: { gridColumn: "1 / -1", textAlign: "left", marginTop: 6 } },
})

export const visuallyHidden = style({
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
})

// ------------------------------------------------------------ library
export const shelf = style({ marginTop: scaledSpace(28) })

export const shelfTitle = style({
    ...mono,
    fontSize: 12,
    fontWeight: 400,
    textTransform: "uppercase",
    letterSpacing: "0.12em",
    color: marketing.color.subtle,
    margin: "0 0 8px",
})

export const docs = style({ listStyle: "none", margin: 0, padding: 0 })

export const doc = style({
    position: "relative",
    display: "grid",
    gridTemplateColumns: "56px minmax(0, 1fr) auto",
    alignItems: "center",
    gap: 16,
    padding: "14px 0",
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    selectors: {
        "&:last-child": { borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}` },
    },
})

export const docType = style({
    ...mono,
    fontSize: 11,
    textAlign: "center",
    color: marketing.color.accent,
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusControl,
    padding: "6px 0",
})

export const docText = style({ display: "grid", gap: 3, minWidth: 0 })

export const docLink = style({
    fontSize: 16,
    fontWeight: 600,
    color: marketing.color.text,
    textDecoration: "none",
    selectors: {
        // The whole row is the target.
        "&::after": { content: '""', position: "absolute", inset: 0 },
        "&:hover": { color: marketing.color.accent },
        "&:focus-visible": { outline: `2px solid ${marketing.color.accent}`, outlineOffset: 2 },
    },
})

export const docName = style({ fontSize: 16, fontWeight: 600, color: marketing.color.text })

export const docMeta = style({ ...mono, color: marketing.color.subtle })

export const docArrow = style({ fontSize: 18, color: marketing.color.subtle })

// ------------------------------------------------------------ footer
export const footer = style({
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    marginTop: scaledSpace(28),
})

export const footnote = style({ ...mono, color: marketing.color.subtle, margin: 0, maxWidth: 640 })

export const cta = ctaPrimary

/** Whole-card links (shared.css): the card, its primary anchor, and controls kept above it. */
export { stretchedCard, stretchedLink, stretchedRaise } from "./shared.css"
