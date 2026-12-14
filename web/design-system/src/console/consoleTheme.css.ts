import { globalStyle, keyframes, style } from "@vanilla-extract/css"
import { resolvedDarkColors } from "../theme/themeConfig"
import { vars } from "../theme/tokens.css"

/**
 * The console kit's roles, every one read from the theme contract
 * (`repobot.theme.json` through `vars`), so a palette, font, radius or mode
 * from a chosen design direction carries through the whole kit.
 *
 * The look the roles describe (docs/design/reference.md): one ground,
 * hairlines rather than shadows, ink for text and the primary action, the
 * accent used small (the current row, kickers, a link's underline), status
 * as a dot and a word, mono for what a machine reads and for small labels.
 */
const mix = (a: string, b: string, amountOfA: number): string =>
    `color-mix(in srgb, ${a} ${amountOfA}%, ${b})`

export const ck = {
    /** The page and its cards. */
    ground: vars.color.surface,
    surface: vars.color.surface,
    /** Alternate ground: hovers, a prompt card, inline code, quiet bars. */
    band: vars.color.background,
    /** The rail and the docs sidebar: the page's quiet ground beside the white work area. */
    side: vars.color.background,
    /** A hover on the rail (a step darker than the rail). */
    sideHover: mix(vars.color.background, vars.color.textPrimary, 94),
    ink: vars.color.textPrimary,
    /** Running text: between ink and the quiet grey. */
    text: mix(vars.color.textPrimary, vars.color.textSecondary, 45),
    quiet: vars.color.textSecondary,
    line: vars.color.border,
    /** The stronger hairline: inputs, outlined buttons, dashed states. */
    line2: mix(vars.color.border, vars.color.textSecondary, 72),
    accent: vars.color.accent,
    accentText: vars.color.accentText,
    focus: vars.color.accent,
    ok: vars.color.success,
    bad: vars.color.danger,
    run: vars.color.warning,
    info: vars.color.info,
    muted: vars.color.textSecondary,
    overlay: vars.color.overlay,
    menuShadow: vars.shadow.md,
    dialogShadow: vars.shadow.lg,
    sans: vars.fontFamily.body,
    mono: vars.fontFamily.mono,
    radius: {
        /** Inputs, small buttons, tags. */
        sm: vars.radius.sm,
        /** Buttons. */
        button: `calc((${vars.radius.sm} + ${vars.radius.md}) / 2)`,
        /** Cards, tables, states. */
        md: vars.radius.md,
        /** Code boxes, dialogs. */
        lg: `calc((${vars.radius.md} + ${vars.radius.lg}) / 2)`,
        pill: vars.radius.pill,
    },
    ease: `${vars.motion.durationBase} ${vars.motion.easingEmphasis}`,
    fast: `${vars.motion.durationFast} ${vars.motion.easing}`,
}

/**
 * Code is drawn on the project's dark palette in both modes: a dark box on
 * a light page, a deeper box on a dark one. The values come from the
 * theme's resolved dark colours (palette `*Dark` keys), so they follow the
 * project's palette too.
 */
const dark = resolvedDarkColors
export const code = {
    bg: mix(dark.background, "black", 70),
    bar: mix(dark.background, "black", 88),
    line: dark.border,
    text: dark.textPrimary,
    dim: dark.textSecondary,
    ok: dark.success,
    str: dark.warning,
    key: dark.info,
}

export const breakpoints = {
    /** The rail becomes a drawer; tables become labelled blocks. */
    drawer: 900,
    /** Gutters 16 px; card grids one column. */
    phone: 720,
}
export const atDrawer = `screen and (max-width: ${breakpoints.drawer}px)`
export const atPhone = `screen and (max-width: ${breakpoints.phone}px)`
export const reducedMotion = "(prefers-reduced-motion: reduce)"

export const spin = keyframes({ to: { transform: "rotate(360deg)" } })
export const pulse = keyframes({ "50%": { opacity: 0.45 } })

/**
 * The kit's root: type, ground and focus for everything inside it. Every
 * kit surface that renders on its own (the shell, a portaled dialog or
 * menu, a site page) carries it.
 */
export const root = style({
    color: ck.ink,
    fontFamily: ck.sans,
    fontSize: "14px",
    lineHeight: 1.55,
    textAlign: "left",
    WebkitFontSmoothing: "antialiased",
    MozOsxFontSmoothing: "grayscale",
})

globalStyle(`${root} *, ${root} *::before, ${root} *::after`, { boxSizing: "border-box" })
globalStyle(`${root} :where(a)`, { color: "inherit", textUnderlineOffset: "3px" })
globalStyle(`${root} :where(code, kbd, samp)`, { fontFamily: ck.mono, fontSize: "0.9em" })
globalStyle(
    `${root} :where(a, button, input, select, textarea, summary, pre[tabindex], [tabindex="0"]):focus-visible`,
    { outline: `2px solid ${ck.focus}`, outlineOffset: "2px", borderRadius: ck.radius.sm },
)

/**
 * Direction-only styles: a console root with a chosen direction carries
 * `data-direction` and the `--sb-*` tokens (surface.ts). Rules under this
 * selector read those tokens; a project without a direction never matches
 * them, so its console renders exactly as before.
 */
export const inDirection = "[data-direction]"

/** Small type roles. */
export const kicker = style({
    margin: "0 0 14px",
    font: `600 12px/1.3 ${ck.mono}`,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: ck.accent,
})

export const label = style({
    margin: 0,
    font: `600 10px/1.3 ${ck.mono}`,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: ck.quiet,
})

export const mono = style({ fontFamily: ck.mono, fontSize: "13px" })
export const dim = style({ color: ck.quiet })
export const srOnly = style({
    position: "absolute",
    width: "1px",
    height: "1px",
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
})

export const link = style({
    color: ck.ink,
    textDecoration: "underline",
    textDecorationColor: ck.accent,
    textDecorationThickness: "1.5px",
    textUnderlineOffset: "3px",
    ":hover": { color: ck.accent },
})
