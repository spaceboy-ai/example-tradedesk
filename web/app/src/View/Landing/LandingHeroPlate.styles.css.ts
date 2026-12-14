import { globalStyle, style } from "@vanilla-extract/css"
import { marketing } from "@base/design-system/marketing-theme"

/**
 * The hero plate's dress: the page register's own tokens throughout — the
 * frame in the register's hairline and corner, tags in inverse ink (the
 * page's text color as their ground, its page color as their type), the
 * title block in the register's small caps. Nothing here names a color.
 */

const NARROW = "(max-width: 960px)"
const PHONE = "(max-width: 640px)"

export const wrap = style({
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
    columnGap: 56,
    alignItems: "center",
    "@media": {
        [NARROW]: { gridTemplateColumns: "minmax(0, 1fr)", rowGap: 0 },
    },
})

export const copy = style({ minWidth: 0, paddingBottom: 40 })

// The headline shares the row with the plate: it sets on the register's
// display scale at a half-column measure rather than the full-width one.
globalStyle(`${copy} h1`, {
    fontSize: `calc(clamp(36px, 4.6vw, 64px) * ${marketing.display.scale})`,
})

export const facts = style({
    margin: 0,
    padding: 0,
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    maxWidth: 560,
})

export const fact = style({
    display: "grid",
    gridTemplateColumns: "120px minmax(0, 1fr)",
    gap: 16,
    padding: "12px 0",
    borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    "@media": { [PHONE]: { gridTemplateColumns: "96px minmax(0, 1fr)" } },
})

const smallCaps = {
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: "0.1em",
    textTransform: "uppercase",
    color: marketing.color.subtle,
} as const

export const factLabel = style({ ...smallCaps, margin: 0, paddingTop: 2 })

export const factValue = style({
    margin: 0,
    fontSize: 14,
    lineHeight: 1.45,
    color: marketing.color.text,
})

export const plate = style({
    position: "relative",
    margin: 0,
    padding: 10,
    minWidth: 0,
    background: marketing.color.surface,
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusCard,
    boxShadow: marketing.shape.shadowCard,
    "@media": { [NARROW]: { marginBottom: 48 } },
})

export const frame = style({
    position: "relative",
    overflow: "hidden",
    lineHeight: 0,
})

export const image = style({
    display: "block",
    width: "100%",
    height: "auto",
    aspectRatio: "4 / 3.4",
    objectFit: "cover",
})

export const callout = style({
    position: "absolute",
    display: "flex",
    alignItems: "center",
    transform: "translate(-11px, -11px)",
    // Sized by its tag, not by the room left between the point and the
    // frame's edge (a point near an edge would otherwise squeeze it).
    width: "max-content",
    lineHeight: 1.3,
    pointerEvents: "none",
})

export const calloutLeft = style({
    flexDirection: "row-reverse",
    transform: "translate(calc(-100% + 11px), -11px)",
})

export const point = style({
    flex: "none",
    display: "grid",
    placeItems: "center",
    width: 22,
    height: 22,
    borderRadius: 999,
    background: marketing.color.pageBg,
    color: marketing.color.text,
    border: `1.5px solid ${marketing.color.text}`,
    fontSize: 11,
    fontWeight: 700,
    fontVariantNumeric: "tabular-nums",
})

export const leader = style({
    flex: "none",
    width: 28,
    height: 1.5,
    background: marketing.color.pageBg,
    "@media": { [PHONE]: { display: "none" } },
})

export const tag = style({
    display: "grid",
    gap: 3,
    maxWidth: 210,
    padding: "8px 11px",
    background: marketing.color.text,
    color: marketing.color.pageBg,
    borderRadius: marketing.shape.radiusControl,
    "@media": { [PHONE]: { display: "none" } },
})

export const tagLabel = style({
    display: "block",
    fontSize: 13,
    fontWeight: 700,
    lineHeight: 1.3,
})

export const tagDetail = style({
    display: "block",
    fontSize: 11.5,
    lineHeight: 1.4,
    opacity: 0.82,
})

/** The callouts as text: read by assistive tech everywhere, shown on phones. */
export const legend = style({
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
    margin: 0,
    padding: 0,
    listStyle: "none",
    color: marketing.color.text,
    "@media": {
        [PHONE]: {
            position: "static",
            width: "auto",
            height: "auto",
            overflow: "visible",
            clipPath: "none",
            whiteSpace: "normal",
            display: "grid",
            gap: 10,
            padding: "12px 4px 4px",
        },
    },
})

export const legendItem = style({
    display: "grid",
    gridTemplateColumns: "22px minmax(0, 1fr)",
    gap: 10,
    alignItems: "start",
})

export const legendNumber = style([point, {}])

export const titleBlock = style({
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))",
    marginTop: 10,
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
})

export const titleCell = style({
    display: "grid",
    gap: 4,
    padding: "10px 12px 4px",
    minWidth: 0,
    selectors: {
        "& + &": { borderLeft: `${marketing.shape.borderWidth} solid ${marketing.color.line}` },
    },
})

export const titleLabel = style({ ...smallCaps, fontSize: 10 })

export const titleValue = style({
    fontSize: 14,
    fontWeight: 600,
    color: marketing.color.text,
    overflowWrap: "anywhere",
})

export const titleValueAccent = style([titleValue, { color: marketing.color.accent }])
