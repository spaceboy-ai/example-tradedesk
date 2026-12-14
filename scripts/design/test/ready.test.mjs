// design:shoot waits until a screen is ready (lib/ready.mjs), and records a
// stable hash that ignores volatile regions. Each page here plays one case
// from the rideshare trial: data that arrives late behind a skeleton, a map
// that fetches its style before drawing, a screen that says when it is done,
// a live feed that never goes quiet, and a clock that changes every shot.
// Drives the machine's real Chromium; skips when none is available.

import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import { resolveChromiumExecutablePath } from "../../brief/chromium.mjs"
import { checkOverflow, checkTargets } from "../lib/checks.mjs"
import { loadChromium } from "../lib/common.mjs"
import { readySettings, readyWarning, shootOne } from "../shoot.mjs"

const chromiumPath = resolveChromiumExecutablePath()
const skip =
    chromiumPath === undefined && !process.env.BRIEF_BROWSER_CDP_URL ? "no Chromium on this machine" : false

const page = (body, script = "") =>
    `<!doctype html><html><head><meta charset="utf-8"><title>Fixture</title>
<style>body{margin:0;font:16px/1.4 system-ui,sans-serif;background:#fff;color:#111}main{padding:24px}
.skeleton{display:block;height:16px;width:240px;background:#eee;margin:8px 0}
.maplibregl-map{position:relative;width:340px;height:200px;background:#ddd}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}</style>
</head><body>${body}<script>${script}</script></body></html>`

const PAGES = {
    // Data behind a skeleton, fetched from a slow API (a cold function).
    "/slow-data": page(
        `<main><div id="list" aria-busy="true"><span class="skeleton"></span><span class="skeleton"></span></div></main>`,
        `const state = new URLSearchParams(location.search).get("__state")
         if (state !== "loading") fetch("/api/rides").then((r) => r.json()).then((rides) => {
             const list = document.getElementById("list")
             list.removeAttribute("aria-busy")
             list.innerHTML = rides.map((ride) => "<p>" + ride + "</p>").join("")
         })`,
    ),
    // A map that fetches its style, then creates its canvas and draws streets.
    "/map": page(
        `<main><div class="maplibregl-map" id="map"></div><p>Pickup at Rua Augusta</p></main>`,
        `fetch("/styles/positron").then((r) => r.json()).then((style) => {
             const canvas = document.createElement("canvas")
             canvas.width = 340; canvas.height = 200
             const g = canvas.getContext("2d")
             g.fillStyle = style.land; g.fillRect(0, 0, 340, 200)
             g.strokeStyle = style.road; g.lineWidth = 12
             g.beginPath(); g.moveTo(0, 100); g.lineTo(340, 100); g.stroke()
             document.getElementById("map").appendChild(canvas)
         })`,
    ),
    // The screen says when it is done.
    "/flag": page(
        `<main data-design-ready="false"><p id="text">Warming up</p></main>`,
        `setTimeout(() => {
             document.getElementById("text").textContent = "Driver is 3 minutes away"
             document.querySelector("main").setAttribute("data-design-ready", "true")
         }, 900)`,
    ),
    "/promise": page(
        `<main><p id="text">Warming up</p></main>`,
        `window.__designReady = new Promise((resolve) => setTimeout(() => {
             document.getElementById("text").textContent = "Fare locked at 9.40"
             resolve()
         }, 800))`,
    ),
    // Never says it is done: the cap is hit and the warning names the screen.
    "/never": page(`<main data-design-ready="false"><p>Still going</p></main>`),
    // A live feed that streams forever must not hold the shot.
    "/stream": page(
        `<main><p>Live dispatch</p><ul id="feed"></ul></main>`,
        `new EventSource("/events").onmessage = (event) => {
             document.getElementById("feed").insertAdjacentHTML("beforeend", "<li>" + event.data + "</li>")
         }`,
    ),
    // A clock and a moving car: volatile, so the stable hash ignores them.
    "/live": page(
        `<main><h1 id="title">Live board</h1>
         <p>Updated <span data-design-volatile style="display:inline-block;width:12ch">${"{now}"}</span></p>
         <div class="maplibregl-map"><canvas width="340" height="200" id="cars"></canvas></div></main>`,
        `const g = document.getElementById("cars").getContext("2d")
         g.fillStyle = "#2457a8"; g.fillRect((Date.now() % 300), 90, 12, 12)`,
    ),
    // The kit's visually hidden label and an inline button in a sentence.
    "/kit-bits": page(
        `<main><div role="status" aria-busy="false"><span class="sr">Loading your trips and receipts</span></div>
         <p style="font-size:13px">Sandbox mode, no email is sent. <button type="button" style="padding:0;border:0;background:none;font:inherit;color:#1f4fd1;text-decoration:underline">Skip as local dev user</button></p></main>`,
    ),
}

