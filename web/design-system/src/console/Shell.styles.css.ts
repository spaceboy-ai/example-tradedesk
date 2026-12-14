import { createVar, globalStyle, style } from "@vanilla-extract/css"
import { atDrawer, ck, reducedMotion } from "./consoleTheme.css"

/**
 * One layout for both rail states. The rail is 232 px open and 64 px folded;
 * every row starts at x = 10 with its icon in a 44 px slot, so the mark,
 * every icon and the avatar are centred on x = 32 in both states and nothing
 * moves: folding narrows the column and the labels fade.
 */
export const railWidth = createVar()

export const app = style({
    vars: { [railWidth]: "232px" },
    display: "grid",
    gridTemplateColumns: `${railWidth} minmax(0, 1fr)`,
    minHeight: "100dvh",
    background: ck.ground,
    transition: `grid-template-columns ${ck.ease}`,
    "@media": {
        [reducedMotion]: { transition: "none" },
        [atDrawer]: { gridTemplateColumns: "minmax(0, 1fr)" },
    },
})
export const appCollapsed = style({ vars: { [railWidth]: "64px" } })

export const rail = style({
    position: "sticky",
    top: 0,
    height: "100dvh",
    minWidth: 0,
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    padding: "14px 10px 10px",
    background: ck.side,
    borderRight: `1px solid ${ck.line}`,
    "@media": {
        [atDrawer]: {
            display: "none",
            position: "fixed",
            inset: "56px 0 0 0",
            zIndex: 30,
            height: "auto",
            padding: "12px 16px 16px",
            borderRight: 0,
        },
    },
})
export const railOpen = style({ "@media": { [atDrawer]: { display: "flex" } } })

export const railTop = style({
    display: "flex",
    alignItems: "center",
    height: "36px",
    minWidth: 0,
    whiteSpace: "nowrap",
    "@media": { [atDrawer]: { display: "none" } },
})

/* The mark and the word are one button: the whole of it folds and opens the rail. */
export const toggle = style({
    display: "flex",
    alignItems: "center",
    maxWidth: "100%",
    height: "36px",
    padding: "0 12px 0 0",
    border: 0,
    borderRadius: ck.radius.button,
    background: "transparent",
    color: ck.ink,
    font: "inherit",
    whiteSpace: "nowrap",
    overflow: "hidden",
    cursor: "pointer",
    transition: `max-width ${ck.ease}`,
    ":hover": { background: ck.sideHover },
    ":focus-visible": { outline: `2px solid ${ck.focus}`, outlineOffset: "1px" },
})
globalStyle(`${appCollapsed} ${toggle}`, { maxWidth: "44px" })

