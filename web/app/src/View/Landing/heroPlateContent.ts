import type { LandingSection, MarketingCallout, MarketingMedia } from "@ui"

/**
 * A hero's plate: an annotated photograph set beside the headline — the
 * drawing a supplier or contractor hands over, not a mood picture. The
 * image carries numbered callouts (a point, a leader and a tag each; `x`/`y`
 * are percentages of the image from its top-left, as on the `annotated`
 * content split) and a ruled title block under it. `facts` are short ruled
 * label/value rows set under the hero's asks, in the copy column.
 *
 * Rides on a `statement` or `centered-stack` hero's content as `plate`
 * (set with `withHeroPlate`); the copy keeps the left column and the plate
 * takes the right, stacking under the copy on narrow screens. Other hero
 * variants already own the space beside their copy and ignore it.
 */
export interface LandingHeroPlateCell {
    label: string
    value: string
    /** Sets the value in the accent ink (a live status). */
    accent?: boolean
}

export interface LandingHeroPlate {
    media: Extract<MarketingMedia, { kind: "image" }>
    callouts: MarketingCallout[]
    sheet?: LandingHeroPlateCell[]
    facts?: { label: string; value: string }[]
}

export const HERO_PLATE_VARIANTS: readonly string[] = ["statement", "centered-stack"]

type HeroSection = Extract<LandingSection, { type: "hero" }>

/** The hero with `plate` on its content. */
export function withHeroPlate(section: HeroSection, plate: LandingHeroPlate): HeroSection {
    return { ...section, content: { ...section.content, plate } as HeroSection["content"] }
}

/** The plate a hero section renders beside its copy, if any. */
export function heroPlate(section: HeroSection): LandingHeroPlate | undefined {
    if (section.variant !== undefined && !HERO_PLATE_VARIANTS.includes(section.variant)) return undefined
    const plate = (section.content as { plate?: LandingHeroPlate }).plate
    return plate?.media?.kind === "image" ? plate : undefined
}

/** The hero's content without the plate, for MarketingHero itself. */
export function withoutHeroPlate(content: HeroSection["content"]): HeroSection["content"] {
    const { plate: _plate, ...rest } = content as HeroSection["content"] & { plate?: unknown }
    return rest
}
