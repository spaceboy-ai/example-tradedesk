// The scripted design checks (docs/design/rubric.md, part 1). Each takes
// measurements that design:shoot recorded and returns findings; no browser
// and no model. Whether a check blocks is set in config.json, not here:
// objective defects (overflow, contrast, placeholder text, a missing landing
// page or state, page errors, coverage, a stale review) block production;
// checks that encode a design preference (one primary action, structure
// against the spec, tokens only, distinctness) only warn.

import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import {
    ACCENT_INK_MIN_CONTRAST,
    hasDirection,
    resolveSurfaceTokens,
    SURFACES,
} from "../../../web/design-system/src/theme/direction.mjs"
import {
    config,
    contrastRatio,
    deltaE,
    hue,
    hueDistance,
    parseColour,
    primaryFamily,
    sha256File,
    shotName,
    toLab,
} from "./common.mjs"

const finding = (shot, element, detail) => ({
    screen: shot.screen,
    width: shot.width,
    ...(shot.state ? { state: shot.state } : {}),
    ...(element ? { element } : {}),
    detail,
})

const filled = (shots) => shots.filter((shot) => !shot.state)

// ---------------------------------------------------------------------------
// D1 Route coverage
// ---------------------------------------------------------------------------

export function checkCoverage({ screens, shots, project }) {
    const failures = []
    const byName = new Map(shots.map((shot) => [shotName(shot.screen, shot.width, shot.state), shot]))
    for (const screen of screens) {
        for (const width of screen.widths) {
            const shot = byName.get(shotName(screen.id, width))
            if (shot === undefined) {
                failures.push({ screen: screen.id, width, detail: "no screenshot (run npm run design:shoot)" })
            } else if (shot.status < 200 || shot.status >= 400) {
                failures.push(finding(shot, null, `HTTP ${shot.status} at ${shot.url ?? screen.url}`))
            } else if (!shot.measure || shot.measure.mainText === 0) {
                failures.push(finding(shot, null, "renders an empty main region"))
            }
        }
    }
    const briefRoutes = new Set(screens.map((screen) => screen.route))
    const declared = [
        ...(project?.marketing?.pages ?? []).map((page) => page?.path),
        ...(project?.dashboard?.destinations ?? []).map((destination) => destination?.path),
    ].filter((route) => typeof route === "string")
    for (const route of declared) {
        if (!briefRoutes.has(route)) {
            failures.push({ screen: route, detail: `repobot.project.json declares ${route}, which is not a screen in design/brief.md` })
        }
    }
    return { failures, warnings: [] }
}

// ---------------------------------------------------------------------------
// D2 No overflow
// ---------------------------------------------------------------------------

export function checkOverflow({ shots }) {
    const failures = []
    for (const shot of shots) {
        const m = shot.measure
        if (!m) continue
        const limit = m.viewport.width + config.overflow.slackPx
        if (m.scrollWidth > limit) {
            failures.push(finding(shot, m.overflow.offenders[0]?.element, `page is ${m.scrollWidth}px wide at a ${m.viewport.width}px viewport`))
        } else if (shot.width <= config.widths.phone) {
            for (const offender of m.overflow.offenders.slice(0, 3)) {
                failures.push(finding(shot, offender.element, `right edge at ${offender.right}px, beyond the ${m.viewport.width}px viewport`))
            }
        }
        if (shot.width <= config.widths.phone) {
            for (const clipped of m.overflow.clippedText.slice(0, 3)) {
                failures.push(finding(shot, clipped.element, `text clipped: ${clipped.scrollWidth}px of text in a ${clipped.clientWidth}px box with no ellipsis`))
            }
        }
    }
    return { failures, warnings: [] }
}

// ---------------------------------------------------------------------------
// D3 No page errors
// ---------------------------------------------------------------------------

export function checkPageErrors({ shots }) {
    const failures = []
    for (const shot of shots) {
        for (const error of shot.pageErrors ?? []) failures.push(finding(shot, null, `exception: ${error}`))
        for (const error of shot.consoleErrors ?? []) failures.push(finding(shot, null, `console.error: ${error}`))
        for (const request of shot.failedRequests ?? []) failures.push(finding(shot, null, `request failed: ${request}`))
    }
    return { failures, warnings: [] }
}

// ---------------------------------------------------------------------------
// D4 Contrast
// ---------------------------------------------------------------------------

const isLarge = (text) =>
    text.fontSize >= config.contrast.largePx || (text.fontSize >= config.contrast.largeBoldPx && text.fontWeight >= 700)

/**
 * Contrast of text drawn over an image, from the screenshot pixels round
 * its box: a ring a few pixels wide just outside the text, which is what the
 * text sits on. Pixels inside the box are mostly glyph edges, whose
 * anti-aliased greys would read as low contrast on any background.
 */
