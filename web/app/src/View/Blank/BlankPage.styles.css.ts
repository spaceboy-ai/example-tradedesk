import { keyframes, style } from "@vanilla-extract/css"

// The blank pack owns its art palette (packs own their art; see
// check-theme-hardcoding.mjs). Deliberately neutral: a warm near-black and an
// off-white, no brand accent. A new project's first page belongs to the
// project, not to the platform that hosts it.
const ground = "#121211"
const ink = "#e9e6dc"

const blink = keyframes({
    "0%, 49%": { opacity: 1 },
    "50%, 100%": { opacity: 0 },
})

export const page = style({
    position: "relative",
    minHeight: "100svh",
    margin: 0,
    background: ground,
    display: "grid",
    placeItems: "center",
})

// A block text cursor, resting: the page is empty and ready for input.
export const cursor = style({
    display: "block",
    width: 14,
    height: 26,
    background: ink,
    animation: `${blink} 1.05s steps(1, end) infinite`,
    "@media": {
        "(prefers-reduced-motion: reduce)": {
            animation: "none",
        },
    },
})