describe("design:shoot waits until the screen is ready", { skip }, () => {
    let browser
    let context
    let server
    let baseUrl
    let dir
    const shoot = (route, options = {}) =>
        shootOne(context, {
            url: `${baseUrl}${route}`,
            width: 390,
            png: path.join(dir, `${route.replace(/\W+/g, "-")}.png`),
            json: path.join(dir, `${route.replace(/\W+/g, "-")}.json`),
            ...options,
        })

    before(async () => {
        dir = mkdtempSync(path.join(tmpdir(), "design-ready-"))
        server = createServer((request, response) => {
            const url = new URL(request.url, "http://localhost")
            if (url.pathname === "/api/rides") {
                setTimeout(
                    () =>
                        response
                            .writeHead(200, { "content-type": "application/json" })
                            .end(JSON.stringify(["Pizza night 84.20", "Airport 31.00"])),
                    1500,
                )
                return
            }
            if (url.pathname === "/styles/positron") {
                setTimeout(
                    () =>
                        response
                            .writeHead(200, { "content-type": "application/json" })
                            .end(JSON.stringify({ land: "#efe7da", road: "#fdfaf4" })),
                    1200,
                )
                return
            }
            if (url.pathname === "/events") {
                response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" })
                const timer = setInterval(() => response.write(`data: car ${Date.now()}\n\n`), 200)
                request.on("close", () => clearInterval(timer))
                return
            }
            const html = PAGES[url.pathname]
            if (!html) return response.writeHead(404).end()
            response
                .writeHead(200, { "content-type": "text/html; charset=utf-8" })
                .end(html.replace("{now}", new Date().toISOString().slice(11, 23)))
        })
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
        baseUrl = `http://127.0.0.1:${server.address().port}`
        browser = await loadChromium().launch({ headless: true, executablePath: chromiumPath })
        context = await browser.newContext()
    })

    after(async () => {
        await context?.close()
        await browser?.close()
        server?.closeAllConnections?.()
        server?.close()
        if (dir) rmSync(dir, { recursive: true, force: true })
    })

    test("data behind a skeleton is in the shot, not the skeleton", async () => {
        const shot = await shoot("/slow-data")
        assert.equal(shot.ready.timedOut, false, shot.ready.pending.join("; "))
        assert.ok(shot.ready.ms >= 1400, `waited ${shot.ready.ms}ms for a 1.5s API`)
        assert.match(shot.measure.visibleText, /Pizza night 84\.20/)
    })

    test("the loading state is shot as a loading state, without waiting for the skeleton to go", async () => {
        const shot = await shoot("/slow-data?__state=loading", { state: "loading" })
        assert.equal(shot.ready.timedOut, false)
        assert.doesNotMatch(shot.measure.visibleText, /Pizza night/)
    })

    test("a map is shot after it fetched its style and drew", async () => {
        const shot = await shoot("/map")
        assert.equal(shot.ready.timedOut, false, shot.ready.pending.join("; "))
        assert.ok(shot.ready.ms >= 1100, `waited ${shot.ready.ms}ms for a 1.2s style`)
        const sharp = (await import("../lib/common.mjs")).loadSharp()
        if (sharp) {
            // The road drawn across the map is in the pixels.
            const { data } = await sharp(shot.png)
                .extract({ left: 100, top: 24 + 100 - 2, width: 4, height: 4 })
                .raw()
                .toBuffer({ resolveWithObject: true })
            assert.ok(
                data[0] > 240 && data[1] > 240,
                `expected the road's colour, got ${data[0]},${data[1]},${data[2]}`,
            )
        }
    })

    test("data-design-ready and window.__designReady are waited for", async () => {
        const flag = await shoot("/flag")
        assert.equal(flag.ready.timedOut, false)
        assert.match(flag.measure.visibleText, /Driver is 3 minutes away/)
        const promise = await shoot("/promise")
        assert.equal(promise.ready.timedOut, false)
        assert.match(promise.measure.visibleText, /Fare locked at 9\.40/)
    })

    test("an event stream that never ends does not hold the shot", async () => {
        const shot = await shoot("/stream")
        assert.equal(shot.ready.timedOut, false, shot.ready.pending.join("; "))
        assert.ok(shot.ready.ms < 5000)
    })

    test("a screen that never settles is shot at the cap, with a warning naming it", async () => {
        const shot = await shoot("/never", { ready: readySettings(1500) })
        assert.equal(shot.ready.timedOut, true)
        assert.ok(shot.ready.ms >= 1500 && shot.ready.ms < 4000)
        const warning = readyWarning("rider-home-390", shot.ready)
        assert.match(
            warning,
            /^rider-home-390: not ready after 1\.\ds, shot anyway \(still pending: data-design-ready="false" on main\)/,
        )
        assert.ok(shot.sha256, "the screenshot was still taken")
    })

    test("the same build shot twice: different pixels, the same stable hash; a real change moves it", async () => {
        const first = await shoot("/live")
        await new Promise((resolve) => setTimeout(resolve, 60))
        const second = await shoot("/live")
        assert.notEqual(first.sha256, second.sha256, "the clock and the car moved")
        assert.equal(first.stableHash, second.stableHash)
        PAGES["/live"] = PAGES["/live"].replace("Live board", "Live board, Lisbon")
        const changed = await shoot("/live")
        assert.notEqual(changed.stableHash, first.stableHash)
    })

    test("unchanged static screens keep identical hashes (deterministic output)", async () => {
        const a = await shoot("/flag")
        const b = await shoot("/flag")
        assert.equal(a.sha256, b.sha256)
        assert.equal(a.stableHash, a.sha256, "no volatile regions: the stable hash is the PNG's")
    })

    test("a visually hidden label is not clipped text (D2); an inline button in a sentence is not a tap target (D9)", async () => {
        const shot = await shoot("/kit-bits")
        const record = { ...shot, screen: "kit", width: 390, state: null }
        assert.deepEqual(checkOverflow({ shots: [record] }).failures, [])
        assert.deepEqual(checkTargets({ shots: [record] }).failures, [])
    })
})
