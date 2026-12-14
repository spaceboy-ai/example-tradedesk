import { globalStyle, style, styleVariants } from "@vanilla-extract/css"
import { atDrawer, atPhone, ck, inDirection, pulse, reducedMotion, spin } from "./consoleTheme.css"

/* ------------------------------------------------------------ page frame */

export const page = style({
    width: "100%",
    maxWidth: "1120px",
    padding: "32px 32px 64px",
    display: "grid",
    gap: "20px",
    alignContent: "start",
    "@media": { [atDrawer]: { padding: "24px 16px 48px" } },
})
export const pageWide = style({ maxWidth: "1360px" })

export const head = style({
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: "24px",
    minHeight: "36px",
    "@media": { [atDrawer]: { flexDirection: "column", gap: "14px" } },
})
export const headTitleRow = style({
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "10px 12px",
})
export const headTitle = style({
    margin: 0,
    fontSize: "26px",
    lineHeight: 1.2,
    letterSpacing: "-0.02em",
    fontWeight: 650,
    overflowWrap: "anywhere",
    "@media": { [atDrawer]: { fontSize: "22px" } },
})
// With a direction: the page title is set in the direction's display font.
globalStyle(`${inDirection} ${headTitle}`, { fontFamily: "var(--sb-display-font)" })
export const headSub = style({ margin: "6px 0 0", maxWidth: "44em", color: ck.text })
export const headId = style({ margin: "4px 0 0", fontFamily: ck.mono, fontSize: "13px", color: ck.quiet })
export const headActions = style({
    flex: "none",
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
})
export const back = style({
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    minHeight: "24px",
    marginBottom: "8px",
    fontSize: "13px",
    color: ck.quiet,
    textDecoration: "none",
    ":hover": { color: ck.ink },
    // A thumb-sized target on a phone; the extra height replaces the margin.
    "@media": { [atPhone]: { minHeight: "44px", marginBottom: 0 } },
})

