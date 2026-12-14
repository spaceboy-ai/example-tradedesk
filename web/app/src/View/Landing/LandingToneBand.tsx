import {
    ensureMarketingPresetSheet,
    marketingPresetDefinitions,
    marketingPresetModeClasses,
    useResolvedUiMode,
    type MarketingPresetName,
} from "@ui"
import React from "react"
import type { LandingTone } from "./landingTone"
import * as styles from "./LandingToneBand.styles.css"

/**
 * Where a band sits: a `section` (the section rhythm around it), a `bar`
 * (flush chrome, the utility bar), the `nav` (flush and sticky), or the
 * `footer` (flush, its ground running on to the page's foot).
 */
export type LandingBandPlacement = "section" | "bar" | "nav" | "footer"

const PLACEMENT_CLASS: Record<LandingBandPlacement, string> = {
    section: styles.section,
    bar: "",
    nav: styles.sticky,
    footer: styles.foot,
}

/**
 * Renders `children` on the page preset's `tone` appearance: the preset's
 * baked theme class for that mode (brand overlay included), plus the
 * register's spot inks for it, which MarketingPage otherwise sets only for
 * the page's own mode. A tone matching the page's appearance is a no-op.
 */
export function LandingToneBand({
    preset,
    tone,
    placement = "section",
    children,
}: {
    preset: MarketingPresetName
    tone: LandingTone | undefined
    placement?: LandingBandPlacement
    children: React.ReactNode
}): React.ReactElement {
    const mode = useResolvedUiMode()
    if (tone === undefined || tone === mode) return <>{children}</>
    ensureMarketingPresetSheet(preset, tone)
    const spot = marketingPresetDefinitions[preset].modes[tone].spot
    const spotVars =
        spot !== undefined ? { "--marketing-spot-1": spot[0], "--marketing-spot-2": spot[1] } : undefined
    return (
        <div
            className={`${marketingPresetModeClasses[preset][tone]} ${styles.band} ${PLACEMENT_CLASS[placement]}`}
            data-marketing-tone={tone}
            style={spotVars as React.CSSProperties | undefined}
        >
            {children}
        </div>
    )
}
