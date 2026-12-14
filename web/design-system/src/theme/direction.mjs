// The design direction's tokens, resolved for each surface the starter owns.
//
// `repobot.theme.json` may carry two optional blocks (docs/design-system.md,
// "Direction tokens"):
//
//   "direction": {            the chosen design direction, written by
//     "id": "playroom",       design:choose / design:adopt from
//     "ground": "#ffd23f",    design/directions/<id>/direction.json
//     "surface": "#ffffff",
//     "ink": "#1b1446",
//     "inkMuted": "#3d3566",
//     "accent": "#ff5b35",
//     "accentInk": "#1b1446",           text on the accent; contrast-checked
//     "displayFont": "'Bricolage Grotesque', system-ui, sans-serif",
//     "bodyFont": "'Nunito', system-ui, sans-serif",
//     "outline": 3,                     px; 0 = no outline
//     "outlineColor": "#1b1446",        defaults to ink
//     "shadow": { "style": "hard", "x": 6, "y": 6, "color": "#1b1446" },
//                                       or "none" | "soft" | "hard"
//     "radius": { "sm": 8, "md": 16, "lg": 28, "control": 999 }
//                                       px, or one number (md)
//   },
//   "surfaces": {             per-surface overrides, any key above, plus
//     "auth": {},             console.palette: "calm" (default) | "direction"
//     "console": { "palette": "calm" },
//     "checkout": {},
//     "email": {}
//   }
//
// Without either block every surface renders exactly as before: the
// resolver returns null and the components add nothing.
//
// Pure and dependency-free on purpose: the design system (TypeScript, via
// direction.d.mts), the design scripts and the email generator (Node) all
// import this one file.

export const SURFACES = ["auth", "console", "checkout", "email"]

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/** Font preset keys the theme already understands (themeConfig.ts FONT_PRESETS). */
const SYSTEM_STACK =
    "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
const MONO_STACK = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace"
const FONT_PRESETS = {
    system: SYSTEM_STACK,
    serif: "ui-serif, Georgia, Cambria, 'Times New Roman', Times, serif",
    rounded: `ui-rounded, 'SF Pro Rounded', ${SYSTEM_STACK}`,
    mono: MONO_STACK,
    inter: `'Inter', ${SYSTEM_STACK}`,
    manrope: `'Manrope', ${SYSTEM_STACK}`,
    "source-serif": "'Source Serif 4', ui-serif, Georgia, Cambria, 'Times New Roman', Times, serif",
    "space-grotesk": `'Space Grotesk', ${SYSTEM_STACK}`,
    "plex-mono": `'IBM Plex Mono', ${MONO_STACK}`,
}

/** The starter's own values, used only to fill a key a direction leaves out. */
const FALLBACK = {
    ground: "#f6f7f9",
    surface: "#ffffff",
    ink: "#12161f",
    inkMuted: "#576074",
    accent: "#1f6feb",
    bodyFont: SYSTEM_STACK,
}

export function isHex(value) {
    return typeof value === "string" && HEX.test(value.trim())
}

function normalizeHex(value) {
    const hex = value.trim().toLowerCase()
    return hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex
}

function rgb(hex) {
    const h = normalizeHex(hex)
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
}

/** Blend `color` toward `target` by `amount` (0..1); both hex. */
export function mix(color, target, amount) {
    const from = rgb(color)
    const to = rgb(target)
    return `#${from
        .map((channel, index) =>
            Math.round(channel + (to[index] - channel) * amount)
                .toString(16)
                .padStart(2, "0"),
        )
        .join("")}`
}

