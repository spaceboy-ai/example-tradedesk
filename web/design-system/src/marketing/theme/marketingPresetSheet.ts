import { packBrand, packFont } from "../../theme/themeConfig"
import {
    MARKETING_RADIUS_CONTROL_FLOOR_VAR,
    MARKETING_RADIUS_FLOOR_VAR,
    MARKETING_RADIUS_SCALE_VAR,
} from "./feelBridge"
import {
    marketingPresetDefinitions,
    resolvePresetOverlay,
    type MarketingMode,
    type MarketingPresetName,
    type PresetDefinition,
} from "./marketingPresets"

/**
 * The marketing preset theme classes, painted on demand.
 *
 * Every preset has one class per appearance (light/dark) that assigns the
 * full `--marketing-*` token set (the contract in marketingTheme.css.ts).
 * These used to be baked by vanilla-extract into the entry stylesheet — all
 * presets x both appearances, ~300 KB of CSS every app shipped on every page
 * (the signed-in console included) to use at most one or two. Now the class
 * names are stable strings and `ensureMarketingPresetSheet` writes the one
 * rule a rendered page needs, during render, before first paint.
 *
 * The rule is the same `.class { --marketing-*: ... }` the bake produced,
 * inserted at the head's start so every bundled stylesheet still comes after
 * it (unchanged cascade order). themeHotUpdate.ts repaints live theme edits
 * over these classes exactly as before (doubled selectors).
 */

export const marketingPresetNames = Object.keys(marketingPresetDefinitions) as MarketingPresetName[]

/** Preset name → per-appearance theme classes; `MarketingPage` applies the resolved mode's. */
export const marketingPresetModeClasses = Object.fromEntries(
    marketingPresetNames.map((name) => [
        name,
        { light: `marketing-preset-${name}-light`, dark: `marketing-preset-${name}-dark` },
    ]),
) as Record<MarketingPresetName, Record<MarketingMode, string>>

/**
 * Preset name → its NATIVE-appearance class, for surfaces that pin a preset
 * outside the theme contract's reach (e.g. isolated stories; call
 * `ensureMarketingPresetSheet` for it). Live pages go through MarketingPage.
 */
export const marketingPresetClasses = Object.fromEntries(
    marketingPresetNames.map((name) => [
        name,
        marketingPresetModeClasses[name][marketingPresetDefinitions[name].nativeMode],
    ]),
) as Record<MarketingPresetName, string>

/**
 * The Feel bridge: theme-contract radius/density land on marketing pages as
 * scale factors (set inline by MarketingPage), and the preset's authored
 * radii become calc() of the factor (see feelBridge.ts).
 */
function scaledRadius(authored: string): string {
    return `max(calc(${authored} * var(${MARKETING_RADIUS_SCALE_VAR}, 1)), var(${MARKETING_RADIUS_FLOOR_VAR}, 0px))`
}

function scaledControlRadius(authored: string): string {
    return `max(calc(${authored} * var(${MARKETING_RADIUS_SCALE_VAR}, 1)), var(${MARKETING_RADIUS_CONTROL_FLOOR_VAR}, var(${MARKETING_RADIUS_FLOOR_VAR}, 0px)))`
}

/** The full `--marketing-*` declaration list for one preset appearance. */
export function marketingPresetDeclarations(
    definition: PresetDefinition,
    mode: MarketingMode,
    brand: { accent: string; accentDark: string } | null,
    font: string | null,
): Array<[string, string]> {
    // Resolution order (packs/README.md): customer brand > preset palette.
    const overlay = resolvePresetOverlay(definition, mode, brand, font)
    const variant = definition.modes[mode]
    return [
        ["--marketing-color-pageBg", variant.palette.pageBg],
        ["--marketing-color-surface", variant.palette.surface],
        ["--marketing-color-line", variant.palette.line],
        ["--marketing-color-text", variant.palette.text],
        ["--marketing-color-subtle", variant.palette.subtle],
        ["--marketing-color-accent", overlay.accent],
        ["--marketing-color-accentSoft", overlay.accentSoft],
        ["--marketing-color-onAccent", overlay.onAccent],
        ["--marketing-color-inkOnAccent", overlay.inkOnAccent],
        ["--marketing-color-inkOnSpot", overlay.inkOnSpot],
        ["--marketing-font-display", overlay.fontDisplay],
        ["--marketing-font-body", overlay.fontBody],
        ["--marketing-display-weight", definition.display.weight],
        ["--marketing-display-tracking", definition.display.tracking],
        ["--marketing-display-accentStyle", definition.display.accentStyle],
        ["--marketing-display-transform", definition.display.transform],
        ["--marketing-display-scale", definition.display.scale],
        ["--marketing-shape-radiusCard", scaledRadius(definition.shape.radiusCard)],
        ["--marketing-shape-radiusControl", scaledControlRadius(definition.shape.radiusControl)],
        ["--marketing-shape-borderWidth", definition.shape.borderWidth],
        ["--marketing-shape-shadowCard", variant.shadowCard],
        ["--marketing-shape-shadowCta", overlay.shadowCta],
        ["--marketing-background-page", overlay.backgroundPage],
        ["--marketing-motion-rise", definition.motion.rise],
        ["--marketing-layout-maxWidth", definition.maxWidth],
    ]
}

/** The class rule for one preset appearance under the deployed theme's brand/font overlay. */
export function marketingPresetCss(name: MarketingPresetName, mode: MarketingMode): string {
    const declarations = marketingPresetDeclarations(
        marketingPresetDefinitions[name],
        mode,
        packBrand ? { accent: packBrand.accent, accentDark: packBrand.accentDark } : null,
        packFont,
    )
    const body = declarations.map(([property, value]) => `${property}:${value}`).join(";")
    return `.${marketingPresetModeClasses[name][mode]}{${body}}`
}

const SHEET_ID = "marketing-preset-sheet"
const painted = new Set<string>()

/**
 * Makes sure the class rule for this preset appearance is in the document.
 * Idempotent and cheap; safe to call during render.
 */
export function ensureMarketingPresetSheet(name: MarketingPresetName, mode: MarketingMode): void {
    if (typeof document === "undefined" || marketingPresetDefinitions[name] === undefined) return
    const key = `${name}:${mode}`
    let tag = document.getElementById(SHEET_ID)
    if (painted.has(key) && tag !== null) return
    if (tag === null) {
        painted.clear()
        tag = document.createElement("style")
        tag.id = SHEET_ID
        document.head.insertBefore(tag, document.head.firstChild)
    }
    tag.appendChild(document.createTextNode(`${marketingPresetCss(name, mode)}\n`))
    painted.add(key)
}