export const stack = style({ display: "grid", gap: "20px", alignContent: "start", minWidth: 0 })
export const stackSm = style({ gap: "12px" })
export const row = style({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px" })
export const rowBetween = style({ justifyContent: "space-between" })
export const rowEnd = style({ justifyContent: "flex-end" })
export const cols = style({
    display: "grid",
    gridTemplateColumns: "minmax(0, 1.25fr) minmax(0, 1fr)",
    gap: "16px",
    alignItems: "start",
    "@media": { [atDrawer]: { gridTemplateColumns: "minmax(0, 1fr)" } },
})
export const colsEven = style({
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    "@media": { [atDrawer]: { gridTemplateColumns: "minmax(0, 1fr)" } },
})
export const p = style({ margin: 0, maxWidth: "48em", color: ck.text })

/* ------------------------------------------------------------------ card */

export const card = style({
    minWidth: 0,
    padding: "16px",
    border: `1px solid ${ck.line}`,
    borderRadius: ck.radius.md,
    background: ck.surface,
    display: "grid",
    gap: "12px",
    alignContent: "start",
})
export const cardFlush = style({ padding: 0, overflow: "hidden", gap: 0 })
export const cardBare = style({ padding: 0, border: 0, borderRadius: 0, background: "transparent" })
// With a direction: a framed card takes the outline width and the shadow.
globalStyle(`${inDirection} ${card}:not(${cardBare})`, {
    borderWidth: "var(--sb-outline-width)",
    boxShadow: "var(--sb-shadow)",
})
export const cardHead = style({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    "@media": { [atDrawer]: { flexWrap: "wrap" } },
})
globalStyle(`${cardFlush} > ${cardHead}`, { padding: "12px 16px", borderBottom: `1px solid ${ck.line}` })
export const cardTitle = style({ margin: 0, fontSize: "15px", lineHeight: 1.4, fontWeight: 600 })
export const cardSub = style({ margin: "2px 0 0", fontSize: "13px", color: ck.quiet })
export const cardFoot = style({
    margin: 0,
    padding: "12px 16px",
    borderTop: `1px solid ${ck.line}`,
    fontSize: "13px",
    color: ck.text,
})

/* ----------------------------------------------------- facts, stat tiles */

export const facts = style({
    display: "grid",
    margin: 0,
    border: `1px solid ${ck.line}`,
    borderRadius: ck.radius.md,
    background: ck.surface,
    "@media": { [atDrawer]: { gridTemplateColumns: "repeat(2, minmax(0, 1fr)) !important" } },
})
globalStyle(`${inDirection} ${facts}`, {
    borderWidth: "var(--sb-outline-width)",
    boxShadow: "var(--sb-shadow)",
})
globalStyle(`${facts} > div`, { padding: "12px 16px", minWidth: 0 })
globalStyle(`${facts} > div + div`, { borderLeft: `1px solid ${ck.line}` })
globalStyle(`${facts} > div:nth-child(odd)`, { "@media": { [atDrawer]: { borderLeft: 0 } } })
globalStyle(`${facts} > div:nth-child(n + 3)`, {
    "@media": { [atDrawer]: { borderTop: `1px solid ${ck.line}` } },
})
globalStyle(`${facts} > div:last-child:nth-child(odd)`, {
    "@media": { [atDrawer]: { gridColumn: "1 / -1" } },
})
globalStyle(`${facts} dt`, {
    font: `600 10px/1.3 ${ck.mono}`,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: ck.quiet,
})
globalStyle(`${facts} dd`, {
    margin: "4px 0 0",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums",
    "@media": { [atDrawer]: { whiteSpace: "normal", overflowWrap: "anywhere" } },
})
export const factsBig = style({
    fontSize: "20px",
    fontWeight: 650,
    letterSpacing: "-0.01em",
    lineHeight: 1.3,
})
export const factsNote = style({
    display: "block",
    marginTop: "2px",
    fontSize: "12px",
    fontWeight: 400,
    letterSpacing: 0,
    color: ck.quiet,
    whiteSpace: "normal",
})
export const tileValue = style({
    fontSize: "26px",
    fontWeight: 650,
    letterSpacing: "-0.02em",
    lineHeight: 1.2,
    fontVariantNumeric: "tabular-nums",
})
export const tileUnit = style({ marginLeft: "4px", fontSize: "14px", fontWeight: 500, color: ck.quiet })

export const dl = style({ margin: 0, display: "grid" })
globalStyle(`${dl} > div`, {
    display: "grid",
    gridTemplateColumns: "minmax(96px, 168px) minmax(0, 1fr)",
    gap: "16px",
    padding: "9px 0",
    borderBottom: `1px solid ${ck.line}`,
    "@media": { [atDrawer]: { gridTemplateColumns: "minmax(0, 1fr)", gap: "2px" } },
})
globalStyle(`${dl} > div:last-child`, { borderBottom: 0, paddingBottom: 0 })
globalStyle(`${dl} > div:first-child`, { paddingTop: 0 })
globalStyle(`${dl} dt`, { color: ck.quiet })
globalStyle(`${dl} dd`, { margin: 0, minWidth: 0, overflowWrap: "anywhere" })

export const list = style({ listStyle: "none", margin: 0, padding: 0, display: "grid" })
globalStyle(`${list} > li`, {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: "12px",
    padding: "10px 0",
    borderBottom: `1px solid ${ck.line}`,
})
globalStyle(`${list} > li:first-child`, { paddingTop: 0 })
globalStyle(`${list} > li:last-child`, { paddingBottom: 0, borderBottom: 0 })
export const listMain = style({ display: "grid", gap: "2px", minWidth: 0, overflowWrap: "anywhere" })
export const listMeta = style({ fontSize: "13px", color: ck.quiet })

export const meter = style({
    appearance: "none",
    display: "block",
    width: "100%",
    height: "8px",
    border: 0,
    borderRadius: ck.radius.pill,
    overflow: "hidden",
    background: ck.band,
    color: ck.ink,
})
globalStyle(`${meter}::-webkit-progress-bar`, { background: ck.band })
globalStyle(`${meter}::-webkit-progress-value`, { borderRadius: ck.radius.pill, background: ck.ink })
globalStyle(`${meter}::-moz-progress-bar`, { borderRadius: ck.radius.pill, background: ck.ink })

/* ---------------------------------------------------------- status, tags */

export const status = style({
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    fontSize: "13px",
    fontWeight: 500,
    whiteSpace: "nowrap",
    color: ck.muted,
    "::before": {
        content: "",
        flex: "none",
        width: "8px",
        height: "8px",
        borderRadius: "50%",
        background: "currentColor",
    },
})
export const statusTone = styleVariants({
    muted: {},
    ok: { color: ck.ok },
    bad: { color: ck.bad },
    run: { color: ck.run },
    info: { color: ck.info },
    ink: { color: ck.ink },
})

export const tag = style({
    flex: "none",
    display: "inline-block",
    padding: "3px 8px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.sm,
    font: `600 11px/1.4 ${ck.mono}`,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    color: ck.text,
    whiteSpace: "nowrap",
})
export const tagTone = styleVariants({
    plain: {},
    note: {
        background: `color-mix(in srgb, ${ck.run} 10%, ${ck.surface})`,
        color: ck.run,
        border: `1px dashed ${ck.run}`,
    },
    ok: { color: ck.ok },
})

export const codeChip = style({
    display: "inline-block",
    padding: "1px 6px",
    border: `1px solid ${ck.line}`,
    borderRadius: ck.radius.sm,
    background: ck.band,
    font: `500 12px/18px ${ck.mono}`,
    whiteSpace: "nowrap",
})

/* ------------------------------------------------------- tabs, filters */

export const tabs = style({
    display: "flex",
    gap: "20px",
    borderBottom: `1px solid ${ck.line}`,
    overflowX: "auto",
})
export const tab = style({
    padding: "8px 0 9px",
    marginBottom: "-1px",
    border: 0,
    borderBottom: "2px solid transparent",
    background: "transparent",
    color: ck.quiet,
    font: `500 14px/1.3 ${ck.sans}`,
    whiteSpace: "nowrap",
    cursor: "pointer",
    ":hover": { color: ck.ink },
    selectors: {
        "&[aria-selected='true']": { color: ck.ink, fontWeight: 600, borderBottomColor: ck.accent },
    },
})

export const filters = style({ display: "flex", flexWrap: "wrap", gap: "6px" })
export const filter = style({
    padding: "5px 12px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.pill,
    background: "transparent",
    color: ck.text,
    font: `500 13px/1.3 ${ck.sans}`,
    cursor: "pointer",
    ":hover": { borderColor: ck.ink, color: ck.ink },
    selectors: {
        "&[aria-pressed='true']": { background: ck.ink, borderColor: ck.ink, color: ck.ground },
    },
})

/* -------------------------------------------------------------- timeline */

export const timeline = style({ listStyle: "none", margin: 0, padding: 0, display: "grid" })
export const timelineItem = style({
    position: "relative",
    display: "grid",
    gridTemplateColumns: "20px minmax(0, 1fr)",
    gap: "12px",
    paddingBottom: "18px",
    selectors: {
        "&:last-child": { paddingBottom: 0 },
        "&::before": {
            content: "",
            position: "absolute",
            left: "9.5px",
            top: "16px",
            bottom: "-2px",
            width: "1px",
            background: ck.line2,
        },
        "&:last-child::before": { display: "none" },
    },
})
export const timelineDot = style({
    position: "relative",
    zIndex: 1,
    width: "9px",
    height: "9px",
    margin: "6px 0 0 5.5px",
    borderRadius: "50%",
    background: ck.surface,
    boxShadow: `0 0 0 1.5px ${ck.line2}`,
})
export const timelineDotState = styleVariants({
    todo: {},
    done: { background: ck.ink, boxShadow: `0 0 0 1.5px ${ck.ink}` },
    now: {
        background: ck.accent,
        boxShadow: `0 0 0 1.5px ${ck.accent}, 0 0 0 5px color-mix(in srgb, ${ck.accent} 18%, transparent)`,
    },
    bad: { background: ck.bad, boxShadow: `0 0 0 1.5px ${ck.bad}` },
})
export const timelineTitle = style({
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: "4px 10px",
    fontWeight: 600,
    color: ck.ink,
})
export const timelineTitleTodo = style({ color: ck.quiet, fontWeight: 500 })
export const timelineWhen = style({ font: `400 12px/1.4 ${ck.mono}`, color: ck.quiet })
export const timelineBody = style({ margin: "2px 0 0", fontSize: "13px", color: ck.text })

/* ---------------------------------------------- states, alerts, loaders */

export const state = style({
    padding: "24px",
    border: `1px dashed ${ck.line2}`,
    borderRadius: ck.radius.md,
    color: ck.text,
    display: "grid",
    gap: "10px",
    justifyItems: "start",
    alignContent: "start",
})
globalStyle(`${state} p`, { margin: 0, maxWidth: "48em" })
export const stateInCard = style({ border: 0, borderRadius: 0, padding: "32px 20px", minHeight: "200px" })
export const stateError = style({
    borderStyle: "solid",
    borderColor: `color-mix(in srgb, ${ck.bad} 45%, transparent)`,
})
export const stateLoading = style({ borderStyle: "solid", borderColor: ck.line, justifyItems: "stretch" })
export const stateTitle = style({ fontWeight: 600, color: ck.ink })
export const stateActions = style({
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px 16px",
    marginTop: "4px",
})
export const stateCommand = style({ fontSize: "12px", color: ck.quiet })
export const stateExample = style({
    position: "relative",
    width: "100%",
    marginTop: "6px",
    padding: "26px 14px 12px",
    border: `1px dashed ${ck.line2}`,
    borderRadius: ck.radius.button,
    opacity: 0.75,
})
export const stateExampleLabel = style({
    position: "absolute",
    top: "8px",
    left: "12px",
    font: `600 10px/1 ${ck.mono}`,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: ck.quiet,
})

export const skeleton = style({
    display: "block",
    height: "12px",
    borderRadius: "6px",
    background: ck.band,
    animation: `${pulse} 1.4s ease-in-out infinite`,
    "@media": { [reducedMotion]: { animation: "none" } },
})
export const skeletonShort = style({ width: "60%" })

export const spinner = style({
    display: "inline-block",
    width: "16px",
    height: "16px",
    border: `2px solid ${ck.line2}`,
    borderTopColor: ck.ink,
    borderRadius: "50%",
    animation: `${spin} 0.8s linear infinite`,
})

/** The one full-screen loader: the product's mark with a quiet ring round it. */
export const loader = style({
    position: "fixed",
    inset: 0,
    zIndex: 200,
    display: "grid",
    placeItems: "center",
    background: ck.ground,
})
export const loaderMark = style({
    position: "relative",
    display: "grid",
    placeItems: "center",
    width: "44px",
    height: "44px",
    borderRadius: `calc(${ck.radius.md} + 1px)`,
    background: ck.ink,
    color: ck.ground,
    "::after": {
        content: "",
        position: "absolute",
        inset: "-9px",
        borderRadius: `calc(${ck.radius.md} + 8px)`,
        border: `2px solid ${ck.line}`,
        borderTopColor: ck.ink,
        animation: `${spin} 0.9s linear infinite`,
    },
})
globalStyle(`${loaderMark}::after`, { "@media": { [reducedMotion]: { animation: "none" } } })

export const alert = style({
    margin: 0,
    padding: "10px 12px",
    borderRadius: ck.radius.button,
    border: `1px solid color-mix(in srgb, ${ck.bad} 40%, transparent)`,
    background: `color-mix(in srgb, ${ck.bad} 8%, transparent)`,
    color: ck.ink,
    overflowWrap: "anywhere",
})
export const alertTone = styleVariants({
    bad: {},
    note: { borderColor: ck.line, borderLeft: `3px solid ${ck.accent}`, background: ck.band },
    ok: {
        borderColor: `color-mix(in srgb, ${ck.ok} 40%, transparent)`,
        background: `color-mix(in srgb, ${ck.ok} 8%, transparent)`,
    },
})

/* ------------------------------------------------------------ help tip */

export const helpButton = style({
    display: "inline-grid",
    placeItems: "center",
    width: "18px",
    height: "18px",
    padding: 0,
    border: `1px solid ${ck.line2}`,
    borderRadius: "50%",
    background: "transparent",
    color: ck.quiet,
    font: `600 11px/1 ${ck.sans}`,
    cursor: "pointer",
    verticalAlign: "middle",
    ":hover": { color: ck.ink, borderColor: ck.ink },
})
export const helpPanel = style({
    position: "fixed",
    zIndex: 60,
    width: "min(340px, calc(100vw - 32px))",
    padding: "12px 14px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.md,
    background: ck.surface,
    boxShadow: ck.menuShadow,
    fontSize: "13px",
    lineHeight: 1.5,
    color: ck.text,
})

export const mobileOnlyHide = style({ "@media": { [atPhone]: { display: "none" } } })
