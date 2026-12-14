import type React from "react"
import { useEffect, useMemo, useSyncExternalStore } from "react"
import {
    resolveSurfaceTokens,
    surfaceCustomProperties,
    type SurfaceTokens,
    type ThemeSurface,
} from "./direction.mjs"
import { ensureGoogleFonts } from "./googleFonts"
import { rawThemeContract, type RepobotThemeConfig } from "./themeConfig"
import { getThemeContractOverride, subscribeThemeContract } from "./themeContractStore"
import { vars } from "./tokens.css"

/**
 * How the starter's own surfaces (sign-in, console, checkout) wear the
 * chosen design direction (`repobot.theme.json` → `direction`, with
 * `surfaces.<name>` overrides; docs/design-system.md "Direction tokens").
 *
 * A surface root spreads `surfaceStyle(tokens)` onto its element: that sets
 * the `--sb-*` custom properties (ground, ink, accent, accent ink, fonts,
 * outline, shadow, radius) and re-points the design system's own variables
 * for everything inside it, so the primitives (Button, Input, Card, ...)
 * paint in the direction too. With no direction in the theme the tokens are
 * null and nothing is added: the surface renders exactly as before.
 */

export type { SurfaceTokens, ThemeSurface }

/** `var(--color-accent__abc)` → `--color-accent__abc`. */
function propertyName(reference: string): string {
    const match = /^var\((--[^,)]+)/.exec(reference)
    return match ? match[1]! : reference
}

/** The surface's tokens as inline style: `--sb-*` plus the design system's own variables. */
export function surfaceStyle(tokens: SurfaceTokens | null | undefined): React.CSSProperties {
    if (!tokens) return {}
    const style: Record<string, string> = { ...surfaceCustomProperties(tokens) }
    const set = (reference: string, value: string): void => {
        style[propertyName(reference)] = value
    }
    set(vars.color.background, tokens.ground)
    set(vars.color.surface, tokens.surface)
    set(vars.color.textPrimary, tokens.ink)
    set(vars.color.textSecondary, tokens.inkMuted)
    set(vars.color.accent, tokens.accent)
    set(vars.color.accentHover, tokens.accentHover)
    set(vars.color.accentText, tokens.accentInk)
    set(vars.color.border, tokens.outline > 0 ? tokens.outlineColor : tokens.hairline)
    set(vars.color.input, tokens.outline > 0 ? tokens.outlineColor : tokens.hairline)
    set(vars.fontFamily.body, tokens.bodyFont)
    set(vars.fontFamily.display, tokens.displayFont)
    set(vars.radius.sm, `${tokens.radius.sm}px`)
    set(vars.radius.md, `${tokens.radius.md}px`)
    set(vars.radius.lg, `${tokens.radius.lg}px`)
    set(vars.treatment.cardShadow, tokens.shadow.css)
    return style as React.CSSProperties
}

/** Pure form for tests and non-React callers. */
export function surfaceTokensFor(
    theme: RepobotThemeConfig | null,
    surface: ThemeSurface,
): SurfaceTokens | null {
    return resolveSurfaceTokens(theme, surface)
}

/**
 * The surface's tokens from the live theme contract (a dev edit to
 * repobot.theme.json repaints without a reload), or null when the theme
 * declares no direction.
 */
export function useSurfaceTokens(surface: ThemeSurface): SurfaceTokens | null {
    const override = useSyncExternalStore(
        subscribeThemeContract,
        getThemeContractOverride,
        getThemeContractOverride,
    )
    return useMemo(() => resolveSurfaceTokens(override ?? rawThemeContract, surface), [override, surface])
}

/** The props a surface root spreads: `data-direction` plus the inline token style (empty when no direction). */
export function useSurfaceProps(surface: ThemeSurface): {
    tokens: SurfaceTokens | null
    style: React.CSSProperties
    "data-direction"?: string
} {
    const tokens = useSurfaceTokens(surface)
    // index.html links no Google Fonts up front (googleFonts.ts): a direction
    // whose display or body face is Google-hosted asks for it here, so the
    // sign-in, console and checkout surfaces draw it without a page-wide link.
    useEffect(() => {
        if (tokens) ensureGoogleFonts([tokens.displayFont, tokens.bodyFont])
    }, [tokens])
    return useMemo(
        () =>
            tokens
                ? { tokens, style: surfaceStyle(tokens), "data-direction": surface }
                : { tokens: null, style: {} },
        [tokens, surface],
    )
}
