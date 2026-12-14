// Types for direction.mjs (the one implementation; see its header).

export type ThemeSurface = "auth" | "console" | "checkout" | "email"

export type DirectionShadowSpec =
    "none" | "soft" | "hard" | { style: "none" | "soft" | "hard"; x?: number; y?: number; color?: string }

export interface DirectionRadiusSpec {
    sm?: number
    md?: number
    lg?: number
    /** Buttons and inputs (999 for pills). */
    control?: number
}

/** `repobot.theme.json` → `direction` (and each `surfaces.<name>` override). */
export interface RepobotDirectionTokens {
    /** The design direction this came from (design/directions/<id>). */
    id?: string
    ground?: string
    surface?: string
    ink?: string
    inkMuted?: string
    accent?: string
    /** Text on the accent; replaced by a readable ink when under 4.5:1. */
    accentInk?: string
    /** A preset key or a CSS font-family stack. */
    displayFont?: string
    bodyFont?: string
    /** Outline width in px (0 = none). */
    outline?: number
    /** Defaults to ink when `outline` is set. */
    outlineColor?: string
    shadow?: DirectionShadowSpec
    /** px; one number is the md step. */
    radius?: number | DirectionRadiusSpec
}

export interface RepobotConsoleSurfaceOverrides extends RepobotDirectionTokens {
    /** "calm" (default) derives a quieter console from the direction; "direction" uses it as is. */
    palette?: "calm" | "direction"
}

export interface RepobotSurfaceOverrides {
    auth?: RepobotDirectionTokens
    console?: RepobotConsoleSurfaceOverrides
    checkout?: RepobotDirectionTokens
    email?: RepobotDirectionTokens
}

export interface ResolvedShadow {
    style: "none" | "soft" | "hard"
    x: number
    y: number
    color: string
    css: string
}

/** One surface's resolved tokens (every key concrete; px numbers for sizes). */
export interface SurfaceTokens {
    ground: string
    /** The card/panel colour. */
    surface: string
    ink: string
    inkMuted: string
    accent: string
    accentHover: string
    accentInk: string
    /** The accent ink the theme asked for, when it set one (null otherwise). */
    accentInkRequested: string | null
    accentInkContrast: number
    displayFont: string
    bodyFont: string
    outline: number
    outlineColor: string
    hairline: string
    shadow: ResolvedShadow
    radius: { sm: number; md: number; lg: number; control: number }
}

interface ThemeLike {
    direction?: RepobotDirectionTokens | null
    surfaces?: RepobotSurfaceOverrides | null
    palette?: {
        background?: string
        surface?: string
        textPrimary?: string
        textSecondary?: string
        accentText?: string
    } | null
    brand?: { primary?: string; primaryDark?: string } | null
    fontFamily?: string
    displayFontFamily?: string
}

export const SURFACES: readonly ThemeSurface[]
export const ACCENT_INK_MIN_CONTRAST: number
export function isHex(value: unknown): value is string
export function mix(color: string, target: string, amount: number): string
export function luminance(hex: string): number
export function contrastRatio(a: string, b: string): number
export function pickAccentInk(accent: string, preferred?: string, candidates?: string[]): string
export function fontStack(value: unknown): string | undefined
export function resolveRadius(value: unknown): { sm: number; md: number; lg: number; control: number }
export function resolveShadow(value: unknown, fallbackColor: string): ResolvedShadow
export function calmVariant(tokens: SurfaceTokens): SurfaceTokens
export function hasDirection(theme: ThemeLike | null | undefined): boolean
export function resolveDirection(theme: ThemeLike | null | undefined): SurfaceTokens | null
export function resolveSurfaceTokens(
    theme: ThemeLike | null | undefined,
    surface: ThemeSurface,
): SurfaceTokens | null
export function surfaceCustomProperties(tokens: SurfaceTokens | null | undefined): Record<string, string>
export function directionFromTokens(
    tokens: Record<string, unknown> | null | undefined,
    id?: string,
): RepobotDirectionTokens
