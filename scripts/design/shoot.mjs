#!/usr/bin/env node
// npm run design:shoot [-- directions] [--only id,id] [--base-url URL] [--root DIR]
//
// Renders screens in a real browser (the same Chromium and playwright-core
// as page:check and the brief runner) and records, per screen and width, a
// full-page PNG plus a measurement file (lib/probe.mjs) that design:check
// judges without a browser.
//
//   directions   every mockup in design/directions/<id>/ at the widths
//                design/plan.json asks for -> design/directions/<id>/shots/
//                (git-ignored), then design/directions/index.html: the
//                directions side by side, openable from the file system.
//   (default)    every screen in the brief on the running dev stack, at each
//                width, plus each declared state (?__state=empty|loading|error),
//                signed in with the sandbox's local dev user where the screen
//                is signed-in -> .dev/design/shots/<id>-<width>[-<state>].png;
//                each design/spec/<id>.html -> .dev/design/spec-shots/; and
//                every email the app can send, with sample data, at both
//                widths, light and dark, plus its plain-text part ->
//                .dev/design/shots/email-<id>-<width>[-dark].png, email-<id>.txt
//                (`--only emails` re-shoots just those); and the starter's
//                own surfaces (config.json `surfaces`: sign-in, code entry,
//                console kit, checkout) -> .dev/design/shots/surfaces/
//                (`--only surfaces`; `--no-surfaces` skips them).
//   --fold       also writes <name>.fold.png: the first screenful alone.
//
// Each shot waits until the screen is ready (lib/ready.mjs: network quiet,
// fonts, no loading state, data-design-ready, maps drawn), capped at
// config.json ready.capMs (--ready-cap-ms to change it); a screen that hits
// the cap is shot anyway and named in a warning. Each shot also records a
// stable hash that ignores volatile regions (live data, clocks, maps), which
// is what a review is keyed on (D14).

import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { defaultBaseUrl, probeDevStackIdentity, signInSandboxUser } from "../brief/check.mjs"
import { resolveChromiumExecutablePath } from "../brief/chromium.mjs"
import { isEntrypoint } from "../lib/is-entry.mjs"
import { normaliseScreens, readBrief } from "./lib/brief.mjs"
import {
    config,
    designPaths,
    failExit,
    loadChromium,
    log,
    parseArgs,
    readJson,
    sha256,
    sha256File,
    shotName,
    writeJson,
} from "./lib/common.mjs"
import { probePage } from "./lib/probe.mjs"
import { VOLATILE_SELECTOR, trackNetwork, waitUntilReady } from "./lib/ready.mjs"

async function openBrowser(root) {
    const chromium = loadChromium(root)
    const cdpUrl = process.env.BRIEF_BROWSER_CDP_URL
    if (cdpUrl) return chromium.connectOverCDP(cdpUrl)
    const executablePath = resolveChromiumExecutablePath()
    if (executablePath === undefined) {
        throw new Error("no Chromium found (install Chrome/Chromium or set DOCUMENTS_CHROMIUM_PATH)")
    }
    return chromium.launch({ headless: true, executablePath })
}

function viewportFor(width) {
    return { width, height: config.viewportHeights[String(width)] ?? Math.round(width * 0.625) }
}

/** The readiness wait settings: config.json, with --ready-cap-ms to raise or lower the cap. */
export function readySettings(capMs) {
    return { ...config.ready, ...(Number(capMs) > 0 ? { capMs: Number(capMs) } : {}) }
}

/**
 * The screenshot's stable hash: the same pixels with every volatile region
 * (lib/ready.mjs VOLATILE_SELECTOR) painted over, so live data, clocks and
 * maps do not make an unchanged screen look changed. Without volatile
 * regions it is the screenshot's own hash.
 */
async function stableHash(page, pngBuffer) {
    const volatile = page.locator(VOLATILE_SELECTOR)
    if ((await volatile.count()) === 0) return sha256(pngBuffer)
    const masked = await page.screenshot({
        fullPage: true,
        animations: "disabled",
        caret: "hide",
        mask: [volatile],
        maskColor: "#ff00ff",
    })
    return sha256(masked)
}

