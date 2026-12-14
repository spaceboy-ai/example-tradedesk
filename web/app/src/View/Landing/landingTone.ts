import type { LandingSection } from "@ui"

/**
 * A section's tone: which of the page preset's two appearances the section
 * renders on. `dark` sets the section as a band on the preset's authored
 * dark palette (its ground, ink, lines and the brand's dark accent) on a
 * light page; `light` is the inverse on a dark page. Absent, the section
 * wears the page's own appearance. Every color comes from the preset's
 * other mode, so the band keeps the contrast that mode was authored to —
 * no per-section colors exist to get wrong.
 *
 * Tone rides on the section object beside `type`/`variant` (code configs
 * set it through `toned`; the landing document's section entries through
 * `tone`), so every section type takes it without a per-type field.
 */
export type LandingTone = "dark" | "light"

export const LANDING_TONES: readonly LandingTone[] = ["dark", "light"]

export function isLandingTone(value: unknown): value is LandingTone {
    return typeof value === "string" && (LANDING_TONES as readonly string[]).includes(value)
}

/** The section with its tone set (`undefined` clears it). */
export function toned<S extends LandingSection>(section: S, tone: LandingTone | undefined): S {
    const { tone: _previous, ...rest } = section as S & { tone?: LandingTone }
    return (tone === undefined ? rest : { ...rest, tone }) as S
}

/** The tone a section declares, if any. */
export function sectionTone(section: LandingSection): LandingTone | undefined {
    const tone = (section as { tone?: unknown }).tone
    return isLandingTone(tone) ? tone : undefined
}
