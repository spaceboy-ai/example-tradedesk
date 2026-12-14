// One brand source: the mark, wordmark, app icon, favicons, social card and
// email mark, all rendered from one spec in repobot.theme.json (`brand.kit`)
// and the design direction's tokens (`direction`), in a real browser so the
// wordmark is set in the direction's own display font.
//
//   "brand": {
//     "primary": "#ff5b35",
//     "kit": {
//       "name": "Wishreel",                  default: marketing.siteName
//       "mark": "design/brand/mark.svg",     an SVG file; default: a lettermark
//                                            (the initial in the accent ink on
//                                            the accent, the direction's radius)
//       "wordmark": "design/brand/wordmark.svg",  optional: your own wordmark
//                                            (default: mark + name in the font)
//       "font": "display",                   "display" | "body" | a CSS stack
//       "ink": "#1b1446",                    wordmark text (default: direction ink)
//       "tile": "#ffd23f",                   icon/social ground (default: ground)
//       "social": "design/brand/social.html" optional: your own 1200x630 card;
//                                            {{name}} and {{mark}} are filled in
//     }
//   }
//
// Every file is written with a content hash in its name
// (`logo-mark-1a2b3c4d.png`), so a changed logo is a new URL and no cache
// can keep showing the old one (friction 106); repobot.project.json
// `marketing.brand` and `email.mark` are stamped with the new paths, and the
// previous generation's files are removed. Favicons keep the fixed names
// browsers ask for (/favicon.ico, /favicon-32x32.png, /apple-touch-icon.png).

import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs"
import path from "node:path"
import { fontStack, resolveDirection } from "../../web/design-system/src/theme/direction.mjs"

/**
 * The starter's neutral placeholder: what a project shows before it has a
 * brand of its own. One off-white square on a near-black tile, no letter and
 * no platform mark (a customer's app is theirs). The kernel's default
 * favicons, iOS app icon and Android adaptive icon are this placeholder,
 * written by `npm run brand:generate -- --neutral`; a project's own
 * `brand:generate` (and `scripts/lib/stamp-app-icon.py` for the native
 * slots) replaces them. One source: change the placeholder here, re-run.
 */
export const NEUTRAL_BRAND = Object.freeze({ tile: "#141412", mark: "#E9E6DC", markRatio: 1 / 3 })

/** The neutral placeholder icon as SVG, `side` px square (opaque, no alpha). */
export function neutralIconSvg(side) {
    const square = Math.round(side * NEUTRAL_BRAND.markRatio)
    const offset = Math.round((side - square) / 2)
    return (
        `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="0 0 ${side} ${side}">` +
        `<rect width="${side}" height="${side}" fill="${NEUTRAL_BRAND.tile}"/>` +
        `<rect x="${offset}" y="${offset}" width="${square}" height="${square}" fill="${NEUTRAL_BRAND.mark}"/>` +
        `</svg>`
    )
}

/** The brand files the kit writes, by manifest key. */
export const KIT_FILES = {
    logoMark: "logo-mark",
    logo: "logo",
    icon: "icon",
    social: "social",
    emailMark: "email-mark",
}

const HASHED = /^(.+)-([0-9a-f]{8})\.png$/

export function shortHash(buffer) {
    return createHash("sha256").update(buffer).digest("hex").slice(0, 8)
}

/**
 * Renames each written `<stem>.png` to `<stem>-<hash>.png`, removes earlier
 * generations of the same stem (and the unhashed name), and returns the
 * servable paths by key.
 */
export function hashBrandFiles(outDir, written) {
    const servable = {}
    for (const [key, stem] of Object.entries(written)) {
        const plain = path.join(outDir, `${stem}.png`)
        if (!existsSync(plain)) continue
        const name = `${stem}-${shortHash(readFileSync(plain))}.png`
        for (const file of readdirSync(outDir)) {
            const match = HASHED.exec(file)
            if (match && match[1] === stem && file !== name) rmSync(path.join(outDir, file))
        }
        renameSync(plain, path.join(outDir, name))
        servable[key] = `/brand/${name}`
    }
    return servable
}

/** The kit spec with every value resolved from the theme and the project. */
export function resolveKit(theme, project, root, overrides = {}) {
    const kit = theme?.brand?.kit ?? {}
    const direction = resolveDirection(theme) ?? {
        ground: theme?.palette?.background ?? "#f6f7f9",
        surface: theme?.palette?.surface ?? "#ffffff",
        ink: theme?.palette?.textPrimary ?? "#16181d",
        accent: theme?.brand?.primary,
        accentInk: null,
        displayFont:
            fontStack(theme?.displayFontFamily) ?? fontStack(theme?.fontFamily) ?? fontStack("system"),
        bodyFont: fontStack(theme?.fontFamily) ?? fontStack("system"),
        radius: { md: 12 },
    }
    const name = String(overrides.name ?? kit.name ?? project?.marketing?.siteName ?? "").trim()
    const font =
        kit.font === "body"
            ? direction.bodyFont
            : kit.font && kit.font !== "display"
              ? fontStack(kit.font)
              : direction.displayFont
    const file = (value) =>
        typeof value === "string" && value !== "" ? path.resolve(root, value) : undefined
    return {
        name,
        initial: [...name][0]?.toUpperCase() ?? "?",
        accent: overrides.color ?? direction.accent,
        accentInk:
            direction.accentInk ??
            ((overrides.color ?? direction.accent)
                ? luminanceOf(overrides.color ?? direction.accent) > 0.45
                    ? "#16181d"
                    : "#ffffff"
                : undefined),
        ink: kit.ink ?? direction.ink,
        tile: kit.tile ?? direction.ground,
        font,
        radius: Math.min(direction.radius?.md ?? 12, 999),
        mark: file(overrides.svg ?? kit.mark),
        wordmark: file(kit.wordmark),
        social: file(kit.social),
    }
}

