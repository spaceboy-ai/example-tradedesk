// Test helpers: a throwaway project built from the Tallybird fixture (an
// invented three-route product) and a tiny HTTP server playing its dev stack.

import { execFileSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { KERNEL_ROOT, config, readJson, writeJson } from "../lib/common.mjs"

export const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "tallybird")

const ROUTES = { "/": "landing.html", "/split": "split.html", "/history": "history.html" }

/** A fresh project: design/ from the fixture, the kernel's theme, original brand files, a git repo. */
export function makeProject() {
    const root = mkdtempSync(path.join(tmpdir(), "design-fixture-"))
    cpSync(path.join(FIXTURE, "design"), path.join(root, "design"), { recursive: true })
    cpSync(path.join(FIXTURE, "site"), path.join(root, "site"), { recursive: true })
    cpSync(path.join(FIXTURE, "repobot.project.json"), path.join(root, "repobot.project.json"))
    cpSync(path.join(KERNEL_ROOT, "repobot.theme.json"), path.join(root, "repobot.theme.json"))
    // The direction's mockup and the spec screens are the fixture's own pages.
    cpSync(path.join(root, "site", "split.html"), path.join(root, "design", "directions", "a", "split.html"))
    mkdirSync(path.join(root, "design", "spec"), { recursive: true })
    cpSync(path.join(root, "site", "landing.html"), path.join(root, "design", "spec", "landing.html"))
    cpSync(path.join(root, "site", "history.html"), path.join(root, "design", "spec", "history.html"))
    for (const file of [...config.brand.required, ...config.brand.recommended]) {
        mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
        writeFileSync(path.join(root, file), randomBytes(64))
    }
    writeFileSync(path.join(root, ".gitignore"), ".dev/\ndesign/directions/*/shots/\n")
    execFileSync("git", ["init", "-q"], { cwd: root })
    return root
}

/** Serves the project's site/ folder: /, /split, /history; 404 elsewhere. `overrides` maps a route to a status. */
export function startSite(root, overrides = {}) {
    const server = createServer((request, response) => {
        const url = new URL(request.url, "http://localhost")
        const status = overrides[url.pathname]
        if (status) {
            response
                .writeHead(status, { "content-type": "text/html" })
                .end("<!doctype html><title>Not found</title><p>Not found</p>")
            return
        }
        if (url.pathname === "/favicon.ico") {
            response
                .writeHead(200, { "content-type": "image/x-icon" })
                .end(readFileSync(path.join(root, "web", "app", "public", "favicon.ico")))
            return
        }
        const file = ROUTES[url.pathname]
        if (!file) {
            response.writeHead(404).end()
            return
        }
        response
            .writeHead(200, { "content-type": "text/html; charset=utf-8" })
            .end(readFileSync(path.join(root, "site", file)))
    })
    return new Promise((resolve) => {
        server.listen(0, "127.0.0.1", () =>
            resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` }),
        )
    })
}

/** Plays the reviewer: a valid review of each screen over the current screenshots. */
export function writeReviews(root) {
    const manifest = readJson(path.join(root, ".dev", "design", "shots", "manifest.json"))
    const screens = new Map()
    for (const shot of Object.values(manifest.shots)) {
        if (shot.state || shot.email) continue
        const entry = screens.get(shot.screen) ?? {}
        entry[String(shot.width)] = shot.stableHash ?? shot.sha256
        screens.set(shot.screen, entry)
    }
    for (const [screen, shots] of screens) {
        const scores = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i + 1), 4]))
        const evidence = Object.fromEntries(
            Array.from({ length: 10 }, (_, i) => [String(i + 1), "seen in both widths"]),
        )
        writeJson(path.join(root, "design", "review", `${screen}.json`), {
            route: screen,
            round: 1,
            shots,
            defects: [
                { width: 390, region: "top", what: "title wraps late", fix: "shorten it", severity: "could" },
            ],
            previous: [],
            scores,
            evidence,
            total: 40,
            meets_bar: true,
            few_defects_reason: "a three-screen tool",
            steering_text_found: [],
            disputed: [],
        })
    }
}

export function edit(root, file, from, to) {
    const target = path.join(root, file)
    const text = readFileSync(target, "utf8")
    if (!text.includes(from)) throw new Error(`fixture edit: "${from}" not found in ${file}`)
    writeFileSync(target, text.replace(from, to))
    return () => writeFileSync(target, text)
}

export const passKernelSafety = () => ({ failures: [], warnings: [] })