const RING_PX = 4
async function sampledRatio(sharp, png, text) {
    const meta = await sharp(png).metadata()
    const left = Math.max(0, text.box.x - RING_PX)
    const top = Math.max(0, text.box.y - RING_PX)
    const width = Math.min(text.box.w + 2 * RING_PX, meta.width - left)
    const height = Math.min(text.box.h + 2 * RING_PX, meta.height - top)
    if (width < 2 || height < 2) return undefined
    const { data, info } = await sharp(png).extract({ left, top, width, height }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const inner = { x0: text.box.x - left, y0: text.box.y - top, x1: text.box.x - left + text.box.w, y1: text.box.y - top + text.box.h }
    const ratios = []
    for (let y = 0; y < info.height; y += 1) {
        for (let x = 0; x < info.width; x += 1) {
            if (x >= inner.x0 && x < inner.x1 && y >= inner.y0 && y < inner.y1) continue
            const index = (y * info.width + x) * info.channels
            const ratio = contrastRatio(text.colour, { r: data[index], g: data[index + 1], b: data[index + 2] })
            if (ratio > 1.5) ratios.push(ratio)
        }
    }
    if (ratios.length === 0) return 1
    ratios.sort((a, b) => a - b)
    // The worst tenth of the background pixels: busy images lose.
    return ratios[Math.floor(ratios.length * 0.1)]
}

export async function checkContrast({ shots, sharp }) {
    const failures = []
    const warnings = []
    for (const shot of shots) {
        const m = shot.measure
        if (!m) continue
        let reported = 0
        for (const text of m.texts) {
            if (text.disabled || text.art || !text.colour || reported >= 3) continue
            const need = isLarge(text) ? config.contrast.large : config.contrast.normal
            let ratio
            if (text.overImage) {
                if (sharp === undefined || !shot.png || !existsSync(shot.png)) continue
                ratio = await sampledRatio(sharp, shot.png, text)
                if (ratio === undefined) continue
            } else {
                // Over a gradient every stop is a candidate background: the worst one counts.
                const behind = text.backgrounds?.length ? text.backgrounds : [text.background]
                ratio = Math.min(
                    ...behind.map((background) =>
                        contrastRatio(text.colour.a < 1 ? { ...text.colour, ...blend(text.colour, background) } : text.colour, background),
                    ),
                )
            }
            if (ratio < need) {
                reported += 1
                failures.push(finding(shot, text.element, `"${text.text}" is ${ratio.toFixed(2)}:1; needs ${need}:1${text.overImage ? " (over an image)" : ""}`))
            }
        }
        for (const control of m.controls) {
            if (!control.background || !control.border || control.borderWidth <= 0) continue
            if (!["input", "select", "textarea"].includes(control.tag)) continue
            const border = contrastRatio(control.border, control.background)
            const fill = control.fill && control.fill.a > 0 ? contrastRatio(blend(control.fill, control.background), control.background) : 1
            if (Math.max(border, fill) < config.contrast.control) {
                warnings.push(finding(shot, control.element, `control edge is ${border.toFixed(2)}:1 against its background; aim for ${config.contrast.control}:1`))
            }
        }
    }
    return { failures, warnings }
}

function blend(top, bottom) {
    const a = top.a ?? 1
    return { r: top.r * a + bottom.r * (1 - a), g: top.g * a + bottom.g * (1 - a), b: top.b * a + bottom.b * (1 - a), a: 1 }
}

// ---------------------------------------------------------------------------
// D5 No placeholder text
// ---------------------------------------------------------------------------

export function loadPlaceholderWords(file, extraNames = []) {
    const lines = readFileSync(file, "utf8")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "" && !line.startsWith("#"))
    return [...lines, ...extraNames.map((name) => name.toLowerCase())]
}

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export function placeholderPattern(entry) {
    const caseSensitive = entry.startsWith("=")
    const word = caseSensitive ? entry.slice(1) : entry
    const start = /^\w/.test(word) ? "\\b" : ""
    // A word that is part of a file name or path ("repobot.theme.json", "repobot-base") is not on show as a name.
    const end = /\w$/.test(word) ? "\\b(?![.\\-/]\\w)" : ""
    return new RegExp(`${start}${escapeRegex(word)}${end}`, caseSensitive ? "" : "i")
}

/**
 * Email addresses at the domains reserved for documentation and tests
 * (RFC 2606 and 6761: example.com/.net/.org, *.example, *.test, *.invalid,
 * *.localhost) are invented on purpose (demo customers, test sign-ins), so
 * they are not placeholder text. A bare "example.com" still is.
 */
const RESERVED_ADDRESS =
    /[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)*(?:example\.(?:com|net|org)|[A-Za-z0-9-]+\.(?:example|test|invalid|localhost))\b/g
export function withoutReservedAddresses(text) {
    return String(text ?? "").replace(RESERVED_ADDRESS, " ")
}

export function checkPlaceholders({ shots, words }) {
    const failures = []
    const patterns = words.map((word) => ({ word: word.replace(/^=/, ""), pattern: placeholderPattern(word) }))
    for (const shot of shots) {
        const m = shot.measure
        if (!m) continue
        const sources = [m.visibleText ?? "", ...(m.altTexts ?? []), m.title ?? ""].map(withoutReservedAddresses)
        const found = new Set()
        for (const source of sources) {
            for (const { word, pattern } of patterns) {
                const match = source.match(pattern)
                if (match && !found.has(word)) {
                    found.add(word)
                    const at = Math.max(0, match.index - 20)
                    failures.push(finding(shot, null, `"${word}" in "…${source.slice(at, match.index + word.length + 20).replace(/\s+/g, " ")}…"`))
                }
            }
        }
    }
    return { failures, warnings: [] }
}

// ---------------------------------------------------------------------------
// D6 Landing page
// ---------------------------------------------------------------------------