function luminanceOf(hex) {
    const h = String(hex).replace("#", "")
    const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h
    const [r, g, b] = [0, 2, 4].map((i) => {
        const s = parseInt(full.slice(i, i + 2), 16) / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** @font-face rules for the families in `stack`, embedded from web/app/public/fonts (fonts.css). */
export function fontFaces(root, stack) {
    const css = path.join(root, "web/app/src/fonts.css")
    if (!existsSync(css)) return ""
    const families = new Set(
        String(stack)
            .split(",")
            .map((part) => part.trim().replace(/^['"]|['"]$/g, "")),
    )
    const rules = []
    for (const block of readFileSync(css, "utf8").match(/@font-face\s*{[^}]*}/g) ?? []) {
        const family = /font-family:\s*["']?([^"';]+)["']?/.exec(block)?.[1]
        const src = /url\(["']?(\/fonts\/[^"')]+)["']?\)/.exec(block)?.[1]
        if (!family || !src || !families.has(family)) continue
        const file = path.join(root, "web/app/public", src)
        if (!existsSync(file)) continue
        const data = readFileSync(file).toString("base64")
        rules.push(block.replace(/url\(["']?\/fonts\/[^"')]+["']?\)/, `url(data:font/woff2;base64,${data})`))
    }
    return rules.join("\n")
}

const escapeHtml = (value) =>
    String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])

/** The mark as inline SVG markup sized to `side` px. */
export function markSvg(spec, side) {
    if (spec.mark) {
        const svg = readFileSync(spec.mark, "utf8").replace(/<\?xml[^>]*>/, "")
        return `<div style="width:${side}px;height:${side}px;display:grid;place-items:center">${svg.replace(
            /<svg\b/,
            `<svg width="${side}" height="${side}" preserveAspectRatio="xMidYMid meet"`,
        )}</div>`
    }
    const radius = Math.round(side * Math.min(0.5, spec.radius / 48))
    return `<div style="width:${side}px;height:${side}px;border-radius:${radius}px;background:${spec.accent};color:${spec.accentInk};display:grid;place-items:center;font-family:${escapeHtml(spec.font)};font-weight:800;font-size:${Math.round(side * 0.58)}px;line-height:1">${escapeHtml(spec.initial)}</div>`
}

/** The HTML for each kit file: [stem, width, height, transparent, body]. */
export function kitPages(spec) {
    const word = (size) =>
        `<span style="font-family:${escapeHtml(spec.font)};font-weight:800;font-size:${size}px;letter-spacing:-0.02em;line-height:1;color:${spec.ink};white-space:nowrap">${escapeHtml(spec.name)}</span>`
    const wordmark = spec.wordmark
        ? `<div id="art">${readFileSync(spec.wordmark, "utf8").replace(/<\?xml[^>]*>/, "")}</div>`
        : `<div id="art" style="display:inline-flex;align-items:center;gap:48px;padding:16px">${markSvg(spec, 220)}${word(200)}</div>`
    const social = spec.social
        ? readFileSync(spec.social, "utf8")
              .replace(/\{\{\s*name\s*\}\}/g, escapeHtml(spec.name))
              .replace(/\{\{\s*mark\s*\}\}/g, markSvg(spec, 200))
        : `<div style="width:1200px;height:630px;background:${spec.tile};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:40px">${markSvg(spec, 200)}${word(96)}</div>`
    return [
        ["logo-mark", 512, 512, true, `<div id="art">${markSvg(spec, 512)}</div>`],
        ["logo", null, null, true, wordmark],
        [
            "icon",
            1024,
            1024,
            false,
            `<div id="art" style="width:1024px;height:1024px;background:${spec.tile};display:grid;place-items:center">${markSvg(spec, 656)}</div>`,
        ],
        ["social", 1200, 630, false, `<div id="art">${social}</div>`],
        ["email-mark", 56, 56, true, `<div id="art">${markSvg(spec, 56)}</div>`],
    ]
}

/** Renders the kit into `outDir` as unhashed `<stem>.png` files with a browser. */
export async function renderKit(browser, spec, root, outDir) {
    const faces = fontFaces(root, spec.font)
    const page = await browser.newPage({ deviceScaleFactor: 1 })
    const written = []
    try {
        for (const [stem, width, height, transparent, body] of kitPages(spec)) {
            await page.setViewportSize({ width: width ?? 2400, height: height ?? 600 })
            await page.setContent(
                `<!doctype html><html><head><meta charset="utf-8"><style>${faces}\n*{margin:0;box-sizing:border-box}html,body{background:transparent}#art{display:inline-block}</style></head><body>${body}</body></html>`,
            )
            await page.evaluate(() => document.fonts.ready)
            const art = page.locator("#art")
            await art.screenshot({ path: path.join(outDir, `${stem}.png`), omitBackground: transparent })
            written.push(stem)
        }
    } finally {
        await page.close()
    }
    return written
}
