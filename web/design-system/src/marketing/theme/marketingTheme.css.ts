import { createGlobalThemeContract } from "@vanilla-extract/css"

/**
 * The marketing token contract. Landing sections style themselves from these
 * variables only; a style preset assigns the full set, and
 * `LandingConfig.style.overrides` can re-assign individual vars at the page
 * root because the names are stable (`--marketing-*`) — that stability is
 * part of the landing kernel's public contract (docs/landing-kernel-spec.md).
 *
 * The preset definitions and the brand/font overlay math live in
 * marketingPresets.ts (a plain module). The per-preset theme classes are
 * painted on demand by marketingPresetSheet.ts (only the preset a page
 * renders reaches the document — baking all of them here cost every app
 * ~300 KB of entry CSS), and themeHotUpdate.ts re-runs the same resolution
 * to repaint live repobot.theme.json edits over those classes.
 *
 * Every preset bakes one class per appearance (light and dark); the theme
 * contract's resolved `mode` picks which one MarketingPage applies — the
 * Feel appearance toggle therefore restyles public pages, not just the app.
 */
export const marketing = createGlobalThemeContract(
    {
        color: {
            pageBg: null,
            surface: null,
            line: null,
            text: null,
            subtle: null,
            accent: null,
            accentSoft: null,
            onAccent: null,
            /**
             * Ink for text on an accent plate that keeps the page ink when
             * it reads there (≥4.5:1) and falls back to onAccent otherwise.
             */
            inkOnAccent: null,
            /**
             * Ink for text on a spot-1 plate: the deep-accent ink when it
             * reads there, otherwise the plate's own readable ink.
             */
            inkOnSpot: null,
        },
        font: {
            display: null,
            body: null,
        },
        display: {
            weight: null,
            tracking: null,
            /** "normal" | "italic" — how the headline's accent word is set. */
            accentStyle: null,
            /** "none" | "uppercase" — case treatment for display type. */
            transform: null,
            /**
             * Display-scale multiplier (the ambition axis): the big display
             * moments — hero headlines, stat numerals — calc() their sizes
             * against it, so monumental registers grow the type without
             * every section re-authoring its clamp.
             */
            scale: null,
        },
        shape: {
            radiusCard: null,
            radiusControl: null,
            borderWidth: null,
            shadowCard: null,
            shadowCta: null,
        },
        background: {
            /** Full background-image value for the page (gradients or "none"). */
            page: null,
        },
        motion: {
            /** Rise-on-load duration; "0ms" disables. */
            rise: null,
        },
        layout: {
            maxWidth: null,
        },
    },
    (_value, path) => `marketing-${path.join("-")}`,
)

export type { MarketingMode, MarketingPresetName } from "./marketingPresets"
export { grainTile } from "./marketingPresets"
export {
    marketingPresetClasses,
    marketingPresetModeClasses,
    marketingPresetNames,
} from "./marketingPresetSheet"
