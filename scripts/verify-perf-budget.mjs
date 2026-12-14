#!/usr/bin/env node
// Initial-load performance budget for the signed-out pages, measured on a
// PRODUCTION build in a real browser — no dev stack, no network beyond the
// page's own third-party requests.
//
// Every app built on the starter inherited a ~1 MB entry stylesheet and six
// render-blocking Google Fonts stylesheets for other templates' faces, and
// nothing in the flow noticed. This gate does: per page in perf-budget.json
// it fails when
//   - compressed JS, CSS or total transfer (HTML + CSS + JS + fonts, text
//     brotli-compressed the way the platform serves it) exceeds the budget;
//   - the initial HTML has more render-blocking requests than allowed
//     (stylesheets and classic scripts in <head>), or any cross-origin one;
//   - a Google Fonts stylesheet is requested for a family the page never
//     draws (no loaded face for it);
//   - a JS or CSS file built from ANOTHER template's views loads (the
//     active pack's template root comes from packs/active.json, as in
//     web/app/vite.config.ts).
// The breakdown prints on every run (and always on failure).
//
//   node scripts/verify-perf-budget.mjs [--dist <dir built with --manifest>]
//
// Without --dist it builds web/app into a temp dir with a Vite manifest
// (needs `npm --workspace web/app run codegen` done, as the build does).
// Browser: playwright-core from the functions workspace + system Chromium
// (DOCUMENTS_CHROMIUM_PATH or the known paths), or BRIEF_BROWSER_CDP_URL.

import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { brotliCompressSync, constants as zlibConstants } from "node:zlib"
import { resolveChromiumExecutablePath } from "./brief/chromium.mjs"
import { NOT_APPLICABLE_CUSTOM_WEB_APP, hasCustomWebApp } from "./lib/kernel-only.mjs"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const config = JSON.parse(readFileSync(path.join(rootDir, "perf-budget.json"), "utf8"))
const budgets = config.budgets

// ---------------------------------------------------------------- template roots (mirrors vite.config.ts)

