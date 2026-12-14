import { style } from "@vanilla-extract/css"
import { marketing } from "@base/design-system/marketing-theme"

/**
 * A toned band. The preset's other-appearance theme class sits on the same
 * element, so every `--marketing-*` token below (and inside the band)
 * resolves to that appearance. The ground runs edge to edge past the page
 * column the way the kernel's full-bleed bands do (a spread shadow clipped
 * to the band's own height), so no ancestor has to change width. The clip
 * reaches 1px past the band's top so bands meeting on a fractional pixel
 * leave no hairline of the page between them.
 */
export const band = style({
    position: "relative",
    // Holds the content's own margins inside the painted ground.
    display: "flow-root",
    background: marketing.color.pageBg,
    color: marketing.color.text,
    boxShadow: `0 0 0 100vmax ${marketing.color.pageBg}`,
    clipPath: "inset(-1px -100vmax 0)",
})

/** The section rhythm (64px × the page's density scale, as the section library spaces). */
const RHYTHM = "calc(64px * var(--marketing-space-scale, 1))"

/**
 * A section band. Sections open with the rhythm above them and close flush;
 * the band keeps that gap off the section before it and closes on the same
 * rhythm. Consecutive bands butt together (each paints its own ground), and
 * a band opening the page meets the chrome above it.
 */
export const section = style({
    marginTop: RHYTHM,
    paddingBottom: RHYTHM,
    selectors: {
        [`[data-rb-section]:has(> &) + [data-rb-section] > &`]: { marginTop: 0 },
        [`:not([data-rb-section]) + [data-rb-section] > &`]: { marginTop: 0 },
        [`[data-rb-section]:first-child > &`]: { marginTop: 0 },
    },
})

/** The nav's band: it carries the nav's stickiness, which a wrapper would otherwise trap. */
export const sticky = style({
    position: "sticky",
    top: 0,
    zIndex: 30,
})

/**
 * The footer's band: the last ground on the page runs on past the page
 * column's foot. Sections close flush, so the band opens on the section
 * rhythm (the page's ground between the last section and the footer's) —
 * unless the last section is itself a band, whose ground the footer's
 * continues (a band's only other tone is the footer's).
 */
export const foot = style({
    marginTop: RHYTHM,
    clipPath: "inset(-1px -100vmax -100vmax)",
    selectors: {
        [`[data-rb-section]:has(> [data-marketing-tone]) + &`]: { marginTop: 0 },
    },
})
