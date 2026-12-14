// The starter passes its own design checks out of the box. Every signed-out
// starter page and every kit gallery (the console kit, the app chrome, the
// marketing sections, the theme, the orders exemplar) is shot from the built
// web app (web/app/dist) the way design:shoot shoots a project, and the
// per-screen blocking checks run on the result: D2 overflow, D3 page errors,
// D4 contrast, D5 placeholder text, D9 phone targets. D13 (kernel safety)
// runs the real scripts on this tree. The other blocking checks judge a
// project's own brief, brand and reviews (D1, D6, D7, D8, D14), which an
// untouched starter does not have yet.
//
// Needs a build: npm --workspace web/app run build (CI runs this after
// "Build app"). Skips without one locally; fails without one in CI.
// SHOW=1 prints every finding.

import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import { resolveChromiumExecutablePath } from "../../brief/chromium.mjs"
import { loadShots } from "../check.mjs"
import {
    checkContrast,
    checkOverflow,
    checkPageErrors,
    checkPlaceholders,
    checkTargets,
    loadPlaceholderWords,
    runKernelSafety,
} from "../lib/checks.mjs"
import { DESIGN_SCRIPTS_DIR, KERNEL_ROOT, config, loadChromium, loadSharp, shotName } from "../lib/common.mjs"
import { readyWarning, shootOne } from "../shoot.mjs"
import { NOT_APPLICABLE, isDerivedProject } from "../../lib/kernel-only.mjs"

const DIST = path.join(KERNEL_ROOT, "web", "app", "dist")
const chromiumPath = resolveChromiumExecutablePath()
const noBrowser = chromiumPath === undefined && !process.env.BRIEF_BROWSER_CDP_URL
const noBuild = !existsSync(path.join(DIST, "index.html"))
// Kernel-only (scripts/lib/kernel-only.mjs): a project built from the starter
// is no longer the untouched starter. Its brand recolours the kit galleries,
// and its own screens are judged by design:check (D1-D15, with the owner's
// acceptances), which is the gate that holds its production deploys.
const derived = isDerivedProject(KERNEL_ROOT)
if (derived) {
    console.log(`starter.test.mjs: ${NOT_APPLICABLE}`)
    test(NOT_APPLICABLE, () => {})
}
if (!derived && noBuild && process.env.CI)
    throw new Error("web/app/dist is missing: build the web app before this test")
const skip = derived
    ? NOT_APPLICABLE
    : noBrowser
      ? "no Chromium on this machine"
      : noBuild
        ? "no web/app/dist (npm --workspace web/app run build)"
        : false

/** Every signed-out page the starter ships, and the kit galleries. */
const SCREENS = [
    { id: "home", url: "/" },
    { id: "landing", url: "/landing" },
    { id: "signin", url: "/login" },
    { id: "signup", url: "/signup" },
    { id: "forgot-password", url: "/forgot-password" },
    { id: "checkout-success", url: "/checkout/success" },
    { id: "checkout-cancelled", url: "/checkout/cancelled" },
    { id: "theme", url: "/theme" },
    { id: "kit-console", url: "/theme/console" },
    { id: "kit-app-chrome", url: "/theme/app" },
    { id: "kit-marketing", url: "/theme/marketing" },
    { id: "kit-orders", url: "/theme/orders" },
]

const TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
    ".woff2": "font/woff2",
    ".txt": "text/plain",
    ".xml": "application/xml",
}

/** The built app with an SPA fallback; the API answers as a signed-out session would. */
function serveDist() {
    const server = createServer((request, response) => {
        const url = new URL(request.url, "http://localhost")
        if (url.pathname.startsWith("/api/")) {
            response
                .writeHead(200, { "content-type": "application/json" })
                .end(JSON.stringify({ data: null }))
            return
        }
        let file = path.join(DIST, decodeURIComponent(url.pathname))
        if (!file.startsWith(DIST) || !existsSync(file) || url.pathname.endsWith("/"))
            file = path.join(DIST, "index.html")
        response
            .writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" })
            .end(readFileSync(file))
    })
    return new Promise((resolve) =>
        server.listen(0, "127.0.0.1", () =>
            resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` }),
        ),
    )
}

describe("the untouched starter passes its own blocking design checks", { skip }, () => {
    let browser
    let site
    let dir
    const warnings = []
    let shots = []

    before(async () => {
        dir = mkdtempSync(path.join(tmpdir(), "design-starter-"))
        site = await serveDist()
        browser = await loadChromium().launch({ headless: true, executablePath: chromiumPath })
        const context = await browser.newContext()
        try {
            for (const screen of SCREENS) {
                for (const width of [config.widths.phone, config.widths.desktop]) {
                    const name = shotName(screen.id, width)
                    const shot = await shootOne(context, {
                        url: `${site.baseUrl}${screen.url}`,
                        width,
                        png: path.join(dir, `${name}.png`),
                        json: path.join(dir, `${name}.json`),
                        extra: { screen: screen.id, state: null },
                    })
                    const warning = readyWarning(name, shot.ready)
                    if (warning) warnings.push(warning)
                }
            }
        } finally {
            await context.close()
        }
        shots = loadShots(dir)
    })

    after(async () => {
        await browser?.close()
        site?.server.close()
        if (process.env.KEEP) console.log(`[starter shots] ${dir}`)
        else if (dir) rmSync(dir, { recursive: true, force: true })
    })

    const expectNone = (id, result) => {
        if (process.env.SHOW) console.log(id, JSON.stringify(result.failures, null, 1))
        assert.deepEqual(
            result.failures.map(
                (failure) => `${failure.screen} ${failure.width}: ${failure.element ?? ""} ${failure.detail}`,
            ),
            [],
            `${id} blocks on the starter itself`,
        )
    }

    test("every page renders and settles", () => {
        assert.equal(shots.length, SCREENS.length * 2)
        for (const shot of shots) assert.ok(shot.measure, `${shot.screen} ${shot.width} did not render`)
        assert.deepEqual(warnings, [])
    })
    test("D2 no overflow", () => expectNone("D2", checkOverflow({ shots })))
    test("D3 no page errors", () => expectNone("D3", checkPageErrors({ shots })))
    test("D4 contrast", async () => expectNone("D4", await checkContrast({ shots, sharp: loadSharp() })))
    test("D5 no placeholder text", () =>
        expectNone(
            "D5",
            checkPlaceholders({
                shots,
                words: loadPlaceholderWords(path.join(DESIGN_SCRIPTS_DIR, "placeholder-words.txt")),
            }),
        ))
    test("D9 phone targets", () => expectNone("D9", checkTargets({ shots })))
    test("D13 kernel safety on this tree", () => expectNone("D13", runKernelSafety(KERNEL_ROOT)))
})