/** Loads one URL at one width; waits until it is ready; screenshot + measurement + error capture. */
export async function shootOne(
    context,
    { url, width, png, json, state = null, ready = readySettings(), extra = {}, inspect, fold = false },
) {
    const page = await context.newPage()
    await page.setViewportSize(viewportFor(width))
    const network = trackNetwork(page)
    const pageErrors = []
    const consoleErrors = []
    const failedRequests = []
    page.on("pageerror", (error) => pageErrors.push(String(error?.message ?? error).split("\n")[0]))
    page.on("console", (message) => {
        if (message.type() === "error") consoleErrors.push(message.text().split("\n")[0])
    })
    page.on("requestfailed", (request) => {
        const reason = request.failure()?.errorText ?? "failed"
        if (reason.includes("ERR_ABORTED")) return
        failedRequests.push(`${request.method()} ${request.url()} - ${reason}`)
    })
    page.on("response", (response) => {
        if (response.status() >= 500)
            failedRequests.push(
                `${response.request().method()} ${response.url()} - HTTP ${response.status()}`,
            )
    })
    let status = 0
    let measure = null
    let inspected
    let readiness = null
    let stable = null
    try {
        const response = await page.goto(url, { waitUntil: "load", timeout: 30_000 })
        status = response?.status() ?? (url.startsWith("file:") ? 200 : 0)
        readiness = await waitUntilReady(page, network, { ...ready, state })
        measure = await page.evaluate(probePage)
        if (inspect) inspected = await page.evaluate(inspect)
        mkdirSync(path.dirname(png), { recursive: true })
        const buffer = await page.screenshot({
            path: png,
            fullPage: true,
            animations: "disabled",
            caret: "hide",
        })
        stable = await stableHash(page, buffer)
        // --fold: the first screenful alone, beside the full page (<name>.fold.png).
        if (fold) {
            await page.evaluate(() => window.scrollTo(0, 0))
            await page.screenshot({
                path: png.replace(/\.png$/, ".fold.png"),
                fullPage: false,
                animations: "disabled",
                caret: "hide",
            })
        }
    } catch (error) {
        pageErrors.push(`navigation failed: ${String(error?.message ?? error).split("\n")[0]}`)
    } finally {
        await page.close()
    }
    const record = {
        url,
        width,
        status,
        pageErrors,
        consoleErrors,
        failedRequests,
        ready: readiness,
        stableHash: stable,
        measure,
        ...(inspected !== undefined ? { images: inspected } : {}),
        ...extra,
    }
    writeJson(json, record)
    return { ...record, png, sha256: sha256File(png) }
}

/** One line naming the screen when the readiness cap was hit; undefined otherwise. */
export function readyWarning(name, readiness) {
    if (!readiness?.timedOut) return undefined
    return `${name}: not ready after ${(readiness.ms / 1000).toFixed(1)}s, shot anyway (still pending: ${readiness.pending.join("; ")}). Set data-design-ready="false" until the screen is done, or raise --ready-cap-ms.`
}

function directionIds(paths) {
    if (!existsSync(paths.directions)) return []
    return readdirSync(paths.directions, { withFileTypes: true })
        .filter(
            (entry) =>
                entry.isDirectory() && existsSync(path.join(paths.directions, entry.name, "direction.json")),
        )
        .map((entry) => entry.name)
        .sort()
}

/** The screens each direction must draw: plan.json's mock list, else every html file. */
export function directionScreens(paths, id) {
    const plan = readJson(paths.plan, null)
    if (plan?.mock?.length) return plan.mock
    return readdirSync(path.join(paths.directions, id))
        .filter((file) => file.endsWith(".html"))
        .map((file) => ({
            id: file.replace(/\.html$/, ""),
            widths: [config.widths.phone, config.widths.desktop],
        }))
}

/**
 * The widths a spec mockup was drawn for: its own
 * <meta name="design-widths" content="390"> if it has one, else the widths
 * plan.json mocked it at, else every width of the screen. A width with no
 * mockup is shown to the reviewer as "no spec at this width", never as the
 * other width's mockup stretched.
 */
