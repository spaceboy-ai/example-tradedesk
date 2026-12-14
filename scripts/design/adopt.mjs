#!/usr/bin/env node
// npm run design:adopt [-- --direction <id>] [--root DIR]
//
// Takes the chosen direction (design/choice.json, or --direction) into the
// build: copies its mockups and direction.json into design/spec/, writes
// design/spec/tokens.json, and stamps repobot.theme.json from the tokens
// (accent, ground, ink and any other named colours, text face, radius,
// density, light or dark mode), and writes the `direction` block every
// starter surface reads (sign-in, console, checkout, email; schema in
// web/design-system/src/theme/direction.mjs). The unchosen directions stay
// where they are.
// Nothing here decides how anything looks: every value comes from the
// direction the agent drew.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { directionFromTokens, fontStack } from "../../web/design-system/src/theme/direction.mjs"
import { isEntrypoint } from "../lib/is-entry.mjs"
import {
    designPaths,
    failExit,
    log,
    parseArgs,
    parseColour,
    readJson,
    toLab,
    writeJson,
} from "./lib/common.mjs"

const FONT_PRESET_KEYS = new Set(["system", "serif", "rounded", "mono", "inter", "manrope"])

// Optional token names a direction may use, mapped onto the theme palette.
const PALETTE_FROM_TOKENS = {
    ground: "background",
    surface: "surface",
    ink: "textPrimary",
    muted: "textSecondary",
    grey: "textSecondary",
    hairline: "border",
    border: "border",
}

export function radiusPreset(radius) {
    if (typeof radius === "string" && ["sharp", "soft", "round"].includes(radius)) return radius
    if (typeof radius !== "number") return undefined
    if (radius <= 5) return "sharp"
    if (radius <= 12) return "soft"
    return "round"
}

export function fontFamilyValue(name) {
    if (typeof name !== "string" || name.trim() === "") return undefined
    const key = name.trim().toLowerCase()
    if (FONT_PRESET_KEYS.has(key)) return key
    return `'${name.trim()}', system-ui, -apple-system, 'Segoe UI', sans-serif`
}

/**
 * The theme document with the direction's tokens stamped in; other keys are
 * kept (a project's own `surfaces` overrides survive a re-adopt).
 */
export function themeFromTokens(theme, tokens, id) {
    const next = { ...theme }
    next.brand = {
        ...(theme.brand ?? {}),
        primary: tokens.accent,
        primaryDark: tokens.accentDark ?? tokens.accent,
    }
    const palette = { ...(theme.palette ?? {}) }
    for (const [token, key] of Object.entries(PALETTE_FROM_TOKENS)) {
        if (typeof tokens[token] === "string" && parseColour(tokens[token])) {
            palette[key] = tokens[token]
            palette[`${key}Dark`] = tokens[`${token}Dark`] ?? tokens[token]
        }
    }
    if (Object.keys(palette).length > 0) next.palette = palette
    const font = fontFamilyValue(tokens.body ?? tokens.bodyFont ?? tokens.text)
    if (font) next.fontFamily = font
    const display = tokens.displayFont ?? tokens.display
    if (typeof display === "string" && fontStack(display)) next.displayFontFamily = fontStack(display)
    const direction = directionFromTokens(tokens, id)
    if (direction.accentInk && (tokens.accentInk || tokens.onAccent)) {
        next.palette = {
            ...(next.palette ?? {}),
            accentText: direction.accentInk,
            accentTextDark: direction.accentInk,
        }
    }
    next.direction = direction
    const radius = radiusPreset(tokens.radius)
    if (radius) next.radius = radius
    if (["compact", "comfortable", "spacious"].includes(tokens.density)) next.density = tokens.density
    const ground = parseColour(tokens.ground)
    if (ground) next.mode = toLab(ground).L < 50 ? "dark" : "light"
    return next
}

/**
 * design/directions/<id>/ is one level deeper than design/spec/, so a
 * mockup's relative URLs (../../fonts/x.woff2, ./mark.svg) are rewritten to
 * point at the same files from the new folder.
 */
export function rebaseRelativeUrls(html, fromDir, toDir) {
    const rebase = (url) => {
        if (/^([a-z][a-z0-9+.-]*:|\/|#|\{)/i.test(url) || url.trim() === "") return url
        const [file, rest = ""] = url.split(/(?=[?#])/)
        const target = path.resolve(fromDir, file)
        const relative = path.relative(toDir, target).split(path.sep).join("/")
        return `${relative.startsWith(".") ? relative : `./${relative}`}${rest}`
    }
    return html
        .replace(
            /\b(src|href|poster)=(["'])([^"']*)\2/gi,
            (_, attr, quote, url) => `${attr}=${quote}${rebase(url)}${quote}`,
        )
        .replace(/url\((["']?)([^"')]+)\1\)/gi, (_, quote, url) => `url(${quote}${rebase(url)}${quote})`)
}

export function adopt(root, { direction } = {}) {
    const paths = designPaths(root)
    const choice = readJson(paths.choice, null)
    const id = direction ?? choice?.chosen
    if (!id)
        throw new Error("no chosen direction: run npm run design:choose first (or pass --direction <id>)")
    const source = path.join(paths.directions, id)
    const directionFile = path.join(source, "direction.json")
    if (!existsSync(directionFile)) throw new Error(`design/directions/${id}/direction.json does not exist`)
    const chosen = readJson(directionFile)
    if (!chosen.tokens?.accent) throw new Error(`design/directions/${id}/direction.json has no tokens.accent`)
    mkdirSync(paths.spec, { recursive: true })
    const copied = []
    for (const file of readdirSync(source)) {
        if (file.endsWith(".html")) {
            const html = readFileSync(path.join(source, file), "utf8")
            writeFileSync(path.join(paths.spec, file), rebaseRelativeUrls(html, source, paths.spec))
            copied.push(file)
        } else if (file === "direction.json") {
            copyFileSync(path.join(source, file), path.join(paths.spec, file))
            copied.push(file)
        }
    }
    const tokens = {
        direction: id,
        name: chosen.name,
        character: chosen.character ?? null,
        archetype: chosen.archetype ?? null,
        ...chosen.tokens,
    }
    writeJson(paths.tokens, tokens)
    const theme = themeFromTokens(readJson(paths.theme, {}), chosen.tokens, id)
    writeJson(paths.theme, theme)
    return { id, copied, tokens, theme }
}

if (isEntrypoint(import.meta.url)) {
    const options = parseArgs(process.argv.slice(2))
    const root = path.resolve(options.root ?? process.cwd())
    try {
        const result = adopt(root, { direction: options.direction })
        log(
            `adopted ${result.tokens.name ?? result.id}: copied ${result.copied.length} files into design/spec/, wrote design/spec/tokens.json and repobot.theme.json.`,
        )
        log(
            "Next: mock every remaining screen in design/spec/<screen-id>.html, run npm run brand:generate, then build to match.",
        )
    } catch (error) {
        failExit(error instanceof Error ? error.message : String(error))
    }
}
