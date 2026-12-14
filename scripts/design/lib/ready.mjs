// When a screen is ready to be shot (design:shoot), and which parts of it
// change on their own (live data, clocks, maps) so that a reshoot of an
// unchanged screen keeps its review (D14).
//
// Ready means, all at once: the document and its fonts have loaded; the
// network has been quiet for `quietMs` (event streams and websockets do not
// count); no loading state is visible (aria-busy, data-design-loading, a
// skeleton, a spinner or anything labelled "Loading…", an indeterminate
// progress bar) unless the shot IS the loading state; no element says
// data-design-ready="false"; window.__designReady (a promise, or a list of
// them) has settled; and any map on the page has drawn its tiles. An element
// with data-design-ready="true" says the screen is done even though a
// loading state shows (a gallery of states). Every wait
// is capped (`capMs`): a screen that never settles is shot anyway, with a
// warning that names it and what was still pending.

/** Parts of a screen that change between two shots of the same build. */
export const VOLATILE_SELECTOR = [
    "[data-design-volatile]",
    ".maplibregl-map",
    ".mapboxgl-map",
    ".leaflet-container",
    ".gm-style",
    "gmp-map",
].join(",")

/** Content types that stream forever; a request answering with one does not hold the shot. */
const STREAMING_TYPES = /text\/event-stream|application\/x-ndjson|multipart\/x-mixed-replace/i

/** Follows one page's requests: in flight, and when the network last changed. */
export function trackNetwork(page) {
    const inflight = new Map()
    let lastChange = Date.now()
    page.on("request", (request) => {
        if (["eventsource", "websocket"].includes(request.resourceType())) return
        inflight.set(request, request.url())
        lastChange = Date.now()
    })
    page.on("response", (response) => {
        const type = response.headers()["content-type"] ?? ""
        if (STREAMING_TYPES.test(type) && inflight.delete(response.request())) lastChange = Date.now()
    })
    const settle = (request) => {
        if (inflight.delete(request)) lastChange = Date.now()
    }
    page.on("requestfinished", settle)
    page.on("requestfailed", settle)
    return {
        pending: () => [...inflight.values()],
        quietForMs: () => Date.now() - lastChange,
    }
}

/**
 * In-page: what still holds the shot. Passed to page.evaluate, so it must be
 * self-contained. Returns a list of plain reasons; empty means ready.
 */
export async function readinessProbe(state) {
    const pending = []
    const isVisible = (el) => {
        const style = getComputedStyle(el)
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
    }
    const describe = (el) => {
        let text = el.tagName.toLowerCase()
        if (el.id) text += `#${el.id}`
        const region = el.closest("[data-region]")?.getAttribute("data-region")
        if (region) text += ` in ${region}`
        return text
    }
    if (document.readyState !== "complete") pending.push("the document is still loading")
    if (document.fonts && document.fonts.status !== "loaded") pending.push("fonts are still loading")
    const held = document.querySelector('[data-design-ready="false"]')
    if (held) pending.push(`data-design-ready="false" on ${describe(held)}`)
    const signal = window.__designReady
    if (signal !== undefined && signal !== null) {
        const all = Array.isArray(signal) ? Promise.all(signal) : Promise.resolve(signal)
        const settled = await Promise.race([
            all.then(
                () => true,
                () => true,
            ),
            new Promise((resolve) => setTimeout(() => resolve(false), 50)),
        ])
        if (!settled) pending.push("window.__designReady has not settled")
    }
    // An explicit data-design-ready="true" (and no "false") is the screen
    // saying it is done: a gallery that shows a loading state on purpose.
    const declaredReady = !held && document.querySelector('[data-design-ready="true"]') !== null
    if (state !== "loading" && !declaredReady) {
        const busy = [
            ...document.querySelectorAll(
                // A spinner (role=status/progressbar named "Loading…") or an
                // indeterminate progress bar is a loading state too.
                '[aria-busy="true"],[data-design-loading],[class*="skeleton" i],[role="status"][aria-label^="loading" i],[role="progressbar"]:not([aria-valuenow]),[aria-label^="loading" i]',
            ),
        ].find(isVisible)
        if (busy) pending.push(`a loading state is still visible (${describe(busy)})`)
    }
    for (const map of document.querySelectorAll(".maplibregl-map,.mapboxgl-map")) {
        if (!isVisible(map)) continue
        const canvas = map.querySelector("canvas")
        if (!canvas || canvas.width === 0) pending.push(`a map has not drawn yet (${describe(map)})`)
    }
    const waitingTiles = [...document.querySelectorAll("img.leaflet-tile")].filter(
        (tile) => !tile.classList.contains("leaflet-tile-loaded"),
    )
    if (waitingTiles.length > 0) pending.push(`${waitingTiles.length} map tiles still loading`)
    return pending
}

/** Two animation frames: whatever the last change was has been painted. */
async function painted(page) {
    await page.evaluate(
        () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
}

/**
 * Waits until the page is ready, or `capMs` has passed. Returns
 * { ms, timedOut, pending } for the measurement file.
 */
export async function waitUntilReady(page, network, { state = null, capMs = 20_000, quietMs = 500, pollMs = 100 } = {}) {
    const started = Date.now()
    let pending = []
    for (;;) {
        pending = []
        const requests = network.pending()
        if (requests.length > 0) {
            pending.push(`${requests.length} request${requests.length === 1 ? "" : "s"} in flight (${requests[0].slice(0, 120)})`)
        } else if (network.quietForMs() < quietMs) {
            pending.push("the network was busy moments ago")
        }
        try {
            pending.push(...(await page.evaluate(readinessProbe, state)))
        } catch (error) {
            // A navigation in progress (a client redirect) destroys the context: wait and look again.
            pending.push(`the page is navigating (${String(error?.message ?? error).split("\n")[0].slice(0, 80)})`)
        }
        if (pending.length === 0) break
        if (Date.now() - started >= capMs) {
            await painted(page).catch(() => {})
            return { ms: Date.now() - started, timedOut: true, pending }
        }
        await page.waitForTimeout(pollMs)
    }
    await painted(page)
    return { ms: Date.now() - started, timedOut: false, pending: [] }
}
