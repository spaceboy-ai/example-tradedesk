/**
 * On-demand Google Fonts. The families below are served by Google (not
 * self-hosted in web/app/src/fonts.css); a page that sets one of them asks
 * for it with `ensureGoogleFonts(...)` and only then is its stylesheet
 * requested. index.html used to link every family any register or template
 * might use — six render-blocking stylesheets on every page of every app,
 * for faces the page never drew.
 *
 * Each family's axis spec is the css2 API's `family=` value. Stylesheets go
 * in with `display=swap`, so text paints at once in the fallback stack and
 * swaps when the face arrives. Surfaces that wear the design direction
 * (sign-in, console, checkout) request its faces through `useSurfaceProps`.
 */

export const GOOGLE_FONT_FAMILIES: Readonly<Record<string, string>> = {
    "Luckiest Guy": "Luckiest+Guy",
    "Kaushan Script": "Kaushan+Script",
    Barlow: "Barlow:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400;1,500",
    Unbounded: "Unbounded:wght@500..900",
    "Bagel Fat One": "Bagel+Fat+One",
    Sacramento: "Sacramento",
    "Barlow Condensed": "Barlow+Condensed:ital,wght@0,500;0,600;0,700;0,800;0,900;1,700",
    "Inter Tight": "Inter+Tight:wght@500..900",
    Archivo: "Archivo:ital,wdth,wght@0,62..125,400..900;1,62..125,400..900",
    "Bodoni Moda": "Bodoni+Moda:ital,opsz,wght@0,6..96,400..900;1,6..96,400..900",
    Jost: "Jost:wght@300..600",
    "Josefin Sans": "Josefin+Sans:wght@300..700",
    "Great Vibes": "Great+Vibes",
    Caprasimo: "Caprasimo",
    Newsreader: "Newsreader:ital,opsz,wght@0,6..72,400..700;1,6..72,400..600",
    Cormorant: "Cormorant:ital,wght@0,400..700;1,400..700",
    "EB Garamond": "EB+Garamond:ital,wght@0,400..700;1,400..600",
    Modak: "Modak",
    Outfit: "Outfit:wght@400..800",
    Yellowtail: "Yellowtail",
    Sora: "Sora:wght@400;500;600",
    "IBM Plex Mono": "IBM+Plex+Mono:wght@500;600;700",
    VT323: "VT323",
    Nunito: "Nunito:wght@600;700;800",
    "Press Start 2P": "Press+Start+2P",
    Fraunces: "Fraunces:ital,opsz,wght@0,9..144,100..900;1,9..144,100..900",
}

const GOOGLE_FONTS_CSS = "https://fonts.googleapis.com/css2"

/** The css2 URL for a set of catalog families (sorted, so equal sets share one URL). */
export function googleFontsHref(families: Iterable<string>): string | undefined {
    const specs = [...new Set(families)]
        .filter((family) => GOOGLE_FONT_FAMILIES[family] !== undefined)
        .sort()
        .map((family) => `family=${GOOGLE_FONT_FAMILIES[family]}`)
    return specs.length === 0 ? undefined : `${GOOGLE_FONTS_CSS}?${specs.join("&")}&display=swap`
}

/**
 * The catalog families a CSS font-family stack names, e.g.
 * `'Bodoni Moda', Didot, serif` → ["Bodoni Moda"]. `var(--x, Sora, ...)`
 * fallbacks count too.
 */
export function googleFamiliesInStack(stack: string | undefined | null): string[] {
    if (!stack) return []
    const found: string[] = []
    for (const raw of stack.replace(/var\(\s*--[\w-]+\s*,/g, ",").split(",")) {
        const family = raw
            .trim()
            .replace(/\)+$/, "")
            .trim()
            .replace(/^['"]|['"]$/g, "")
        if (GOOGLE_FONT_FAMILIES[family] !== undefined && !found.includes(family)) found.push(family)
    }
    return found
}

const requested = new Set<string>()

/** Families already linked by the document (the build's preload, a previous call). */
function linkedFamilies(): Set<string> {
    const linked = new Set<string>()
    if (typeof document === "undefined") return linked
    for (const link of Array.from(document.querySelectorAll<HTMLLinkElement>("link[data-google-fonts]"))) {
        for (const family of (link.dataset.googleFonts ?? "").split("|")) {
            if (family) linked.add(family)
        }
    }
    return linked
}

/**
 * Links the stylesheet for whichever of these families (or font stacks) the
 * document has not asked for yet. Idempotent and cheap; safe to call during
 * render (it only appends one <link> per new set).
 */
export function ensureGoogleFonts(familiesOrStacks: Iterable<string | undefined | null>): void {
    if (typeof document === "undefined") return
    const wanted = new Set<string>()
    for (const entry of familiesOrStacks) {
        for (const family of googleFamiliesInStack(entry)) wanted.add(family)
    }
    if (wanted.size === 0) return
    const linked = linkedFamilies()
    const missing = [...wanted].filter((family) => !requested.has(family) && !linked.has(family))
    if (missing.length === 0) return
    const href = googleFontsHref(missing)
    if (!href) return
    for (const family of missing) requested.add(family)
    const link = document.createElement("link")
    link.rel = "stylesheet"
    link.href = href
    link.dataset.googleFonts = missing.sort().join("|")
    document.head.appendChild(link)
}
