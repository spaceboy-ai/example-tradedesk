import { style } from "@vanilla-extract/css"
import { marketing } from "./theme/marketingTheme.css"
import { scaledSpace } from "./theme/feelBridge"
import { captionFontStack, ctaPrimary, section, sectionKicker } from "./shared.css"

const PHONE = "(max-width: 760px)"
const LEADER = 44

export const wrap = style([
    section,
    {
        display: "grid",
        gridTemplateColumns: "minmax(0, 0.8fr) minmax(0, 1.5fr)",
        gridTemplateAreas: '"copy plate" "notes plate"',
        gridTemplateRows: "auto 1fr",
        columnGap: scaledSpace(48),
        rowGap: scaledSpace(24),
        alignItems: "start",
        textAlign: "left",
        "@media": {
            [PHONE]: {
                gridTemplateColumns: "1fr",
                gridTemplateAreas: '"copy" "plate" "notes"',
                gridTemplateRows: "auto",
            },
        },
    },
])

export const copy = style({ gridArea: "copy" })
export const kicker = sectionKicker

export const headline = style({
    fontFamily: marketing.font.display,
    fontSize: "clamp(26px, 3.4vw, 38px)",
    fontWeight: marketing.display.weight,
    letterSpacing: marketing.display.tracking,
    textTransform: marketing.display.transform as "none",
    lineHeight: 1.12,
    color: marketing.color.text,
    margin: "0 0 16px",
})

export const body = style({ fontSize: 16, lineHeight: 1.65, color: marketing.color.subtle, margin: 0 })

export const plate = style({ gridArea: "plate", margin: 0, minWidth: 0 })

export const frame = style({
    position: "relative",
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusCard,
    overflow: "hidden",
    background: marketing.color.surface,
})

export const image = style({ display: "block", width: "100%", height: "auto" })

export const callout = style({
    position: "absolute",
    display: "flex",
    alignItems: "center",
    // The point's center sits on the coordinate.
    transform: "translate(-13px, -13px)",
    pointerEvents: "none",
})

export const calloutLeft = style({
    flexDirection: "row-reverse",
    transform: "translate(calc(-100% + 13px), -13px)",
})

/** The keynote under the pointer (or focus) lights its point on the plate. */
export const calloutActive = style({})

export const point = style({
    selectors: {
        [`${calloutActive} &`]: {
            transform: "scale(1.22)",
            boxShadow: `0 0 0 3px ${marketing.color.pageBg}`,
        },
    },
    flex: "0 0 auto",
    display: "grid",
    placeItems: "center",
    width: 26,
    height: 26,
    borderRadius: "50%",
    fontFamily: captionFontStack,
    fontSize: 12,
    fontWeight: 600,
    color: marketing.color.onAccent,
    background: marketing.color.accent,
    boxShadow: `0 0 0 2px ${marketing.color.pageBg}`,
    transition: "transform 160ms ease",
    "@media": { "(prefers-reduced-motion: reduce)": { transition: "none" } },
})

export const leader = style({
    flex: "0 0 auto",
    width: LEADER,
    height: 1,
    background: marketing.color.accent,
    boxShadow: `0 0 0 1px color-mix(in srgb, ${marketing.color.pageBg} 55%, transparent)`,
    "@media": { [PHONE]: { display: "none" } },
})

export const tag = style({
    flex: "0 0 auto",
    fontFamily: captionFontStack,
    fontSize: 11.5,
    lineHeight: 1.2,
    whiteSpace: "nowrap",
    color: marketing.color.text,
    background: marketing.color.pageBg,
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusControl,
    padding: "5px 8px",
    "@media": { [PHONE]: { display: "none" } },
})

export const titleBlock = style({
    display: "grid",
    gridAutoFlow: "column",
    gridAutoColumns: "minmax(0, 1fr)",
    borderLeft: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    marginTop: -1,
    "@media": { [PHONE]: { gridAutoFlow: "row", gridTemplateColumns: "1fr 1fr" } },
})

export const titleCell = style({
    display: "grid",
    gap: 2,
    padding: "8px 12px",
    borderRight: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
})

export const titleLabel = style({
    fontFamily: captionFontStack,
    fontSize: 10.5,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: marketing.color.subtle,
})

export const titleValue = style({ fontFamily: captionFontStack, fontSize: 13, color: marketing.color.text })

export const notes = style({ gridArea: "notes", minWidth: 0 })

export const keynotes = style({ listStyle: "none", margin: 0, padding: 0 })

export const keynote = style({
    display: "grid",
    gridTemplateColumns: "26px minmax(0, 1fr)",
    gap: 12,
    padding: "10px 0",
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    cursor: "default",
    outline: "none",
    selectors: {
        "&:last-child": { borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}` },
        "&:focus-visible": { boxShadow: `inset 3px 0 0 ${marketing.color.accent}` },
    },
})

export const keynoteActive = style({})

export const keynoteNumber = style({
    display: "grid",
    placeItems: "center",
    width: 22,
    height: 22,
    borderRadius: "50%",
    fontFamily: captionFontStack,
    fontSize: 11,
    color: marketing.color.accent,
    border: `1px solid ${marketing.color.accent}`,
    selectors: {
        [`${keynoteActive} &`]: { color: marketing.color.onAccent, background: marketing.color.accent },
    },
})

export const keynoteText = style({ display: "grid", gap: 3 })

export const keynoteLabel = style({ fontSize: 15, fontWeight: 600, color: marketing.color.text })

export const keynoteDetail = style({ fontSize: 14, lineHeight: 1.5, color: marketing.color.subtle })

export const cta = style([ctaPrimary, { marginTop: scaledSpace(20) }])