export const markSlot = style({
    flex: "0 0 44px",
    display: "grid",
    placeItems: "center",
    width: "44px",
    height: "36px",
})
export const tile = style({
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
globalStyle(`${tile} img, ${tile} svg`, {
    display: "block",
    width: "100%",
    height: "100%",
    objectFit: "cover",
})
/* A project's own brand (ConsoleShell `brand`), in place of the mark and the word. */
export const brandSlot = style({
    display: "flex",
    alignItems: "center",
    flex: "none",
    height: "36px",
    paddingLeft: "8px",
    minWidth: 0,
})
export const word = style({
    fontWeight: 650,
    fontSize: "17px",
    letterSpacing: "-0.02em",
    lineHeight: 1,
    color: ck.ink,
    overflow: "hidden",
    textOverflow: "ellipsis",
})

/* Labels fade as the rail folds; they keep their size, so rows keep theirs. */
export const fades = style({
    transition: `opacity ${ck.ease}`,
    "@media": { [reducedMotion]: { transition: "none" } },
})
globalStyle(`${appCollapsed} ${fades}`, { opacity: 0 })
globalStyle(`${appCollapsed} ${fades}`, { "@media": { [atDrawer]: { opacity: 1 } } })

/* The organisation in view: a native select laid over the row when there are several. */
export const org = style({
    position: "relative",
    display: "flex",
    alignItems: "center",
    flex: "none",
    height: "36px",
    padding: "0 8px 0 0",
    border: `1px solid ${ck.line}`,
    borderRadius: ck.radius.button,
    background: ck.surface,
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    selectors: { "&:focus-within": { outline: `2px solid ${ck.focus}`, outlineOffset: "1px" } },
})
export const orgTile = style({
    flex: "none",
    display: "grid",
    placeItems: "center",
    margin: "0 10px",
    width: "22px",
    height: "22px",
    borderRadius: `calc(${ck.radius.sm} - 1px)`,
    background: ck.ink,
    color: ck.ground,
    font: `700 11px/1 ${ck.mono}`,
})
export const orgName = style({
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    fontWeight: 600,
    fontSize: "13px",
})
export const orgRole = style({
    flex: "none",
    marginLeft: "8px",
    font: `600 10px/1 ${ck.mono}`,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: ck.quiet,
})
export const orgTag = style({
    flex: "none",
    marginLeft: "8px",
    padding: "2px 6px",
    border: `1px dashed ${ck.run}`,
    borderRadius: `calc(${ck.radius.sm} - 1px)`,
    font: `600 10px/1.2 ${ck.mono}`,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: ck.run,
})
export const orgSelect = style({
    position: "absolute",
    inset: 0,
    width: "100%",
    opacity: 0,
    cursor: "pointer",
    fontSize: "16px",
})

export const nav = style({
    flex: 1,
    minHeight: 0,
    overflowX: "hidden",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    margin: "0 -4px",
    padding: "2px 4px",
    scrollbarWidth: "thin",
})
export const section = style({
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    minWidth: 0,
    gap: "2px",
})

/* A section heading: the same 18 px in both states; folded, a short rule. */
export const sectionLabel = style({
    position: "relative",
    height: "18px",
    padding: "0 10px",
    font: `600 10px/18px ${ck.mono}`,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: ck.quiet,
    whiteSpace: "nowrap",
    overflow: "hidden",
    "::after": {
        content: "",
        position: "absolute",
        left: "8px",
        width: "28px",
        top: "50%",
        height: "1px",
        background: ck.line2,
        opacity: 0,
        transition: `opacity ${ck.ease}`,
    },
})
globalStyle(`${appCollapsed} ${sectionLabel}::after`, { opacity: 1 })
globalStyle(`${appCollapsed} ${sectionLabel}::after`, { "@media": { [atDrawer]: { opacity: 0 } } })

export const list = style({
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: "1px",
})
export const nested = style({
    position: "relative",
    marginTop: "1px",
    "::before": {
        content: "",
        position: "absolute",
        top: 0,
        bottom: "8px",
        left: "21.5px",
        width: "1px",
        background: ck.line2,
        transition: `opacity ${ck.ease}`,
    },
})
globalStyle(`${appCollapsed} ${nested}::before`, { opacity: 0 })

export const link = style({
    display: "flex",
    alignItems: "center",
    width: "100%",
    height: "32px",
    padding: "0 10px 0 0",
    border: 0,
    borderRadius: ck.radius.sm,
    background: "transparent",
    font: "inherit",
    fontSize: "14px",
    textAlign: "left",
    textDecoration: "none",
    color: ck.text,
    whiteSpace: "nowrap",
    overflow: "hidden",
    cursor: "pointer",
    ":hover": { background: ck.sideHover, color: ck.ink },
    selectors: {
        "&[aria-current='page']": {
            background: ck.surface,
            color: ck.ink,
            fontWeight: 600,
            boxShadow: `inset 0 0 0 1px ${ck.line}`,
        },
    },
    "@media": { [atDrawer]: { height: "40px", fontSize: "15px" } },
})
globalStyle(`${nested} ${link}`, {
    marginLeft: "16px",
    width: "calc(100% - 16px)",
    transition: `margin-left ${ck.ease}, width ${ck.ease}`,
})
globalStyle(`${appCollapsed} ${nested} ${link}`, { marginLeft: 0, width: "100%" })
globalStyle(`${appCollapsed} ${nested} ${link}`, {
    "@media": { [atDrawer]: { marginLeft: "16px", width: "calc(100% - 16px)" } },
})

export const icon = style({
    flex: "none",
    display: "grid",
    placeItems: "center",
    margin: "0 14px",
    width: "16px",
    height: "16px",
    color: ck.quiet,
})
globalStyle(`${icon} svg`, { width: "16px", height: "16px" })
globalStyle(`${link}:hover ${icon}`, { color: ck.ink })
globalStyle(`${link}[aria-current="page"] ${icon}`, { color: ck.accent })
export const text = style({ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" })
export const badge = style({
    marginLeft: "auto",
    padding: "1px 6px",
    borderRadius: ck.radius.pill,
    background: ck.ink,
    color: ck.ground,
    font: `600 11px/1.4 ${ck.mono}`,
})

export const foot = style({
    display: "grid",
    gap: "6px",
    paddingTop: "8px",
    borderTop: `1px solid ${ck.line}`,
})

/* The signed-in person, at the foot and always in view. */
export const account = style({
    display: "flex",
    alignItems: "center",
    width: "100%",
    minWidth: 0,
    height: "44px",
    padding: "0 8px 0 0",
    border: 0,
    borderRadius: ck.radius.button,
    background: "transparent",
    color: ck.ink,
    font: "inherit",
    textAlign: "left",
    cursor: "pointer",
    overflow: "hidden",
    whiteSpace: "nowrap",
    selectors: { "&:hover, &[aria-expanded='true']": { background: ck.sideHover } },
})
export const avatar = style({
    flex: "0 0 28px",
    display: "grid",
    placeItems: "center",
    width: "28px",
    height: "28px",
    margin: "0 8px",
    borderRadius: "50%",
    background: ck.ink,
    color: ck.ground,
    font: `600 11px/1 ${ck.sans}`,
    letterSpacing: "0.02em",
    overflow: "hidden",
})
globalStyle(`${avatar} img`, { width: "100%", height: "100%", objectFit: "cover" })
export const accountText = style({ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 })
export const accountName = style({
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: "13px",
    fontWeight: 600,
    lineHeight: "18px",
})
export const accountSub = style({
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: "12px",
    lineHeight: "16px",
    color: ck.quiet,
})

/* The account menu is fixed to the window, so the folded rail never clips it. */
export const menu = style({
    position: "fixed",
    zIndex: 60,
    width: "240px",
    padding: "6px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.md,
    background: ck.surface,
    boxShadow: ck.menuShadow,
    display: "grid",
    gap: "1px",
})
export const who = style({
    display: "grid",
    padding: "6px 8px 8px",
    marginBottom: "4px",
    borderBottom: `1px solid ${ck.line}`,
})
export const whoName = style({
    fontSize: "13px",
    fontWeight: 600,
    color: ck.ink,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
})
export const whoSub = style({
    fontSize: "12px",
    color: ck.quiet,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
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
    textDecoration: "none",
    cursor: "pointer",
    selectors: { "&:hover, &:focus-visible": { background: ck.band, color: ck.ink, outline: "none" } },
})
globalStyle(`${menuItem} svg`, { flex: "none", width: "15px", height: "15px", color: ck.quiet })

/* A folded row's name, beside the rail. */
export const tip = style({
    position: "fixed",
    left: "72px",
    transform: "translateY(-50%)",
    zIndex: 60,
    padding: "4px 8px",
    borderRadius: ck.radius.sm,
    background: ck.ink,
    color: ck.ground,
    font: `500 12px/1.4 ${ck.sans}`,
    whiteSpace: "nowrap",
    pointerEvents: "none",
    "@media": { [atDrawer]: { display: "none" } },
})

export const main = style({ minWidth: 0, display: "flex", flexDirection: "column" })

/* The 56 px bar that says where you are; it stays in view as the page scrolls. */
export const top = style({
    position: "sticky",
    top: 0,
    zIndex: 20,
    display: "flex",
    alignItems: "center",
    gap: "16px",
    height: "56px",
    padding: "0 32px",
    borderBottom: `1px solid ${ck.line}`,
    background: ck.ground,
    "@media": { [atDrawer]: { padding: "0 16px", gap: "10px" } },
})
export const menuButton = style({
    display: "none",
    placeItems: "center",
    width: "32px",
    height: "32px",
    marginLeft: "-6px",
    padding: 0,
    border: 0,
    borderRadius: ck.radius.sm,
    background: "transparent",
    color: ck.ink,
    cursor: "pointer",
    "@media": { [atDrawer]: { display: "inline-grid" } },
})
export const topBrand = style({ display: "none", "@media": { [atDrawer]: { display: "inline-grid" } } })
export const crumbs = style({
    display: "flex",
    alignItems: "center",
    gap: "8px",
    minWidth: 0,
    color: ck.quiet,
    whiteSpace: "nowrap",
    overflow: "hidden",
})
globalStyle(`${crumbs} a`, { textDecoration: "none" })
globalStyle(`${crumbs} a:hover`, { color: ck.ink })
export const crumbHere = style({
    color: ck.ink,
    fontWeight: 600,
    overflow: "hidden",
    textOverflow: "ellipsis",
})
export const crumbHideOnPhone = style({ "@media": { [atDrawer]: { display: "none" } } })
export const topSide = style({
    marginLeft: "auto",
    display: "flex",
    alignItems: "center",
    gap: "12px",
    flex: "none",
})

/* A page that is not a kit Page (a kernel page in the shell) still gets the page's measure. */
export const content = style({ minWidth: 0 })
globalStyle(`${content} > :not([data-console-page])`, {
    width: "100%",
    maxWidth: "1120px",
    padding: "32px 32px 64px",
    "@media": { [atDrawer]: { padding: "24px 16px 48px" } },
})