export function specWidths(paths, screen, file) {
    const meta = readFileSync(file, "utf8").match(
        /<meta\s+name=["']design-widths["']\s+content=["']([^"']+)["']/i,
    )
    if (meta) {
        const widths = meta[1]
            .split(/[\s,]+/)
            .map(Number)
            .filter((width) => screen.widths.includes(width))
        if (widths.length > 0) return widths
    }
    const planned = readJson(paths.plan, null)?.mock?.find((entry) => entry.id === screen.id)
    const widths = (planned?.widths ?? []).filter((width) => screen.widths.includes(width))
    return widths.length > 0 ? widths : screen.widths
}

export async function shootDirections(root, { browser, ready = readySettings(), fold = false } = {}) {
    const paths = designPaths(root)
    const ids = directionIds(paths)
    if (ids.length === 0)
        throw new Error("no directions yet: write design/directions/<a|b|c>/direction.json and its mockups")
    const ownBrowser = browser === undefined
    browser ??= await openBrowser(root)
    const context = await browser.newContext()
    const results = []
    try {
        for (const id of ids) {
            const dir = path.join(paths.directions, id)
            for (const screen of directionScreens(paths, id)) {
                const file = path.join(dir, `${screen.id}.html`)
                for (const width of screen.widths) {
                    const name = shotName(screen.id, width)
                    if (!existsSync(file)) {
                        results.push({ direction: id, screen: screen.id, width, missing: true })
                        continue
                    }
                    const shot = await shootOne(context, {
                        url: pathToFileURL(file).href,
                        width,
                        png: path.join(dir, "shots", `${name}.png`),
                        json: path.join(dir, "shots", `${name}.json`),
                        ready,
                        fold,
                        extra: { direction: id, screen: screen.id },
                    })
                    results.push({
                        direction: id,
                        screen: screen.id,
                        width,
                        sha256: shot.sha256,
                        warning: readyWarning(`design/directions/${id}/${name}`, shot.ready),
                    })
                }
            }
        }
    } finally {
        await context.close()
        if (ownBrowser) await browser.close()
    }
    writeDirectionsIndex(paths, ids)
    return results
}

const escapeHtml = (value) =>
    String(value ?? "").replace(
        /[&<>"]/g,
        (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    )

/** design/directions/index.html: the directions side by side, no server needed. */
export function writeDirectionsIndex(paths, ids) {
    const choice = readJson(paths.choice, null)
    const columns = ids
        .map((id) => {
            const direction = readJson(path.join(paths.directions, id, "direction.json"), {})
            const shotsDir = path.join(paths.directions, id, "shots")
            const images = existsSync(shotsDir)
                ? readdirSync(shotsDir)
                      .filter((file) => file.endsWith(".png"))
                      .sort()
                      .map(
                          (file) =>
                              `<figure><img src="${id}/shots/${file}" alt="${escapeHtml(direction.name)} ${file.replace(/\.png$/, "")}"><figcaption>${file.replace(/\.png$/, "")}</figcaption></figure>`,
                      )
                      .join("\n")
                : ""
            const chosen = choice?.chosen === id ? ` <strong>(chosen)</strong>` : ""
            return `<section><h2>${escapeHtml(direction.name ?? id)}${chosen}</h2><p>${escapeHtml(direction.idea)}</p>${images}</section>`
        })
        .join("\n")
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Design directions</title>
<style>body{margin:0;padding:24px;font:14px/1.45 system-ui,sans-serif;background:#f4f4f2;color:#16161a}
main{display:grid;grid-template-columns:repeat(${Math.max(ids.length, 1)},minmax(0,1fr));gap:24px}
h2{font-size:17px;margin:0 0 4px}p{margin:0 0 16px;color:#55555c}figure{margin:0 0 16px}
img{width:100%;border:1px solid #d9d9d4;border-radius:8px;background:#fff}figcaption{font:12px ui-monospace,monospace;color:#55555c}</style>
</head><body><main>${columns}</main></body></html>\n`
    writeFileSync(paths.directionsIndex, html)
}

/**
 * Every email the app can send, rendered with invented sample data by the
 * functions' render script (firebase/functions/scripts/render-emails.ts).
 * Returns { brand, messages } or { error }; { skipped } when the tree has no
 * functions to render from.
 */
export function renderEmails(root, { siteUrl, brandFile } = {}) {
    const functions = path.join(root, "firebase", "functions")
    const script = path.join(functions, "scripts", "render-emails.ts")
    if (!existsSync(script))
        return { skipped: "this tree has no firebase/functions/scripts/render-emails.ts" }
    const args = ["--import", "tsx", script, "--site-url", siteUrl]
    if (brandFile) args.push("--brand", brandFile)
    const result = spawnSync(process.execPath, args, {
        cwd: functions,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
    })
    if (result.status !== 0) {
        const line = `${result.stderr}`.split("\n").find((text) => /error/i.test(text)) ?? result.stderr
        return { error: `the emails could not be rendered: ${String(line).trim().slice(0, 300)}` }
    }
    try {
        return JSON.parse(result.stdout)
    } catch {
        return { error: "the email render script did not print JSON" }
    }
}

/** Images in the rendered email: whether each loaded and its alt (absent is null). */
function inspectImages() {
    return [...document.images].map((image) => ({
        src: image.getAttribute("src"),
        alt: image.getAttribute("alt"),
        loaded: image.complete && image.naturalWidth > 0,
    }))
}

/**
 * Shoots each email at phone and desktop width, light and dark, into the
 * shots folder as email-<id>-<width>[-dark].png/json, with the HTML and the
 * plain-text part beside them (email-<id>.html, email-<id>.txt), and writes
 * emails.json (subjects, codes, brand) for design:check (E1-E8).
 */
export async function shootEmails(root, { browser, siteUrl, rendered, only } = {}) {
    const paths = designPaths(root)
    rendered ??= renderEmails(root, { siteUrl })
    const index = { at: new Date().toISOString(), siteUrl: siteUrl ?? null }
    if (rendered.skipped || rendered.error) {
        writeJson(path.join(paths.shots, "emails.json"), { ...index, ...rendered, messages: [] })
        return { ...rendered, shots: {} }
    }
    const ownBrowser = browser === undefined
    browser ??= await openBrowser(root)
    const contexts = {
        light: await browser.newContext({ colorScheme: "light" }),
        dark: await browser.newContext({ colorScheme: "dark" }),
    }
    const shots = {}
    const messages = []
    try {
        for (const message of rendered.messages) {
            const base = `email-${message.id}`
            messages.push({
                id: message.id,
                kind: message.kind,
                subject: message.subject,
                ...(message.code !== undefined ? { code: message.code } : {}),
                html: `${base}.html`,
                text: `${base}.txt`,
            })
            if (only && !only.includes(base)) continue
            const html = path.join(paths.shots, `${base}.html`)
            mkdirSync(paths.shots, { recursive: true })
            writeFileSync(html, message.html)
            writeFileSync(path.join(paths.shots, `${base}.txt`), message.text)
            for (const width of [config.widths.phone, config.widths.desktop]) {
                for (const scheme of ["light", "dark"]) {
                    const name = `${base}-${width}${scheme === "dark" ? "-dark" : ""}`
                    const shot = await shootOne(contexts[scheme], {
                        url: pathToFileURL(html).href,
                        width,
                        png: path.join(paths.shots, `${name}.png`),
                        json: path.join(paths.shots, `${name}.json`),
                        inspect: inspectImages,
                        extra: { email: message.id, screen: base, scheme },
                    })
                    shots[name] = {
                        email: message.id,
                        width,
                        scheme,
                        png: path.relative(root, shot.png),
                        sha256: shot.sha256 ?? null,
                    }
                }
            }
        }
    } finally {
        await contexts.light.close()
        await contexts.dark.close()
        if (ownBrowser) await browser.close()
    }
    writeJson(path.join(paths.shots, "emails.json"), { ...index, brand: rendered.brand, messages })
    return { shots, messages }
}

function stateUrl(url, state) {
    return `${url}${url.includes("?") ? "&" : "?"}__state=${state}`
}

export async function shootRoutes(
    root,
    {
        baseUrl,
        only,
        browser,
        identityCheck = true,
        emails = true,
        ready = readySettings(),
        fold = false,
        surfaces = true,
    } = {},
) {
    const paths = designPaths(root)
    const brief = readBrief(paths)
    if (brief.error) throw new Error(brief.error)
    const screens = normaliseScreens(brief.front).filter((screen) => !only || only.includes(screen.id))
    baseUrl ??= process.env.BRIEF_BASE_URL ?? defaultBaseUrl(root)
    if (identityCheck) {
        const problem = await probeDevStackIdentity(baseUrl, root)
        if (problem !== undefined) throw new Error(problem)
    }
    const ownBrowser = browser === undefined
    browser ??= await openBrowser(root)
    const signedOut = await browser.newContext()
    let signedIn
    const notes = []
    const warnings = []
    const manifestPath = path.join(paths.shots, "manifest.json")
    const previous = only ? readJson(manifestPath, { shots: {} }) : { shots: {} }
    const shots = { ...previous.shots }
    try {
        if (screens.some((screen) => screen.signedIn)) {
            signedIn = await browser.newContext()
            const blocked = await signInSandboxUser(signedIn, baseUrl)
            if (blocked !== undefined) {
                notes.push(`signed-in screens were shot signed out: ${blocked}`)
                await signedIn.close()
                signedIn = undefined
            }
        }
        for (const screen of screens) {
            const context = screen.signedIn && signedIn ? signedIn : signedOut
            const url = new URL(screen.url, baseUrl).toString()
            for (const width of screen.widths) {
                for (const state of [undefined, ...screen.states]) {
                    const name = shotName(screen.id, width, state)
                    const shot = await shootOne(context, {
                        url: state ? stateUrl(url, state) : url,
                        width,
                        png: path.join(paths.shots, `${name}.png`),
                        json: path.join(paths.shots, `${name}.json`),
                        state: state ?? null,
                        ready,
                        fold,
                        extra: { screen: screen.id, state: state ?? null },
                    })
                    const warning = readyWarning(name, shot.ready)
                    if (warning) warnings.push(warning)
                    if (!state && screen.route === "/" && shot.measure?.primaries?.[0]?.href) {
                        const target = new URL(shot.measure.primaries[0].href, url)
                        let targetStatus = null
                        if (target.origin === new URL(baseUrl).origin) {
                            try {
                                targetStatus = (
                                    await signedOut.request.get(target.toString(), { timeout: 15_000 })
                                ).status()
                            } catch {
                                targetStatus = 0
                            }
                        }
                        shot.primaryTarget = { url: target.toString(), status: targetStatus }
                        writeJson(path.join(paths.shots, `${name}.json`), {
                            ...readJson(path.join(paths.shots, `${name}.json`)),
                            primaryTarget: shot.primaryTarget,
                        })
                    }
                    shots[name] = {
                        screen: screen.id,
                        width,
                        state: state ?? null,
                        png: path.relative(root, shot.png),
                        sha256: shot.sha256 ?? null,
                        stableHash: shot.stableHash ?? null,
                        status: shot.status,
                        readyMs: shot.ready?.ms ?? null,
                    }
                }
            }
        }
        // The spec mockups, measured the same way, for the structure comparison (D11).
        const specContext = await browser.newContext()
        try {
            for (const screen of screens) {
                const file = path.join(paths.spec, `${screen.id}.html`)
                if (!existsSync(file)) continue
                const drawn = specWidths(paths, screen, file)
                for (const width of screen.widths) {
                    const name = shotName(screen.id, width)
                    if (!drawn.includes(width)) {
                        // No mockup at this width: leave no stale shot that a review pack could pass off as one.
                        rmSync(path.join(paths.specShots, `${name}.png`), { force: true })
                        rmSync(path.join(paths.specShots, `${name}.json`), { force: true })
                        continue
                    }
                    await shootOne(specContext, {
                        url: pathToFileURL(file).href,
                        width,
                        png: path.join(paths.specShots, `${name}.png`),
                        json: path.join(paths.specShots, `${name}.json`),
                        ready,
                        extra: { screen: screen.id },
                    })
                }
            }
        } finally {
            await specContext.close()
        }
        // The starter's own surfaces (sign-in, code entry, console kit,
        // checkout) at both widths, for D15 and D2-D5: they wear the theme too.
        // `--only surfaces` re-shoots just these; `--no-surfaces` skips them.
        if (surfaces && (!only || only.includes("surfaces"))) {
            const surfaceDir = path.join(paths.shots, "surfaces")
            rmSync(surfaceDir, { recursive: true, force: true })
            for (const entry of config.surfaces ?? []) {
                // A tree that does not serve the starter's routes (a static
                // fixture, a stack without the web app) has no such surface.
                let served = 0
                try {
                    served = (
                        await signedOut.request.get(new URL(entry.url, baseUrl).toString(), {
                            timeout: 15_000,
                        })
                    ).status()
                } catch {
                    served = 0
                }
                if (served === 0 || served === 404) {
                    notes.push(`starter surface ${entry.id} not shot: ${entry.url} is not served here`)
                    continue
                }
                for (const width of [config.widths.phone, config.widths.desktop]) {
                    const name = shotName(entry.id, width)
                    const shot = await shootOne(signedOut, {
                        url: new URL(entry.url, baseUrl).toString(),
                        width,
                        png: path.join(surfaceDir, `${name}.png`),
                        json: path.join(surfaceDir, `${name}.json`),
                        ready,
                        fold,
                        extra: { screen: entry.id, surface: entry.surface },
                    })
                    const warning = readyWarning(`surfaces/${name}`, shot.ready)
                    if (warning) warnings.push(warning)
                }
            }
        }
        // Every email the app can send (E1-E8). `--only` re-shoots them when it names "emails".
        if (emails && (!only || only.includes("emails"))) {
            const result = await shootEmails(root, { browser, siteUrl: baseUrl })
            if (result.skipped) notes.push(`emails not shot: ${result.skipped}`)
            if (result.error) notes.push(result.error)
            Object.assign(shots, result.shots)
        }
    } finally {
        await signedOut.close()
        if (signedIn) await signedIn.close()
        if (ownBrowser) await browser.close()
    }
    writeJson(manifestPath, { at: new Date().toISOString(), baseUrl, notes, warnings, shots })
    return { shots, notes, warnings }
}

if (isEntrypoint(import.meta.url)) {
    const options = parseArgs(process.argv.slice(2), ["no-identity-check", "fold", "no-surfaces"])
    const root = path.resolve(options.root ?? process.cwd())
    const started = Date.now()
    try {
        const ready = readySettings(options["ready-cap-ms"])
        if (options._[0] === "directions") {
            const results = await shootDirections(root, { ready, fold: options.fold === true })
            const missing = results.filter((result) => result.missing)
            for (const entry of missing)
                log(`missing: design/directions/${entry.direction}/${entry.screen}.html`)
            for (const entry of results) if (entry.warning) log(`warning: ${entry.warning}`)
            log(
                `shot ${results.length - missing.length} mockup screens; open design/directions/index.html to compare.`,
            )
        } else {
            const { shots, notes, warnings } = await shootRoutes(root, {
                baseUrl: options["base-url"],
                only: options.only ? options.only.split(",") : undefined,
                identityCheck: !options["no-identity-check"],
                ready,
                fold: options.fold === true,
                surfaces: !options["no-surfaces"],
            })
            for (const note of notes) log(`note: ${note}`)
            for (const warning of warnings) log(`warning: ${warning}`)
            log(
                `shot ${Object.keys(shots).length} screens into .dev/design/shots/ in ${((Date.now() - started) / 1000).toFixed(1)}s.`,
            )
        }
    } catch (error) {
        failExit(error instanceof Error ? error.message : String(error))
    }
}
