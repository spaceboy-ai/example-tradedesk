import type React from "react"
import { useSurfaceProps } from "../theme/surfaceTokens"

/**
 * The props every console root spreads (the shell, a scope, a portaled
 * menu or dialog, the docs and site pages): the console surface's direction
 * tokens (`repobot.theme.json` → `direction`, `surfaces.console`) as inline
 * custom properties plus `data-direction="console"`, so the kit's colours,
 * fonts, radius, outline and shadow follow the chosen direction.
 *
 * With no direction in the theme it returns an empty style and no
 * attribute: the console renders exactly as it always has.
 */
export function useConsoleSurface(style?: React.CSSProperties): {
    style: React.CSSProperties | undefined
    "data-direction"?: string
} {
    const surface = useSurfaceProps("console")
    if (surface.tokens === null) return { style }
    return {
        style: style === undefined ? surface.style : { ...surface.style, ...style },
        "data-direction": surface["data-direction"],
    }
}