export function checkLanding({ screens, shots, landing }) {
    const failures = []
    const warnings = []
    if (landing === "none") return { failures, warnings, skipped: "the brief says landing: none" }
    const home = screens.find((screen) => screen.route === "/")
    if (home === undefined) {
        failures.push({ screen: "/", detail: "the brief lists no screen at /" })
        return { failures, warnings }
    }
    const homeShots = filled(shots).filter((shot) => shot.screen === home.id)
    if (homeShots.length === 0) failures.push({ screen: home.id, detail: "no screenshot of / (run npm run design:shoot)" })
    for (const shot of homeShots) {
        const m = shot.measure
        if (!m || shot.status < 200 || shot.status >= 400) {
            failures.push(finding(shot, null, `/ does not render (HTTP ${shot.status})`))
            continue
        }
        if (!m.landing.h1) failures.push(finding(shot, null, "no h1 headline"))
        const above = m.primaries.filter((primary) => primary.aboveFold)
        if (above.length === 0) failures.push(finding(shot, null, "no primary action (data-primary) in the first screenful"))
        else if (above.length > 1) warnings.push(finding(shot, null, `${above.length} primary actions in the first screenful; one reads clearer`))
        const target = shot.primaryTarget
        if (target && target.status !== null && (target.status < 200 || target.status >= 400)) {
            failures.push(finding(shot, above[0]?.element, `the primary action leads to ${target.url}, which answers HTTP ${target.status}`))
        }
        if (m.landing.footerBottom !== null && m.documentHeight - m.landing.footerBottom > config.landing.blankBelowFooterPx) {
            failures.push(finding(shot, "footer", `${Math.round(m.documentHeight - m.landing.footerBottom)}px of blank page under the footer`))
        }
        if (!m.landing.header) warnings.push(finding(shot, null, "no header"))
        if (!m.landing.footer) warnings.push(finding(shot, null, "no footer"))
        if (m.regions.length < config.landing.minRegions) {
            warnings.push(finding(shot, null, `${m.regions.length} data-region sections; the recipe has at least ${config.landing.minRegions}`))
        }
    }
    return { failures, warnings }
}

// ---------------------------------------------------------------------------
// D7 States exist
// ---------------------------------------------------------------------------

async function isBlank(sharp, png) {
    if (sharp === undefined || !existsSync(png)) return false
    const stats = await sharp(png).stats()
    return stats.channels.slice(0, 3).every((channel) => channel.stdev < config.states.blankStdev)
}

export async function checkStates({ screens, shots, sharp }) {
    const failures = []
    const byName = new Map(shots.map((shot) => [shotName(shot.screen, shot.width, shot.state), shot]))
    for (const screen of screens) {
        for (const state of screen.states) {
            for (const width of screen.widths) {
                const shot = byName.get(shotName(screen.id, width, state))
                const base = byName.get(shotName(screen.id, width))
                if (shot === undefined) {
                    failures.push({ screen: screen.id, width, state, detail: `no ${state} screenshot` })
                    continue
                }
                if (shot.status < 200 || shot.status >= 400 || !shot.measure) {
                    failures.push(finding(shot, null, `?__state=${state} does not render`))
                    continue
                }
                if (base?.sha256 && base.sha256 === shot.sha256) {
                    failures.push(finding(shot, null, `?__state=${state} looks exactly like the filled screen (the switch is not wired)`))
                } else if (await isBlank(sharp, shot.png)) {
                    failures.push(finding(shot, null, `?__state=${state} renders a blank page`))
                }
                if (state === "empty") {
                    const actions = shot.measure.controls.filter((control) => control.inMain || !control.inNav)
                    if (actions.length === 0) failures.push(finding(shot, null, "the empty state offers no control to fill it"))
                }
            }
        }
    }
    return { failures, warnings: [] }
}

// ---------------------------------------------------------------------------
// D8 Brand is set
// ---------------------------------------------------------------------------

export function checkBrand({ root, defaults, shots, tokens, theme, project = null }) {
    const failures = []
    const warnings = []
    const defaultHashes = new Set(defaults.brandHashes ?? [])
    // brand:generate writes content-hashed names and stamps them into
    // marketing.brand; a stamped path stands in for the fixed one.
    const stamped = { "web/app/public/brand/icon.png": "icon", "web/app/public/brand/social.png": "social" }
    const required = config.brand.required.map((file) => {
        const value = project?.marketing?.brand?.[stamped[file]]
        return typeof value === "string" && value.startsWith("/") ? `web/app/public${value}` : file
    })
    for (const file of required) {
        const hash = sha256File(path.join(root, file))
        if (hash === undefined) failures.push({ screen: "brand", detail: `${file} is missing (npm run brand:generate)` })
        else if (defaultHashes.has(hash)) failures.push({ screen: "brand", detail: `${file} is still the starter's` })
    }
    for (const file of config.brand.recommended) {
        if (!existsSync(path.join(root, file))) warnings.push({ screen: "brand", detail: `${file} is missing` })
    }
    const defaultTitles = new Set([...config.brand.defaultTitles, ...(defaults.siteNames ?? []).map((name) => name.toLowerCase())])
    const titled = filled(shots).find((shot) => shot.measure)
    if (titled && defaultTitles.has(String(titled.measure.title ?? "").trim().toLowerCase())) {
        failures.push({ screen: titled.screen, detail: `the tab title is "${titled.measure.title}", a starter default` })
    }
    if (tokens === null) {
        failures.push({ screen: "theme", detail: "design/spec/tokens.json is missing (npm run design:adopt)" })
    } else {
        const accent = parseColour(theme?.brand?.primary)
        const want = parseColour(tokens.accent)
        if (!accent || !want || deltaE(accent, want) > 1) {
            failures.push({ screen: "theme", detail: `repobot.theme.json brand.primary (${theme?.brand?.primary}) does not match the chosen accent ${tokens.accent} (npm run design:adopt)` })
        }
        const ground = parseColour(theme?.palette?.background)
        const wantGround = parseColour(tokens.ground)
        if (wantGround && (!ground || deltaE(ground, wantGround) > 1)) {
            failures.push({ screen: "theme", detail: `repobot.theme.json palette.background does not match the chosen ground ${tokens.ground} (npm run design:adopt)` })
        }
    }
    return { failures, warnings }
}

