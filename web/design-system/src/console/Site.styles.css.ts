import { globalStyle, style } from "@vanilla-extract/css"
import { atDrawer, atPhone, ck } from "./consoleTheme.css"

export const page = style({
    minHeight: "100dvh",
    display: "flex",
    flexDirection: "column",
    background: ck.ground,
    fontSize: "16px",
})
export const main = style({ flex: 1 })
export const skip = style({
    position: "absolute",
    left: "-9999px",
    ":focus": { left: "16px", top: "16px", zIndex: 50, background: ck.surface, padding: "8px 12px" },
})
export const wrap = style({
    width: "100%",
    maxWidth: "1200px",
    margin: "0 auto",
    padding: "0 32px",
    "@media": { [atPhone]: { padding: "0 16px" } },
})

export const brand = style({
    display: "inline-flex",
    alignItems: "center",
    gap: "10px",
    textDecoration: "none",
    color: ck.ink,
})
export const brandTile = style({
    display: "inline-grid",
    placeItems: "center",
    flex: "none",
    width: "28px",
    height: "28px",
    overflow: "hidden",
    borderRadius: `calc(${ck.radius.sm} + 1px)`,
    background: ck.ink,
    color: ck.ground,
    font: `700 14px/1 ${ck.sans}`,
})
globalStyle(`${brandTile} img, ${brandTile} svg`, { display: "block", width: "100%", height: "100%" })
export const brandWord = style({ fontWeight: 650, fontSize: "19px", letterSpacing: "-0.02em", lineHeight: 1 })

/* The quiet header: the mark, a few links, Sign in and one small action. No hairline until the page scrolls. */
export const head = style({
    position: "sticky",
    top: 0,
    zIndex: 20,
    borderBottom: "1px solid transparent",
    background: ck.ground,
    transition: `border-color ${ck.fast}`,
    selectors: { "&[data-scrolled='true']": { borderBottomColor: ck.line } },
})
export const headRow = style({ display: "flex", alignItems: "center", gap: "28px", height: "64px" })
export const headLinks = style({
    display: "flex",
    alignItems: "center",
    gap: "24px",
    fontSize: "14px",
    "@media": { [atPhone]: { display: "none" } },
})
globalStyle(`${headLinks} a`, { color: ck.text, textDecoration: "none" })
globalStyle(`${headLinks} a:hover, ${headLinks} a[aria-current="page"]`, { color: ck.ink })
export const headActions = style({ marginLeft: "auto", display: "flex", alignItems: "center", gap: "16px" })
export const signIn = style({
    fontSize: "14px",
    color: ck.text,
    textDecoration: "none",
    ":hover": { color: ck.ink },
    "@media": { [atPhone]: { display: "none" } },
})
export const menuButton = style({
    display: "none",
    padding: "6px 10px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.sm,
    background: "transparent",
    color: ck.ink,
    font: `500 13px/1 ${ck.sans}`,
    cursor: "pointer",
    "@media": { [atPhone]: { display: "inline-block" } },
})
export const menu = style({
    position: "fixed",
    inset: "64px 0 0 0",
    zIndex: 19,
    background: ck.ground,
    padding: "8px 0 24px",
    overflowY: "auto",
})
export const menuLinks = style({ display: "grid" })
globalStyle(`${menuLinks} a`, {
    display: "block",
    padding: "14px 0",
    borderBottom: `1px solid ${ck.line}`,
    color: ck.ink,
    fontSize: "17px",
    textDecoration: "none",
})

/* A section of a public page: kicker, heading, one supporting line, the content. */
export const section = style({ padding: "96px 0", "@media": { [atPhone]: { padding: "64px 0" } } })
export const sectionBand = style({ background: ck.band })
export const sectionTight = style({ paddingTop: "48px", paddingBottom: "48px" })
export const h2 = style({
    margin: "0 0 12px",
    maxWidth: "22em",
    fontSize: "clamp(28px, 3.6vw, 40px)",
    lineHeight: 1.12,
    letterSpacing: "-0.025em",
    fontWeight: 650,
})
export const sub = style({
    margin: "0 0 32px",
    maxWidth: "40em",
    fontSize: "17px",
    lineHeight: 1.55,
    color: ck.text,
})

/* The quiet footer: the mark and the name, one row of links, one sentence. Nothing under it. */
export const foot = style({ borderTop: `1px solid ${ck.line}`, padding: "40px 0 48px", fontSize: "14px" })
export const footRow = style({
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "16px 32px",
})
export const footLinks = style({
    display: "flex",
    flexWrap: "wrap",
    gap: "8px 20px",
    marginLeft: "auto",
    "@media": { [atDrawer]: { marginLeft: 0, width: "100%" } },
})
globalStyle(`${footLinks} a`, { color: ck.text, textDecoration: "none" })
globalStyle(`${footLinks} a:hover`, { color: ck.ink })
export const footNote = style({ margin: "20px 0 0", maxWidth: "48em", fontSize: "13px", color: ck.quiet })