export function luminance(hex) {
    const [r, g, b] = rgb(hex).map((channel) => {
        const s = channel / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio between two hex colours (1..21). */
export function contrastRatio(a, b) {
    const la = luminance(a)
    const lb = luminance(b)
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** The minimum contrast for text on the accent (a button label: normal text). */
export const ACCENT_INK_MIN_CONTRAST = 4.5

/**
 * Text on the accent: the given ink when it reads (>= 4.5:1), else the best
 * of the direction's ink, its surface, white and near-black.
 */
export function pickAccentInk(accent, preferred, candidates = []) {
    if (isHex(preferred) && contrastRatio(accent, preferred) >= ACCENT_INK_MIN_CONTRAST) {
        return normalizeHex(preferred)
    }
    const pool = [...candidates.filter(isHex).map(normalizeHex), "#ffffff", "#111111"]
    return pool.reduce((best, candidate) =>
        contrastRatio(accent, candidate) > contrastRatio(accent, best) ? candidate : best,
    )
}

/** A font value: a preset key ("serif", "inter", ...) or a CSS font-family stack. */
export function fontStack(value) {
    if (typeof value !== "string" || value.trim() === "") return undefined
    const key = value.trim()
    if (FONT_PRESETS[key.toLowerCase()]) return FONT_PRESETS[key.toLowerCase()]
    if (/[,'"]/.test(key)) return key
    return `'${key}', ${SYSTEM_STACK}`
}

function number(value, min, max) {
    return typeof value === "number" && Number.isFinite(value)
        ? Math.min(max, Math.max(min, value))
        : undefined
}

export function resolveRadius(value) {
    if (typeof value === "number") {
        const md = number(value, 0, 999)
        return { sm: Math.round(md / 2), md, lg: Math.round(md * 1.5), control: md }
    }
    if (value && typeof value === "object") {
        const md = number(value.md, 0, 999) ?? number(value.lg, 0, 999) ?? number(value.sm, 0, 999) ?? 10
        return {
            sm: number(value.sm, 0, 999) ?? Math.round(md / 2),
            md,
            lg: number(value.lg, 0, 999) ?? Math.round(md * 1.5),
            control: number(value.control, 0, 999) ?? md,
        }
    }
    return { sm: 6, md: 10, lg: 14, control: 10 }
}

/** The shadow as { style, x, y, color, css }. */
export function resolveShadow(value, fallbackColor) {
    const spec =
        typeof value === "string" ? { style: value } : value && typeof value === "object" ? value : {}
    const style = ["none", "soft", "hard"].includes(spec.style) ? spec.style : "none"
    const color = isHex(spec.color) ? normalizeHex(spec.color) : fallbackColor
    if (style === "none") return { style, x: 0, y: 0, color, css: "none" }
    if (style === "soft") {
        const alpha = Math.round(0.16 * 255)
            .toString(16)
            .padStart(2, "0")
        return { style, x: 0, y: 8, color, css: `0 1px 2px ${color}${alpha}, 0 8px 24px ${color}${alpha}` }
    }
    const x = number(spec.x, -64, 64) ?? 4
    const y = number(spec.y, -64, 64) ?? 4
    return { style, x, y, color, css: `${x}px ${y}px 0 ${color}` }
}

function pickKeys(source) {
    const out = {}
    if (!source || typeof source !== "object") return out
    for (const key of [
        "ground",
        "surface",
        "ink",
        "inkMuted",
        "accent",
        "accentInk",
        "displayFont",
        "bodyFont",
        "outline",
        "outlineColor",
        "shadow",
        "radius",
    ]) {
        if (source[key] !== undefined && source[key] !== null) out[key] = source[key]
    }
    return out
}

/** The theme's own values, used where a direction leaves a key out. */
function themeDefaults(theme) {
    const palette = theme?.palette ?? {}
    return {
        ground: isHex(palette.background) ? palette.background : FALLBACK.ground,
        surface: isHex(palette.surface) ? palette.surface : FALLBACK.surface,
        ink: isHex(palette.textPrimary) ? palette.textPrimary : FALLBACK.ink,
        inkMuted: isHex(palette.textSecondary) ? palette.textSecondary : FALLBACK.inkMuted,
        accent: isHex(theme?.brand?.primary) ? theme.brand.primary : FALLBACK.accent,
        accentInk: isHex(palette.accentText) ? palette.accentText : undefined,
        displayFont: theme?.displayFontFamily,
        bodyFont: theme?.fontFamily,
    }
}

function complete(raw, theme) {
    const base = themeDefaults(theme)
    const pick = (key) => (isHex(raw[key]) ? normalizeHex(raw[key]) : normalizeHex(base[key]))
    const ground = pick("ground")
    const surface = pick("surface")
    const ink = pick("ink")
    const inkMuted = isHex(raw.inkMuted)
        ? normalizeHex(raw.inkMuted)
        : isHex(raw.ink)
          ? mix(ink, surface, 0.3)
          : pick("inkMuted")
    const accent = pick("accent")
    const requestedAccentInk = isHex(raw.accentInk) ? raw.accentInk : base.accentInk
    const accentInk = pickAccentInk(accent, requestedAccentInk, [ink, surface])
    const bodyFont = fontStack(raw.bodyFont) ?? fontStack(base.bodyFont) ?? FALLBACK.bodyFont
    const displayFont = fontStack(raw.displayFont) ?? fontStack(base.displayFont) ?? bodyFont
    const outline = number(raw.outline, 0, 12) ?? 1
    const outlineColor = isHex(raw.outlineColor)
        ? normalizeHex(raw.outlineColor)
        : raw.outline !== undefined
          ? ink
          : mix(ink, surface, 0.82)
    const shadow = resolveShadow(raw.shadow ?? "soft", outlineColor)
    const radius = resolveRadius(raw.radius)
    return {
        ground,
        surface,
        ink,
        inkMuted,
        accent,
        accentHover: mix(accent, luminance(accent) > 0.4 ? "#000000" : "#ffffff", 0.12),
        accentInk,
        accentInkRequested: isHex(requestedAccentInk) ? normalizeHex(requestedAccentInk) : null,
        accentInkContrast: Math.round(contrastRatio(accent, accentInk) * 100) / 100,
        displayFont,
        bodyFont,
        outline,
        outlineColor,
        hairline: mix(ink, surface, 0.82),
        shadow,
        radius,
    }
}

/**
 * The calm variant the console uses by default: the direction's colours and
 * fonts at working density. The ground becomes a tint of the direction's
 * ground on the surface, outlines become hairlines, offsets shrink to 2px and
 * corners stop at 16px. `surfaces.console.palette: "direction"` turns it off.
 */
export function calmVariant(tokens) {
    const shadow =
        tokens.shadow.style === "hard"
            ? resolveShadow(
                  {
                      style: "hard",
                      x: Math.sign(tokens.shadow.x) * Math.min(2, Math.abs(tokens.shadow.x)),
                      y: Math.sign(tokens.shadow.y) * Math.min(2, Math.abs(tokens.shadow.y)),
                      color: tokens.shadow.color,
                  },
                  tokens.outlineColor,
              )
            : tokens.shadow
    return {
        ...tokens,
        ground: mix(tokens.ground, tokens.surface, 0.8),
        outline: tokens.outline > 0 ? 1 : 0,
        outlineColor: tokens.outline > 1 ? tokens.hairline : tokens.outlineColor,
        shadow,
        radius: {
            sm: Math.min(tokens.radius.sm, 8),
            md: Math.min(tokens.radius.md, 12),
            lg: Math.min(tokens.radius.lg, 16),
            control: Math.min(tokens.radius.control, 12),
        },
    }
}

/** True when the theme declares a direction or any per-surface override. */
export function hasDirection(theme) {
    if (!theme || typeof theme !== "object") return false
    if (theme.direction && typeof theme.direction === "object") return true
    return SURFACES.some(
        (surface) => theme.surfaces?.[surface] && typeof theme.surfaces[surface] === "object",
    )
}

/** The direction's tokens with no surface override applied, or null. */
export function resolveDirection(theme) {
    if (!hasDirection(theme)) return null
    return complete(pickKeys(theme.direction), theme)
}

/**
 * The tokens one surface paints with: the direction, then that surface's
 * overrides; the console takes the calm variant unless
 * `surfaces.console.palette` is "direction". Null when the theme declares
 * neither (the surface renders as it always has).
 */
export function resolveSurfaceTokens(theme, surface) {
    if (!SURFACES.includes(surface)) throw new Error(`unknown surface "${surface}"`)
    if (!hasDirection(theme)) return null
    const override = theme.surfaces?.[surface] ?? {}
    const direction = pickKeys(theme.direction)
    if (surface === "console" && override.palette !== "direction") {
        const calm = calmVariant(complete(direction, theme))
        const own = pickKeys(override)
        if (Object.keys(own).length === 0) return calm
        // Explicit console keys win over the calm derivation.
        const merged = complete({ ...direction, ...own }, theme)
        const result = { ...calm }
        for (const key of Object.keys(own)) {
            if (key === "accentInk" || key === "accent") {
                result.accent = merged.accent
                result.accentHover = merged.accentHover
                result.accentInk = merged.accentInk
                result.accentInkRequested = merged.accentInkRequested
                result.accentInkContrast = merged.accentInkContrast
            } else result[key] = merged[key]
        }
        return result
    }
    return complete({ ...direction, ...pickKeys(override) }, theme)
}

/**
 * The surface's tokens as CSS custom properties (`--sb-*`), the names the
 * kernel's own surface styles and an app's CSS read (docs/design-system.md).
 */
export function surfaceCustomProperties(tokens) {
    if (!tokens) return {}
    return {
        "--sb-ground": tokens.ground,
        "--sb-surface": tokens.surface,
        "--sb-ink": tokens.ink,
        "--sb-ink-muted": tokens.inkMuted,
        "--sb-accent": tokens.accent,
        "--sb-accent-hover": tokens.accentHover,
        "--sb-accent-ink": tokens.accentInk,
        "--sb-display-font": tokens.displayFont,
        "--sb-body-font": tokens.bodyFont,
        "--sb-outline-width": `${tokens.outline}px`,
        "--sb-outline-color": tokens.outlineColor,
        "--sb-outline": tokens.outline > 0 ? `${tokens.outline}px solid ${tokens.outlineColor}` : "none",
        "--sb-hairline": tokens.hairline,
        "--sb-shadow": tokens.shadow.css,
        "--sb-radius-sm": `${tokens.radius.sm}px`,
        "--sb-radius-md": `${tokens.radius.md}px`,
        "--sb-radius-lg": `${tokens.radius.lg}px`,
        "--sb-radius-control": `${tokens.radius.control}px`,
    }
}

/**
 * The `direction` block design:adopt writes from a direction's tokens
 * (design/directions/<id>/direction.json `tokens`). Names a direction may
 * use: ground, surface, ink, muted|inkMuted|grey, accent, accentInk|onAccent,
 * display, text|body, outline, outlineColor, shadow (+ shadowX/shadowY/
 * shadowColor), radius (+ radiusSm/radiusLg/radiusControl).
 */
export function directionFromTokens(tokens, id) {
    const t = tokens ?? {}
    const out = {}
    if (id) out.id = id
    const colour = (key, ...names) => {
        for (const name of names) if (isHex(t[name])) return (out[key] = normalizeHex(t[name]))
        return undefined
    }
    colour("ground", "ground", "background")
    colour("surface", "surface", "card", "paper")
    colour("ink", "ink")
    colour("inkMuted", "inkMuted", "muted", "grey", "gray")
    colour("accent", "accent")
    colour("outlineColor", "outlineColor", "outlineColour")
    const display = t.displayFont ?? t.display
    const body = t.bodyFont ?? t.body ?? (typeof t.text === "string" && !isHex(t.text) ? t.text : undefined)
    if (fontStack(display)) out.displayFont = fontStack(display)
    if (fontStack(body)) out.bodyFont = fontStack(body)
    if (typeof t.outline === "number") out.outline = t.outline
    if (typeof t.shadow === "string" || (t.shadow && typeof t.shadow === "object")) {
        const spec = typeof t.shadow === "string" ? { style: t.shadow } : { ...t.shadow }
        if (typeof t.shadowX === "number") spec.x = t.shadowX
        if (typeof t.shadowY === "number") spec.y = t.shadowY
        if (isHex(t.shadowColor)) spec.color = t.shadowColor
        if (["none", "soft", "hard"].includes(spec.style)) {
            const shadow = { style: spec.style }
            if (spec.style === "hard") {
                shadow.x = typeof spec.x === "number" ? spec.x : 4
                shadow.y = typeof spec.y === "number" ? spec.y : 4
            }
            if (isHex(spec.color)) shadow.color = normalizeHex(spec.color)
            out.shadow = shadow
        }
    }
    if (typeof t.radius === "number" || typeof t.radiusSm === "number" || typeof t.radiusLg === "number") {
        const md = typeof t.radius === "number" ? t.radius : undefined
        const radius = resolveRadius({ md, sm: t.radiusSm, lg: t.radiusLg, control: t.radiusControl })
        out.radius = radius
    } else if (t.radius && typeof t.radius === "object") {
        out.radius = resolveRadius(t.radius)
    }
    if (isHex(out.accent)) {
        const preferred = isHex(t.accentInk) ? t.accentInk : isHex(t.onAccent) ? t.onAccent : undefined
        out.accentInk = pickAccentInk(out.accent, preferred, [out.ink, out.surface].filter(isHex))
    }
    return out
}