// ---------------------------------------------------------------------------
// D9 Phone targets
// ---------------------------------------------------------------------------

export function checkTargets({ shots }) {
    const failures = []
    const warnings = []
    for (const shot of shots) {
        if (shot.width > config.widths.phone || !shot.measure) continue
        let small = 0
        for (const control of shot.measure.controls) {
            if (control.inline) continue
            const min = Math.min(control.w, control.h)
            if (min < config.targets.blockBelowPx) {
                if (small++ < 3) failures.push(finding(shot, control.element, `${control.w}×${control.h}px; at least ${config.targets.blockBelowPx}px is needed, ${config.targets.recommendPx}px is the aim`))
            } else if (min < config.targets.recommendPx) {
                warnings.push(finding(shot, control.element, `${control.w}×${control.h}px; aim for ${config.targets.recommendPx}×${config.targets.recommendPx}px`))
            }
        }
        const tiny = shot.measure.texts.filter((text) => !text.art && text.fontSize < config.targets.minBodyPx)
        if (tiny.length > 0) {
            warnings.push(finding(shot, tiny[0].element, `${tiny.length} text runs under ${config.targets.minBodyPx}px at phone width (smallest ${Math.min(...tiny.map((t) => t.fontSize))}px)`))
        }
    }
    return { failures, warnings }
}

// ---------------------------------------------------------------------------
// D10 One primary action (advisory)
// ---------------------------------------------------------------------------

export function checkPrimary({ shots }) {
    const failures = []
    for (const shot of filled(shots)) {
        const m = shot.measure
        if (!m) continue
        if (m.primaries.length !== 1) {
            failures.push(finding(shot, null, `${m.primaries.length} visible data-primary elements; one is the convention`))
            continue
        }
        const fill = m.primaries[0].fill
        if (!fill || fill.a < 0.5) continue
        const twin = m.buttonFills.find((button) => deltaE(button.fill, fill) < 2)
        if (twin) failures.push(finding(shot, twin.element, "a second control shares the primary button's fill"))
    }
    return { failures, warnings: [] }
}

// ---------------------------------------------------------------------------
// D11 Matches the spec's structure (advisory)
// ---------------------------------------------------------------------------

export function checkStructure({ screens, shots, specShots, recipes, plan }) {
    const failures = []
    const tolerance = config.structure.tolerance
    const specByName = new Map(specShots.map((shot) => [shotName(shot.screen, shot.width), shot]))
    for (const shot of filled(shots)) {
        if (!shot.measure) continue
        const planned = plan?.screens?.find((screen) => screen.id === shot.screen)
        const built = shot.measure.regions
        if (planned?.spec?.startsWith("recipe:")) {
            const recipe = recipes?.[planned.spec.slice("recipe:".length)]
            if (recipe && built.map((r) => r.name).join(",") !== recipe.join(",")) {
                failures.push(finding(shot, null, `regions ${built.map((r) => r.name).join(", ") || "(none)"}; the recipe has ${recipe.join(", ")}`))
            }
            continue
        }
        const spec = specByName.get(shotName(shot.screen, shot.width))
        if (!spec?.measure) {
            // A mockup drawn at one width only (design-widths, plan.json) has nothing to compare at the other.
            const drawnElsewhere = specShots.some((other) => other.screen === shot.screen && other.measure)
            if (!drawnElsewhere && screens.some((screen) => screen.id === shot.screen)) {
                failures.push(finding(shot, null, `no spec mockup at design/spec/${shot.screen}.html for this width`))
            }
            continue
        }
        const wanted = spec.measure.regions
        const names = (list) => list.map((region) => region.name).join(", ")
        if (names(built) !== names(wanted)) {
            failures.push(finding(shot, null, `regions [${names(built) || "none"}]; the spec has [${names(wanted)}]`))
            continue
        }
        for (let index = 0; index < wanted.length; index += 1) {
            const drift = Math.max(...["x", "y", "w", "h"].map((key) => Math.abs(built[index][key] - wanted[index][key])))
            if (drift > tolerance) {
                failures.push(finding(shot, `region ${wanted[index].name}`, `moved or resized by ${(drift * 100).toFixed(0)}% of the viewport; tolerance ${(tolerance * 100).toFixed(0)}%`))
            }
        }
        const specLabel = spec.measure.primaries[0]?.label?.toLowerCase()
        const builtLabel = shot.measure.primaries[0]?.label?.toLowerCase()
        if (specLabel && builtLabel !== specLabel) {
            failures.push(finding(shot, null, `primary action reads "${shot.measure.primaries[0]?.label ?? "(none)"}"; the spec says "${spec.measure.primaries[0].label}"`))
        }
    }
    return { failures, warnings: [] }
}

// ---------------------------------------------------------------------------
// D12 Tokens only (advisory)
// ---------------------------------------------------------------------------

export function tokenColours(tokens) {
    const colours = []
    const visit = (value) => {
        if (typeof value === "string") {
            const colour = parseColour(value)
            if (colour && value.trim() !== "transparent") colours.push(colour)
        } else if (value && typeof value === "object") {
            for (const nested of Object.values(value)) visit(nested)
        }
    }
    visit(tokens)
    return colours
}