function readJson(file) {
    return JSON.parse(readFileSync(file, "utf8"))
}
function normalizeTemplateRoot(homeViewDir) {
    const normalized = homeViewDir.replace(/\\/g, "/").replace(/^\.?\/*/, "")
    const appRelative = normalized.startsWith("web/app/") ? normalized.slice("web/app/".length) : normalized
    return appRelative.startsWith("src/View/") ? appRelative.replace(/\/+$/, "") : undefined
}
export function templateRoots(packsDir) {
    const catalogs = new Map()
    for (const entry of readdirSync(packsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        try {
            const catalog = readJson(path.join(packsDir, entry.name, "catalog.json"))
            if (typeof catalog.key === "string") catalogs.set(catalog.key, catalog)
        } catch {
            // missing/invalid catalogs are not templates
        }
    }
    const resolve = (key, stack = new Set()) => {
        const catalog = catalogs.get(key)
        if (!catalog || stack.has(key)) return undefined
        if (typeof catalog.homeViewDir === "string") return normalizeTemplateRoot(catalog.homeViewDir)
        if (typeof catalog.remixOf === "string") return resolve(catalog.remixOf, new Set([...stack, key]))
        return undefined
    }
    const roots = new Set()
    for (const key of catalogs.keys()) {
        const root = resolve(key)
        if (root) roots.add(root)
    }
    let activeKey
    try {
        activeKey = readJson(path.join(packsDir, "active.json")).key
    } catch {
        activeKey = undefined
    }
    return { roots, active: activeKey ? resolve(activeKey) : undefined, activeKey }
}

/** Manifest file → the source it was built from, for entry/dynamic chunks and their CSS. */
export function sourcesByFile(manifest) {
    const map = new Map()
    for (const entry of Object.values(manifest)) {
        if (typeof entry.src !== "string") continue
        map.set(entry.file, entry.src)
        for (const css of entry.css ?? []) if (!map.has(css)) map.set(css, entry.src)
    }
    return map
}

// Template roots that are also kernel surfaces (sign-in, site pages): never
// "another template" (same set as vite.config.ts nonScopableTemplateRoots).
const SHARED_TEMPLATE_ROOTS = new Set(["src/View/LoginPage", "src/View/Site"])

/** Sources under another template's root (the active root and shared views are fine). */
export function foreignTemplateSource(source, { roots, active }) {
    for (const root of roots) {
        if (SHARED_TEMPLATE_ROOTS.has(root)) continue
        if (root === active || (active && (root.startsWith(`${active}/`) || active.startsWith(`${root}/`))))
            continue
        if (source === root || source.startsWith(`${root}/`)) return root
    }
    return undefined
}

/** Render-blocking requests in an HTML document's <head>. */
export function renderBlocking(html, origin) {
    const head = html.split(/<\/head>/i)[0]
    const blocking = []
    for (const tag of head.match(/<link\b[^>]*>/gi) ?? []) {
        if (!/rel=["']?stylesheet/i.test(tag) || /media=["']?print/i.test(tag)) continue
        blocking.push(/href=["']([^"']+)/i.exec(tag)?.[1] ?? "?")
    }
    for (const tag of head.match(/<script\b[^>]*>/gi) ?? []) {
        if (!/\bsrc=/i.test(tag) || /\b(async|defer)\b/i.test(tag) || /type=["']?module/i.test(tag)) continue
        blocking.push(/src=["']([^"']+)/i.exec(tag)?.[1] ?? "?")
    }
    const crossOrigin = blocking.filter((url) => /^(https?:)?\/\//i.test(url) && !url.startsWith(origin))
    return { blocking, crossOrigin }
}

/** Families named by a Google Fonts css2 URL. */
export function googleFamilies(url) {
    return [...new URL(url).searchParams.getAll("family")].map((spec) =>
        spec.split(":")[0].replace(/\+/g, " "),
    )
}

const short = (url) => (url.length > 70 ? `${url.slice(0, 67)}...` : url)

// ---------------------------------------------------------------- build + serve

const TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".webmanifest": "application/manifest+json",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
}

function serve(dist) {
    return new Promise((resolve) => {
        const server = createServer(async (request, response) => {
            const urlPath = decodeURIComponent((request.url ?? "/").split("?")[0])
            const relative = urlPath.replace(/^\/+/, "")
            const candidates =
                relative === "" || relative.endsWith("/") ? [`${relative}index.html`] : [relative]
            if (!path.extname(relative)) candidates.push("index.html")
            for (const candidate of candidates) {
                const file = path.join(dist, candidate)
                if (!file.startsWith(dist)) break
                try {
                    const body = await readFile(file)
                    response.writeHead(200, {
                        "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
                    })
                    response.end(body)
                    return
                } catch {
                    // next candidate
                }
            }
            response.writeHead(404)
            response.end()
        })
        server.listen(0, "127.0.0.1", () => resolve(server))
    })
}

function compressedSize(body, contentType) {
    if (/^(text\/|application\/(javascript|json|manifest\+json)|image\/svg)/.test(contentType ?? "")) {
        return brotliCompressSync(body, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 } }).length
    }
    return body.length
}

async function main() {
    const args = process.argv.slice(2)
    // The budget measures the starter's Vite app (docs/project-checks.md). A
    // project whose web/app builds its own app (a game's own build script)
    // has no such app to measure: pass, saying why.
    if (!args.includes("--dist") && hasCustomWebApp(rootDir)) {
        console.log(`perf-budget: ${NOT_APPLICABLE_CUSTOM_WEB_APP}`)
        return
    }
    const distIndex = args.indexOf("--dist")
    let dist = distIndex === -1 ? undefined : path.resolve(args[distIndex + 1])
    let tempDir
    if (!dist) {
        tempDir = mkdtempSync(path.join(tmpdir(), "perf-budget-"))
        dist = path.join(tempDir, "dist")
        console.log("perf-budget: building web/app (production, with manifest)...")
        execFileSync("npx", ["vite", "build", "--manifest", "--outDir", dist, "--emptyOutDir"], {
            cwd: path.join(rootDir, "web", "app"),
            stdio: ["ignore", "ignore", "inherit"],
        })
    }
    const manifestPath = path.join(dist, ".vite", "manifest.json")
    if (!existsSync(manifestPath)) {
        console.error(
            `perf-budget: ${manifestPath} missing — build with \`vite build --manifest\` or omit --dist`,
        )
        process.exit(2)
    }
    const sources = sourcesByFile(readJson(manifestPath))
    const templates = templateRoots(path.join(rootDir, "packs"))

    let chromium
    try {
        chromium = createRequire(path.join(rootDir, "firebase", "functions", "package.json"))(
            "playwright-core",
        ).chromium
    } catch {
        console.error("perf-budget: playwright-core is not installed (npm install)")
        process.exit(2)
    }
    let browser
    if (process.env.BRIEF_BROWSER_CDP_URL) {
        browser = await chromium.connectOverCDP(process.env.BRIEF_BROWSER_CDP_URL)
    } else {
        const executablePath = resolveChromiumExecutablePath()
        if (!executablePath) {
            console.error(
                "perf-budget: no Chromium found — set DOCUMENTS_CHROMIUM_PATH to an installed Chrome/Chromium",
            )
            process.exit(2)
        }
        browser = await chromium.launch({ headless: true, executablePath })
    }
    const server = await serve(dist)
    const origin = `http://127.0.0.1:${server.address().port}`
    const failures = []
    try {
        for (const page of config.pages) {
            const context = await browser.newContext()
            const tab = await context.newPage()
            const pending = []
            const rows = []
            const googleCss = []
            tab.on("response", (response) => {
                pending.push(
                    (async () => {
                        const url = response.url()
                        const type = response.request().resourceType()
                        if (url.startsWith("https://fonts.googleapis.com/css")) googleCss.push(url)
                        if (!["document", "stylesheet", "script", "font"].includes(type)) return
                        let body
                        try {
                            body = await response.body()
                        } catch {
                            return
                        }
                        const size = url.startsWith(origin)
                            ? compressedSize(body, response.headers()["content-type"])
                            : Number(response.headers()["content-length"] ?? body.length)
                        rows.push({ url: url.replace(origin, ""), type, size })
                    })(),
                )
            })
            const navigation = await tab.goto(`${origin}${page.path}`, {
                waitUntil: "networkidle",
                timeout: 60_000,
            })
            await tab.waitForTimeout(500)
            await Promise.all(pending)
            const html = (await navigation.text()) ?? ""
            const loadedFamilies = await tab.evaluate(() =>
                [...document.fonts]
                    .filter((face) => face.status === "loaded")
                    .map((face) => face.family.replace(/^["']|["']$/g, "")),
            )
            await context.close()

            const sum = (type) =>
                rows
                    .filter((row) => (type ? row.type === type : true))
                    .reduce((total, row) => total + row.size, 0)
            const kb = (bytes) => Math.round(bytes / 1024)
            const js = sum("script")
            const css = sum("stylesheet")
            const total = sum()
            const { blocking, crossOrigin } = renderBlocking(html, origin)
            const pageFailures = []
            if (kb(js) > budgets.jsKb) pageFailures.push(`JS ${kb(js)} KB > ${budgets.jsKb} KB`)
            if (kb(css) > budgets.cssKb) pageFailures.push(`CSS ${kb(css)} KB > ${budgets.cssKb} KB`)
            if (kb(total) > budgets.totalKb)
                pageFailures.push(`total ${kb(total)} KB > ${budgets.totalKb} KB`)
            if (blocking.length > budgets.renderBlockingRequests) {
                pageFailures.push(
                    `${blocking.length} render-blocking requests > ${budgets.renderBlockingRequests}: ${blocking.map(short).join(", ")}`,
                )
            }
            if (crossOrigin.length > budgets.crossOriginRenderBlockingRequests) {
                pageFailures.push(`cross-origin render-blocking: ${crossOrigin.map(short).join(", ")}`)
            }
            for (const url of googleCss) {
                const unused = googleFamilies(url).filter((family) => !loadedFamilies.includes(family))
                if (unused.length > 0)
                    pageFailures.push(
                        `Google Fonts requested for families the page never draws: ${unused.join(", ")}`,
                    )
            }
            for (const row of rows) {
                const source = sources.get(row.url.replace(/^\//, ""))
                const foreign = source && foreignTemplateSource(source, templates)
                if (foreign)
                    pageFailures.push(
                        `${row.url} is built from another template (${foreign}; active pack: ${templates.activeKey})`,
                    )
            }

            console.log(
                `\n${page.name} (${page.path}): JS ${kb(js)}/${budgets.jsKb} KB, CSS ${kb(css)}/${budgets.cssKb} KB, total ${kb(total)}/${budgets.totalKb} KB, render-blocking ${blocking.length}/${budgets.renderBlockingRequests}`,
            )
            for (const row of [...rows].sort((a, b) => b.size - a.size)) {
                console.log(
                    `  ${String(kb(row.size)).padStart(5)} KB  ${row.type.padEnd(10)} ${row.url.slice(0, 110)}`,
                )
            }
            for (const failure of pageFailures) console.log(`  FAIL ${failure}`)
            failures.push(...pageFailures.map((failure) => `${page.name}: ${failure}`))
        }
    } finally {
        server.close()
        await browser.close()
        if (tempDir) rmSync(tempDir, { recursive: true, force: true })
    }
    if (failures.length > 0) {
        console.log(
            `\nperf-budget: FAIL (${failures.length}). Stay inside it (docs/performance.md): split code with lazy(), keep one theme's fonts, don't import template views from shared code. Raising perf-budget.json is a deliberate, commented change.`,
        )
        process.exit(1)
    }
    console.log("\nperf-budget: PASS")
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await main()
}
