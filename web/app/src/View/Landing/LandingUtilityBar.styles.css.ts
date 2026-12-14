import { style } from "@vanilla-extract/css"
import { marketing } from "@base/design-system/marketing-theme"

/**
 * The utility bar over the nav: small type on the page ground with a hairline
 * under it, running edge to edge past the page column (the full-bleed band
 * idiom LandingToneBand uses). Every color is a marketing token, so a toned
 * bar only needs the tone band's theme class around it.
 */
export const bar = style({
    position: "relative",
    background: marketing.color.pageBg,
    color: marketing.color.subtle,
    boxShadow: `0 0 0 100vmax ${marketing.color.pageBg}`,
    clipPath: "inset(0 -100vmax)",
    borderBottom: `1px solid ${marketing.color.line}`,
    fontFamily: marketing.font.body,
    fontSize: 12,
    lineHeight: 1.4,
})

/** The `surface` ground: the preset's raised card ground in place of the page's. */
export const surface = style({
    background: marketing.color.surface,
    boxShadow: `0 0 0 100vmax ${marketing.color.surface}`,
})

export const inner = style({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    minHeight: 36,
})

const list = style({
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    margin: 0,
    padding: 0,
    listStyle: "none",
    minWidth: 0,
})

export const items = style([
    list,
    {
        columnGap: 18,
        textTransform: "uppercase",
        letterSpacing: "0.08em",
        fontSize: 11,
        fontWeight: 600,
    },
])

export const item = style({
    whiteSpace: "nowrap",
    "@media": {
        "(max-width: 720px)": {
            selectors: { "&:not(:first-child)": { display: "none" } },
        },
    },
})

export const links = style([list, { columnGap: 18, justifyContent: "flex-end" }])

export const linkItem = style({
    "@media": { "(max-width: 720px)": { display: "none" } },
})

export const link = style({
    color: "inherit",
    textDecoration: "none",
    whiteSpace: "nowrap",
    selectors: { "&:hover": { color: marketing.color.text } },
})

export const phone = style([
    link,
    {
        color: marketing.color.text,
        fontWeight: 700,
        fontVariantNumeric: "tabular-nums",
    },
])