export function checkTokens({ shots, tokens }) {
    const failures = []
    if (!tokens) return { failures, warnings: [], skipped: "no design/spec/tokens.json" }
    const allowed = [...tokenColours(tokens), ...config.tokens.statusColours.map(parseColour)]
    const scale = Array.isArray(tokens.scale) ? tokens.scale : config.tokens.fontSizes
    const radii = Array.isArray(tokens.radii) ? tokens.radii : typeof tokens.radius === "number" ? [tokens.radius] : []
    for (const shot of shots) {
        const m = shot.measure
        if (!m) continue
        const off = new Set()
        for (const value of [...m.colours.text, ...m.colours.background, ...m.colours.border]) {
            const colour = parseColour(value)
            if (!colour || colour.a === 0) continue
            if (!allowed.some((token) => deltaE(token, colour) <= config.tokens.colourTolerance)) off.add(value)
        }
        if (off.size > 0) failures.push(finding(shot, null, `colours outside the tokens: ${[...off].slice(0, 4).join(", ")}`))
        const families = new Set(m.families.map(primaryFamily))
        if (families.size > config.tokens.maxFamilies) failures.push(finding(shot, null, `${families.size} font families: ${[...families].join(", ")}`))
        const offScale = m.sizes.filter((size) => !scale.some((step) => Math.abs(step - size) <= config.tokens.fontSizeTolerance))
        if (offScale.length > 0) failures.push(finding(shot, null, `font sizes off the scale: ${offScale.join(", ")}px`))
        if (radii.length > 0) {
            const offRadii = m.radii.filter((radius) => radius < 100 && !radii.some((step) => Math.abs(step - radius) <= 0.5))
            if (offRadii.length > 0) failures.push(finding(shot, null, `corner radii outside the tokens: ${offRadii.join(", ")}px`))
        }
        if (m.duplicateNav.length > 0) failures.push(finding(shot, null, `navigation lists a destination twice: ${m.duplicateNav.join(", ")}`))
    }
    return { failures, warnings: [] }
}

// ---------------------------------------------------------------------------
// D13 Kernel safety
// ---------------------------------------------------------------------------

export const KERNEL_SAFETY_SCRIPTS = ["verify-auth-surface.mjs", "verify-shell-containment.mjs", "verify-manifest-routes.mjs"]

export function runKernelSafety(root) {
    const failures = []
    for (const script of KERNEL_SAFETY_SCRIPTS) {
        const file = path.join(root, "scripts", script)
        if (!existsSync(file)) {
            failures.push({ screen: script, detail: `scripts/${script} is missing` })
            continue
        }
        const result = spawnSync(process.execPath, [file], { cwd: root, encoding: "utf8" })
        if (result.status !== 0) {
            const line = `${result.stderr}\n${result.stdout}`.split("\n").find((text) => /FAIL|fail|error/i.test(text)) ?? "failed"
            failures.push({ screen: script, detail: line.trim().slice(0, 300) })
        }
    }
    return { failures, warnings: [] }
}

// ---------------------------------------------------------------------------
// D14 Review was done (shape and freshness; never the scores)
// ---------------------------------------------------------------------------

export function validateReview(review, routeId) {
    const problems = []
    if (!review || typeof review !== "object") return ["not a JSON object"]
    if (review.route !== routeId) problems.push(`route is "${review.route}", expected "${routeId}"`)
    if (!Number.isInteger(review.round) || review.round < 1 || review.round > config.review.maxRounds) problems.push(`round must be 1 to ${config.review.maxRounds}`)
    if (!review.shots || typeof review.shots !== "object") problems.push("shots: the hashes from the review pack are missing")
    if (!Array.isArray(review.defects)) problems.push("defects must be a list")
    for (const defect of review.defects ?? []) {
        if (!["must", "should", "could"].includes(defect?.severity)) problems.push("each defect needs severity must, should or could")
        if (typeof defect?.what !== "string" || typeof defect?.fix !== "string") problems.push("each defect needs what and fix")
    }
    for (let criterion = 1; criterion <= 10; criterion += 1) {
        const score = review.scores?.[String(criterion)]
        if (!Number.isInteger(score) || score < 1 || score > 5) problems.push(`scores.${criterion} must be a whole number 1 to 5`)
        const evidence = review.evidence?.[String(criterion)]
        if (typeof evidence !== "string" || evidence.trim() === "") problems.push(`evidence.${criterion} is missing`)
    }
    return [...new Set(problems)]
}

export function reviewTotal(review) {
    const scores = Object.values(review?.scores ?? {}).filter(Number.isInteger)
    const total = scores.reduce((sum, score) => sum + score, 0)
    return { total, meets_bar: total >= config.review.bar && scores.every((score) => score >= 3) }
}

/**
 * The hash a review is keyed on: the shot's stable hash (volatile regions
 * painted over, lib/ready.mjs), or the plain PNG hash for a shot recorded
 * before stable hashes existed.
 */
export const reviewKey = (shot) => shot?.stableHash ?? shot?.sha256 ?? undefined

/**
 * Per screen: is its review current? A screen is current when, at every
 * width, the review's hash matches the shot's stable hash (or, for older
 * reviews, its plain hash). Live data, clocks and maps marked volatile do not
 * make a screen stale; a change anywhere else does.
 * Returns [{ screen, status: "current" | "missing" | "invalid" | "stale", detail, widths, review }].
 */
