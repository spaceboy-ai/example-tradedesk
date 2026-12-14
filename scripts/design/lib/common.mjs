// Shared helpers for the design scripts (scripts/design/*.mjs): settings,
// file paths, dependency loading, hashing and colour arithmetic. No browser
// and no model here; everything is plain measurement.

import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

export const DESIGN_SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
export const KERNEL_ROOT = path.resolve(DESIGN_SCRIPTS_DIR, "..", "..")

export function readJson(file, fallback) {
    if (!existsSync(file)) {
        if (fallback !== undefined) return fallback
        throw new Error(`missing ${file}`)
    }
    return JSON.parse(readFileSync(file, "utf8"))
}

export function writeJson(file, value) {
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify(value, null, 4)}\n`)
}

export const config = readJson(path.join(DESIGN_SCRIPTS_DIR, "config.json"))
export const messages = readJson(path.join(DESIGN_SCRIPTS_DIR, "messages.json"))

/** Every path the design process reads or writes, relative to a project root. */
export function designPaths(root) {
    const design = path.join(root, "design")
    return {
        root,
        design,
        brief: path.join(design, "brief.md"),
        plan: path.join(design, "plan.json"),
        directions: path.join(design, "directions"),
        directionsCheck: path.join(design, "directions", "check.json"),
        directionsIndex: path.join(design, "directions", "index.html"),
        choice: path.join(design, "choice.json"),
        choiceMd: path.join(design, "choice.md"),
        notice: path.join(design, "notice"),
        spec: path.join(design, "spec"),
        tokens: path.join(design, "spec", "tokens.json"),
        review: path.join(design, "review"),
        check: path.join(design, "check.json"),
        accepted: path.join(design, "accepted.json"),
        shots: path.join(root, ".dev", "design", "shots"),
        specShots: path.join(root, ".dev", "design", "spec-shots"),
        reviewPack: path.join(root, ".dev", "design", "review-pack"),
        theme: path.join(root, "repobot.theme.json"),
        project: path.join(root, "repobot.project.json"),
    }
}

export function sha256(buffer) {
    return createHash("sha256").update(buffer).digest("hex")
}

export function sha256File(file) {
    return existsSync(file) ? sha256(readFileSync(file)) : undefined
}

function requireFrom(root, name) {
    const bases = [
        path.join(root, "package.json"),
        path.join(root, "firebase", "functions", "package.json"),
        path.join(KERNEL_ROOT, "package.json"),
        path.join(KERNEL_ROOT, "firebase", "functions", "package.json"),
    ]
    for (const base of bases) {
        try {
            return createRequire(base)(name)
        } catch {
            // next
        }
    }
    return undefined
}

export function loadYaml(root = KERNEL_ROOT) {
    const yaml = requireFrom(root, "yaml")
    if (yaml === undefined) throw new Error("the yaml package is not installed (npm install)")
    return yaml
}

export function loadSharp(root = KERNEL_ROOT) {
    return requireFrom(root, "sharp")
}

export function loadChromium(root = KERNEL_ROOT) {
    const playwright = requireFrom(root, "playwright-core")
    if (playwright === undefined) throw new Error("playwright-core is not installed (npm install)")
    return playwright.chromium
}

/**
 * Content hash of the project tree as it stands (tracked and untracked,
 * ignored files excluded), leaving out the files design:check itself writes.
 * A throwaway git index keeps the real index untouched (same technique as
 * scripts/brief/gate-cache.mjs). Outside git: a hash of design/ only.
 */
export function designTreeHash(root) {
    const indexFile = path.join(os.tmpdir(), `design-index-${process.pid}-${Date.now()}`)
    const env = { ...process.env, GIT_INDEX_FILE: indexFile }
    try {
        const add = spawnSync(
            "git",
            ["add", "-A", "--", ".", ":(exclude)design/check.json", ":(exclude)design/notice", ":(exclude)design/review/report.md"],
            { cwd: root, encoding: "utf8", env },
        )
        if (add.status === 0) {
            const tree = spawnSync("git", ["write-tree"], { cwd: root, encoding: "utf8", env })
            if (tree.status === 0) return tree.stdout.trim()
        }
    } finally {
        rmSync(indexFile, { force: true })
    }
    return undefined
}

export function slug(value) {
    return String(value)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
}

export function shotName(id, width, state) {
    return `${id}-${width}${state ? `-${state}` : ""}`
}

// ---------------------------------------------------------------------------
// Colour
// ---------------------------------------------------------------------------

/** Parses #rgb, #rrggbb, #rrggbbaa, rgb() and rgba() into {r,g,b,a} (0-255, a 0-1). */
export function parseColour(value) {
    if (typeof value !== "string") return undefined
    const text = value.trim().toLowerCase()
    if (text === "transparent") return { r: 0, g: 0, b: 0, a: 0 }
    let match = text.match(/^#([0-9a-f]{3,8})$/)
    if (match) {
        let hex = match[1]
        if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join("")
        if (hex.length !== 6 && hex.length !== 8) return undefined
        return {
            r: parseInt(hex.slice(0, 2), 16),
            g: parseInt(hex.slice(2, 4), 16),
            b: parseInt(hex.slice(4, 6), 16),
            a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
        }
    }
    match = text.match(/^color\(srgb\s+([^)]+)\)$/)
    if (match) {
        const parts = match[1].split(/[\s/]+/).filter(Boolean).map(Number)
        if (parts.slice(0, 3).some((n) => Number.isNaN(n))) return undefined
        return { r: parts[0] * 255, g: parts[1] * 255, b: parts[2] * 255, a: parts[3] === undefined ? 1 : parts[3] }
    }
    match = text.match(/^rgba?\(([^)]+)\)$/)
    if (match) {
        const parts = match[1].split(/[\s,/]+/).filter(Boolean)
        const [r, g, b] = parts.slice(0, 3).map(Number)
        const a = parts[3] === undefined ? 1 : parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : Number(parts[3])
        if ([r, g, b, a].some((n) => Number.isNaN(n))) return undefined
        return { r, g, b, a }
    }
    return undefined
}

export function toHex({ r, g, b }) {
    return `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`
}

/** Composites `top` over an opaque `bottom`. */
export function composite(top, bottom) {
    const a = top.a
    return {
        r: top.r * a + bottom.r * (1 - a),
        g: top.g * a + bottom.g * (1 - a),
        b: top.b * a + bottom.b * (1 - a),
        a: 1,
    }
}

export function relativeLuminance({ r, g, b }) {
    const channel = (value) => {
        const c = value / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrastRatio(a, b) {
    const la = relativeLuminance(a)
    const lb = relativeLuminance(b)
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** CIE L*a*b* from sRGB (D65). */
export function toLab({ r, g, b }) {
    const lin = (value) => {
        const c = value / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }
    const [R, G, B] = [lin(r), lin(g), lin(b)]
    const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047
    const y = R * 0.2126 + G * 0.7152 + B * 0.0722
    const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
    return { L: 116 * f(y) - 16, a: 500 * (f(x) - f(y)), b: 200 * (f(y) - f(z)) }
}

export function deltaE(c1, c2) {
    const a = toLab(c1)
    const b = toLab(c2)
    return Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b)
}

/** Hue in degrees (HSL), or undefined for greys. */
export function hue({ r, g, b }) {
    const [R, G, B] = [r / 255, g / 255, b / 255]
    const max = Math.max(R, G, B)
    const min = Math.min(R, G, B)
    const d = max - min
    if (d < 0.04) return undefined
    let h
    if (max === R) h = ((G - B) / d) % 6
    else if (max === G) h = (B - R) / d + 2
    else h = (R - G) / d + 4
    return (h * 60 + 360) % 360
}

export function hueDistance(h1, h2) {
    if (h1 === undefined || h2 === undefined) return h1 === h2 ? 0 : 180
    const d = Math.abs(h1 - h2) % 360
    return d > 180 ? 360 - d : d
}

/** First family in a CSS font-family list, lower-cased, quotes removed. */
export function primaryFamily(stack) {
    return String(stack ?? "")
        .split(",")[0]
        .trim()
        .replace(/^["']|["']$/g, "")
        .toLowerCase()
}

export function log(message) {
    console.log(`[design] ${message}`)
}

export function failExit(message) {
    console.error(`[design] ${message}`)
    process.exit(1)
}

/** Parses `--flag value` and `--flag` options; positional words go to `_`. */
export function parseArgs(argv, booleans = []) {
    const options = { _: [] }
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index]
        if (arg.startsWith("--")) {
            const key = arg.slice(2)
            if (booleans.includes(key)) options[key] = true
            else options[key] = argv[++index]
        } else {
            options._.push(arg)
        }
    }
    return options
}