export function reviewStatus({ root, screens, shots, reviewDir }) {
    const byName = new Map(shots.map((shot) => [shotName(shot.screen, shot.width, shot.state), shot]))
    return screens.map((screen) => {
        const file = path.join(reviewDir, `${screen.id}.json`)
        if (!existsSync(file)) return { screen: screen.id, status: "missing", detail: `no review: ${path.relative(root, file)}` }
        let review
        try {
            review = JSON.parse(readFileSync(file, "utf8"))
        } catch {
            return { screen: screen.id, status: "invalid", detail: "the review file is not valid JSON" }
        }
        const problems = validateReview(review, screen.id)
        if (problems.length > 0) return { screen: screen.id, status: "invalid", detail: `review shape: ${problems.slice(0, 3).join("; ")}`, review }
        const widths = screen.widths.filter((width) => {
            const shot = byName.get(shotName(screen.id, width))
            const reviewed = review.shots[String(width)]
            return shot === undefined || (reviewed !== reviewKey(shot) && reviewed !== shot.sha256)
        })
        if (widths.length > 0) return { screen: screen.id, status: "stale", detail: "changed since its review", widths, review }
        return { screen: screen.id, status: "current", review }
    })
}

export function checkReview({ root, screens, shots, reviewDir }) {
    const failures = []
    for (const entry of reviewStatus({ root, screens, shots, reviewDir })) {
        if (entry.status === "current") continue
        if (entry.status !== "stale") {
            failures.push({ screen: entry.screen, detail: entry.detail })
            continue
        }
        for (const width of entry.widths) {
            failures.push({
                screen: entry.screen,
                width,
                detail: "reviewed screenshot is not the current one: the screen changed since its review (npm run design:review-pack -- --changed packs only the changed screens)",
            })
        }
    }
    return { failures, warnings: [] }
}

// ---------------------------------------------------------------------------
// Directions: distinctness and not-the-default
// ---------------------------------------------------------------------------

/** The axes two directions differ on (PROCESS.md stage 2, test 3). */
export function differingAxes(a, b) {
    const axes = []
    const ta = a.tokens ?? {}
    const tb = b.tokens ?? {}
    const ga = parseColour(ta.ground)
    const gb = parseColour(tb.ground)
    if (!ga || !gb || Math.abs(toLab(ga).L - toLab(gb).L) >= config.distinctness.groundLStar) axes.push("ground")
    const aa = parseColour(ta.accent)
    const ab = parseColour(tb.accent)
    if (!aa || !ab || hueDistance(hue(aa), hue(ab)) >= config.distinctness.accentHue) axes.push("accent")
    if (String(ta.display ?? ta.text ?? "").toLowerCase() !== String(tb.display ?? tb.text ?? "").toLowerCase()) axes.push("display")
    if ((a.character ?? null) !== (b.character ?? null)) axes.push("character")
    if ((a.archetype ?? null) !== (b.archetype ?? null)) axes.push("archetype")
    return axes
}

/** The starter's default look, as a direction, for DX3. */
export function starterDirection(defaults) {
    return {
        id: "starter default",
        tokens: { ground: "#ffffff", accent: defaults.theme?.accent ?? "#1f6feb", display: defaults.theme?.fontFamily ?? "system" },
        character: null,
        archetype: null,
    }
}

// ---------------------------------------------------------------------------
// E1-E8 Emails: every message the app can send, as design:shoot rendered it
// with sample data (email-<id>.html, .txt, and a shot per width and scheme).
// `messages` are emails.json's entries with `html` and `text` read in.
// ---------------------------------------------------------------------------

const emailFinding = (message, detail, extra = {}) => ({ screen: `email-${message.id}`, ...extra, detail })

const decodeEntities = (value) =>
    value
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")

/** Every <a href> in the HTML part: the address and the words it shows. */
export function emailLinks(html) {
    const links = []
    for (const match of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
        links.push({ href: decodeEntities(match[1]), label: decodeEntities(match[2].replace(/<[^>]*>/g, "")).trim() })
    }
    return links
}

/** E1: a plain-text part exists and carries the code and every link the HTML part offers. */
export function checkEmailText({ messages }) {
    const failures = []
    for (const message of messages) {
        const text = message.text ?? ""
        if (text.trim() === "") {
            failures.push(emailFinding(message, "no plain-text part"))
            continue
        }
        if (message.code !== undefined && !text.includes(message.code)) {
            failures.push(emailFinding(message, `the plain-text part leaves out the code ${message.code}`))
        }
        for (const link of emailLinks(message.html ?? "")) {
            if (!/^(https?:|mailto:)/i.test(link.href)) continue
            if (!text.includes(link.href)) {
                failures.push(emailFinding(message, `the plain-text part leaves out the link ${link.href.slice(0, 80)}`))
            }
        }
    }
    return { failures, warnings: [] }
}

/** E2: no placeholder words (D5's list) and no unfilled {{variable}} in the subject or either part. */
export function checkEmailPlaceholders({ messages, shots, words }) {
    const failures = []
    const patterns = words.map((word) => ({ word: word.replace(/^=/, ""), pattern: placeholderPattern(word) }))
    for (const message of messages) {
        const visible = shots.filter((shot) => shot.email === message.id).map((shot) => shot.measure?.visibleText ?? "")
        const alts = [...(message.html ?? "").matchAll(/\balt="([^"]*)"/gi)].map((match) => match[1])
        const sources = [message.subject ?? "", message.text ?? "", ...visible, ...alts].map(withoutReservedAddresses)
        const found = new Set()
        for (const source of sources) {
            for (const { word, pattern } of patterns) {
                const match = source.match(pattern)
                if (match && !found.has(word)) {
                    found.add(word)
                    const at = Math.max(0, match.index - 20)
                    failures.push(emailFinding(message, `"${word}" in "…${source.slice(at, match.index + word.length + 20).replace(/\s+/g, " ")}…"`))
                }
            }
        }
    }
    return { failures, warnings: [] }
}

/** E3: D4's contrast rule on every email shot, light and dark. */
export async function checkEmailContrast({ shots, sharp }) {
    return checkContrast({ shots: shots.map((shot) => ({ ...shot, state: shot.scheme === "dark" ? "dark" : null })), sharp })
}

/** E4: no web address printed as link text longer than config.email.maxPrintedUrl. */
export function checkEmailUrls({ messages }) {
    const failures = []
    const limit = config.email.maxPrintedUrl
    for (const message of messages) {
        for (const link of emailLinks(message.html ?? "")) {
            if (/^(https?:\/\/|www\.)/i.test(link.label) && link.label.length > limit) {
                failures.push(emailFinding(message, `a ${link.label.length}-character address is printed as link text (${link.label.slice(0, 50)}…); link a few words instead, the plain-text part carries the address`))
            }
        }
    }
    return { failures, warnings: [] }
}

/** E5: the product's own name reads in every message, as text, and its mark is set and loads. */
export function checkEmailBrand({ messages, shots, brand, defaults }) {
    const failures = []
    const name = String(brand?.name ?? "").trim()
    const starter = new Set([...config.starterNames, ...(defaults.siteNames ?? []).map((entry) => entry.toLowerCase())])
    if (name === "" || starter.has(name.toLowerCase())) {
        failures.push({ screen: "email", detail: `the product's name in email is ${name === "" ? "not set" : `"${name}", a starter default`} (marketing.siteName in repobot.project.json, then npm run codegen:emails)` })
        return { failures, warnings: [] }
    }
    if (!brand?.mark) {
        failures.push({ screen: "email", detail: "no mark in email: set marketing.brand.icon to a PNG (or email.mark) in repobot.project.json, then npm run codegen:emails" })
    }
    for (const message of messages) {
        if (!(message.text ?? "").includes(name)) failures.push(emailFinding(message, `the plain-text part never says "${name}"`))
        for (const shot of shots.filter((entry) => entry.email === message.id)) {
            if (!(shot.measure?.visibleText ?? "").includes(name)) {
                failures.push(emailFinding(message, `"${name}" is not visible as text`, { width: shot.width }))
            }
            if (brand?.mark && !(shot.images ?? []).some((image) => image.loaded)) {
                failures.push(emailFinding(message, `the mark does not load (${(shot.images ?? [])[0]?.src ?? "no image"})`, { width: shot.width }))
            }
        }
    }
    return { failures, warnings: [] }
}

const ADDRESS_PATTERNS = [
    /\b\d{1,6}[A-Za-z]?\s+(?:[A-Z][A-Za-z.'-]*\s+){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Way|Court|Ct|Place|Pl|Terrace|Highway|Hwy|Parkway|Pkwy|Square|Sq|Crescent|Close)\b/,
    /\bP\.?\s?O\.?\s+Box\s+\d+/i,
    /\b(?:Suite|Ste|Unit|Apt)\.?\s+#?\d+/i,
    /,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/,
    /\b[A-Z]{1,2}\d[A-Z\d]?\s\d[A-Z]{2}\b/,
]

/** The footer of a plain-text part: everything after the last "--" line. */
export function emailFooter(text) {
    const at = text.lastIndexOf("\n--\n")
    return at === -1 ? "" : text.slice(at + 4)
}

/** E6: no line in the footer looks like a street or postal address. */
export function checkEmailAddress({ messages }) {
    const failures = []
    for (const message of messages) {
        const footer = emailFooter(message.text ?? "")
        for (const line of footer.split("\n")) {
            if (ADDRESS_PATTERNS.some((pattern) => pattern.test(line))) {
                failures.push(emailFinding(message, `the footer has an address-looking line: "${line.trim().slice(0, 80)}"`))
                break
            }
        }
    }
    return { failures, warnings: [] }
}

/** E7: every message has a subject, filled in, that is not a starter default. */
export function checkEmailSubject({ messages, defaults }) {
    const failures = []
    const starter = [...config.starterNames, ...config.email.defaultSubjects, ...(defaults.siteNames ?? [])].map((entry) => entry.toLowerCase())
    for (const message of messages) {
        const subject = String(message.subject ?? "").trim()
        if (subject === "") failures.push(emailFinding(message, "no subject"))
        else if (/\{\{|\}\}/.test(subject)) failures.push(emailFinding(message, `the subject has an unfilled variable: "${subject}"`))
        else if (starter.includes(subject.toLowerCase())) failures.push(emailFinding(message, `the subject "${subject}" is a starter default`))
        else {
            const word = [...config.starterNames, ...(defaults.siteNames ?? [])].find((entry) => entry.length > 3 && placeholderPattern(entry).test(subject))
            if (word) failures.push(emailFinding(message, `the subject "${subject}" still names "${word}"`))
        }
    }
    return { failures, warnings: [] }
}

/** E8: every image has an alt attribute (empty marks it decorative). */
export function checkEmailAlt({ messages }) {
    const failures = []
    for (const message of messages) {
        for (const match of (message.html ?? "").matchAll(/<img\b[^>]*>/gi)) {
            if (!/\balt\s*=/i.test(match[0])) {
                const src = match[0].match(/\bsrc="([^"]*)"/i)?.[1] ?? "an image"
                failures.push(emailFinding(message, `no alt on ${src.slice(0, 80)}`))
            }
        }
    }
    return { failures, warnings: [] }
}

// ---------------------------------------------------------------------------
// D15 Starter surfaces wear the theme
// ---------------------------------------------------------------------------

const BRAND_KEYS = ["logo", "logoMark", "icon", "social"]

/** The site paths of the project's own marks (repobot.project.json marketing.brand, email.mark). */
export function projectMarks(project) {
    const marks = new Set()
    for (const key of BRAND_KEYS) {
        const value = project?.marketing?.brand?.[key]
        if (typeof value === "string" && value.startsWith("/")) marks.add(value.split(/[?#]/)[0])
    }
    const emailMark = project?.email?.mark
    const emailSrc = typeof emailMark === "string" ? emailMark : emailMark?.src
    if (typeof emailSrc === "string" && emailSrc.startsWith("/")) marks.add(emailSrc.split(/[?#]/)[0])
    return marks
}

const near = (a, b) => a && b && deltaE(a, b) <= 3

/**
 * Every surface the starter owns (sign-in, code entry, console, checkout,
 * email) shows the project's own mark and paints with the theme's direction
 * tokens. Objective only: which mark file is on screen, whether the surface
 * root carries the tokens and paints the direction's ground, whether text on
 * the accent reads. How the surface looks beyond that is the agent's call.
 */
export function checkSurfaces({ surfaceShots = [], shots = [], theme, project, emails = null }) {
    const failures = []
    const warnings = []
    const marks = projectMarks(project)
    const direction = hasDirection(theme)
    if (surfaceShots.length === 0 && !direction && marks.size === 0) {
        return { failures, warnings, skipped: "no starter surfaces shot and no direction or brand in the theme" }
    }
    // Marks: a /brand/ image that is not one of the project's files is an
    // old or foreign logo (friction 104: a stale mark on the sign-in card).
    for (const shot of [...shots, ...surfaceShots]) {
        for (const mark of shot.measure?.brandMarks ?? []) {
            if (mark.src && mark.src.startsWith("/brand/") && marks.size > 0 && !marks.has(mark.src)) {
                failures.push(finding(shot, mark.element, `shows ${mark.src}, which is not one of the project's marks (${[...marks].join(", ")}; repobot.project.json marketing.brand)`))
            } else if (!mark.src && mark.kind === "initial" && (project?.marketing?.brand?.logo || project?.marketing?.brand?.logoMark)) {
                failures.push(finding(shot, mark.element, "shows the starter's initial lettermark although the project has its own mark (marketing.brand)"))
            }
        }
    }
    for (const message of emails?.messages ?? []) {
        for (const match of (message.html ?? "").matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)) {
            let src = match[1]
            try {
                src = new URL(src, "http://site.invalid").pathname
            } catch {
                // keep as written
            }
            if (src.startsWith("/brand/") && marks.size > 0 && !marks.has(src)) {
                failures.push({ screen: `email ${message.id}`, detail: `shows ${src}, which is not one of the project's marks` })
            }
        }
    }
    if (!direction) return { failures, warnings }

    // Text on the accent, per surface.
    for (const surface of SURFACES) {
        const tokens = resolveSurfaceTokens(theme, surface)
        if (!tokens) continue
        if (tokens.accentInkContrast < ACCENT_INK_MIN_CONTRAST) {
            failures.push({ screen: surface, detail: `text on the accent (${tokens.accentInk} on ${tokens.accent}) is ${tokens.accentInkContrast}:1; needs ${ACCENT_INK_MIN_CONTRAST}:1 (repobot.theme.json direction.accent/accentInk)` })
        } else if (tokens.accentInkRequested && tokens.accentInkRequested !== tokens.accentInk) {
            warnings.push({ screen: surface, detail: `accentInk ${tokens.accentInkRequested} is unreadable on ${tokens.accent}; the surface uses ${tokens.accentInk} (${tokens.accentInkContrast}:1)` })
        }
    }
    // Each starter surface paints the direction: its root carries the tokens
    // and its ground is the direction's (the console's calm ground).
    for (const shot of surfaceShots) {
        const surface = shot.surface
        if (!SURFACES.includes(surface) || !shot.measure) continue
        const tokens = resolveSurfaceTokens(theme, surface)
        const roots = (shot.measure.directionRoots ?? []).filter((root) => root.surface === surface)
        if (roots.length === 0) {
            failures.push(finding(shot, null, `ignores the theme's direction: no element with data-direction="${surface}" (the ${surface} surface must spread useSurfaceProps("${surface}"))`))
            continue
        }
        const want = parseColour(tokens.ground)
        const card = parseColour(tokens.surface)
        // The root carries the surface's ground; it may paint the ground or
        // the surface colour itself (a console's work area), nothing else.
        const painted = roots.some(
            (root) =>
                near(parseColour(root.ground), want) &&
                (!root.background || root.background.a === 0 || near(root.background, want) || near(root.background, card)),
        )
        if (!painted) {
            const root = roots[0]
            failures.push(finding(shot, root.element, `paints ${root.ground ?? "no --sb-ground"} where the direction's ${surface} ground is ${tokens.ground}`))
        }
    }
    // Emails: the layout paints the email ground and the accent button.
    if (emails?.messages?.length) {
        const tokens = resolveSurfaceTokens(theme, "email")
        const ground = String(project?.email?.ground ?? tokens.ground).toLowerCase()
        for (const message of emails.messages) {
            const html = String(message.html ?? "").toLowerCase()
            if (!html.includes(ground)) {
                failures.push({ screen: `email ${message.id}`, detail: `does not paint the email ground ${ground} (npm run codegen:emails)` })
            }
        }
    }
    return { failures, warnings }
}
