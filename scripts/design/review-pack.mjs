#!/usr/bin/env node
// npm run design:review-pack -- choice
// npm run design:review-pack -- <screen-id> [--round 2]
// npm run design:review-pack -- emails
// npm run design:review-pack -- --changed   every screen whose review is missing or stale
//
// The round follows the screen's last review (with previous.json) unless
// --round is given. The hashes are the shots' stable hashes, which ignore
// volatile regions (live data, clocks, maps), so only a real change makes a
// review stale.
//
// Assembles exactly what a fresh-context reviewer gets, and nothing else,
// into .dev/design/review-pack/<target>/: the prompt (docs/design/
// review-prompts.md), the brief, the rubric part, the screenshots, and a
// manifest.json with each screenshot's sha256. The reviewer copies the
// hashes into its output unchanged; design:check (D14) compares them with
// the current screenshots. The builder adds no commentary to a pack.

import {
    copyFileSync,
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs"
import path from "node:path"
import { isEntrypoint } from "../lib/is-entry.mjs"
import { loadShots } from "./check.mjs"
import { normaliseScreens, readBrief } from "./lib/brief.mjs"
import { reviewKey, reviewStatus } from "./lib/checks.mjs"
import {
    KERNEL_ROOT,
    config,
    designPaths,
    failExit,
    log,
    parseArgs,
    readJson,
    sha256File,
    shotName,
    writeJson,
} from "./lib/common.mjs"
import { readDirections } from "./lib/notice.mjs"
import { directionScreens } from "./shoot.mjs"

function docSection(root, file, marker) {
    const local = path.join(root, "docs", "design", file)
    const text = readFileSync(
        existsSync(local) ? local : path.join(KERNEL_ROOT, "docs", "design", file),
        "utf8",
    )
    const match = text.match(new RegExp(`<!-- ${marker} -->([\\s\\S]*?)<!-- /${marker} -->`))
    if (!match) throw new Error(`docs/design/${file} has no ${marker} section`)
    return match[1].trim()
}

function anchorsFor(root, kind) {
    const index = readJson(
        path.join(root, "docs", "design", "exemplars", "index.json"),
        readJson(path.join(KERNEL_ROOT, "docs", "design", "exemplars", "index.json"), {}),
    )
    return (index.anchors?.[kind] ?? [])
        .map((anchor) => ({ ...anchor, file: path.join(root, "docs", "design", "exemplars", anchor.file) }))
        .filter((anchor) => existsSync(anchor.file))
}

/**
 * Packs only the screens whose review is missing or stale (lib/checks.mjs
 * reviewStatus): a fix to two screens means two reviews, and a reshoot that
 * only moved live data means none. Clears packs left from earlier runs.
 */
export function buildChangedPacks(root) {
    const paths = designPaths(root)
    const brief = readBrief(paths)
    if (brief.error) throw new Error(brief.error)
    const screens = normaliseScreens(brief.front)
    const statuses = reviewStatus({ root, screens, shots: loadShots(paths.shots), reviewDir: paths.review })
    if (existsSync(paths.reviewPack)) {
        for (const entry of readdirSync(paths.reviewPack)) {
            if (entry !== "choice")
                rmSync(path.join(paths.reviewPack, entry), { recursive: true, force: true })
        }
    }
    const packs = []
    for (const entry of statuses) {
        if (entry.status === "current") continue
        const { out, manifest } = buildReviewPack(root, entry.screen)
        packs.push({ screen: entry.screen, why: entry.status, round: manifest.round, out })
    }
    const current = statuses.filter((entry) => entry.status === "current").map((entry) => entry.screen)
    writeJson(path.join(paths.reviewPack, "index.json"), { packs, current })
    return { packs, current }
}

export function buildReviewPack(root, target, { round } = {}) {
    const paths = designPaths(root)
    const brief = readBrief(paths)
    if (brief.error) throw new Error(brief.error)
    if (target === "choice") round ??= 1
    const out = path.join(paths.reviewPack, target)
    rmSync(out, { recursive: true, force: true })
    mkdirSync(out, { recursive: true })
    copyFileSync(paths.brief, path.join(out, "brief.md"))
    const images = []
    const add = (source, name, role) => {
        if (!existsSync(source)) return
        copyFileSync(source, path.join(out, name))
        images.push({ file: name, role, sha256: sha256File(source) })
    }
    const anchors = anchorsFor(root, brief.front.kind)
    for (const anchor of anchors)
        add(anchor.file, `anchor-${path.basename(anchor.file)}`, `anchor (scored ${anchor.score} of 50)`)
    let manifest
    if (target === "emails") {
        // Every email the app sends: each width and scheme, and its plain-text part.
        writeFileSync(path.join(out, "prompt.md"), `${docSection(root, "review-prompts.md", "prompt:e")}\n`)
        const index = readJson(path.join(paths.shots, "emails.json"), null)
        if (!index?.messages?.length) throw new Error("no emails rendered: run npm run design:shoot first")
        const shots = {}
        for (const message of index.messages) {
            const base = `email-${message.id}`
            for (const width of [config.widths.phone, config.widths.desktop]) {
                for (const suffix of ["", "-dark"]) {
                    const name = `${base}-${width}${suffix}`
                    add(path.join(paths.shots, `${name}.png`), `${name}.png`, `email ${message.id}`)
                    shots[name] = sha256File(path.join(paths.shots, `${name}.png`)) ?? null
                }
            }
            const text = path.join(paths.shots, `${base}.txt`)
            if (existsSync(text)) copyFileSync(text, path.join(out, `${base}.txt`))
        }
        manifest = {
            target,
            subjects: Object.fromEntries(index.messages.map((message) => [message.id, message.subject])),
            shots,
            output: "design/review/emails.json",
            images,
        }
        writeJson(path.join(out, "manifest.json"), manifest)
        return { out, manifest }
    }
    if (target === "choice") {
        writeFileSync(path.join(out, "prompt.md"), `${docSection(root, "review-prompts.md", "prompt:a")}\n`)
        writeFileSync(path.join(out, "rubric.md"), `${docSection(root, "rubric.md", "rubric:direction")}\n`)
        const directions = readDirections(paths)
        for (const direction of directions) {
            for (const screen of directionScreens(paths, direction.id)) {
                for (const width of screen.widths) {
                    const name = shotName(screen.id, width)
                    add(
                        path.join(paths.directions, direction.id, "shots", `${name}.png`),
                        `${direction.id}-${name}.png`,
                        `direction ${direction.id}`,
                    )
                }
            }
        }
        const ids = directions.map((direction) => direction.id)
        manifest = {
            target,
            ideas: Object.fromEntries(directions.map((direction) => [direction.id, direction.idea])),
            passes: [
                { order: ids, output: "design/directions/review-1.json" },
                { order: [...ids].reverse(), output: "design/directions/review-2.json" },
                {
                    order: ids.length > 2 ? [ids[1], ids[0], ...ids.slice(2)] : ids,
                    output: "design/directions/review-3.json",
                    only: "when passes 1 and 2 rank a different direction first",
                },
            ],
            images,
        }
    } else {
        const screen = normaliseScreens(brief.front).find((entry) => entry.id === target)
        if (!screen) throw new Error(`"${target}" is not a screen in design/brief.md (or use "choice")`)
        writeFileSync(path.join(out, "prompt.md"), `${docSection(root, "review-prompts.md", "prompt:b")}\n`)
        writeFileSync(path.join(out, "rubric.md"), `${docSection(root, "rubric.md", "rubric:screen")}\n`)
        const shots = {}
        const noSpec = []
        for (const width of screen.widths) {
            const name = shotName(screen.id, width)
            const spec = path.join(paths.specShots, `${name}.png`)
            if (existsSync(spec)) add(spec, `spec-${name}.png`, "spec")
            else noSpec.push(width)
            const built = path.join(paths.shots, `${name}.png`)
            if (!existsSync(built))
                throw new Error(`no screenshot ${path.relative(root, built)}: run npm run design:shoot first`)
            add(built, `built-${name}.png`, "built")
            // The stable hash (volatile regions masked): a reshoot that only moved live data keeps the review.
            shots[String(width)] =
                reviewKey(readJson(path.join(paths.shots, `${name}.json`), {})) ?? sha256File(built)
            for (const state of screen.states) {
                const stateName = shotName(screen.id, width, state)
                add(
                    path.join(paths.shots, `${stateName}.png`),
                    `built-${stateName}.png`,
                    `built, ${state} state`,
                )
            }
        }
        const previous = readJson(path.join(paths.review, `${screen.id}.json`), null)
        // The round follows the last review of this screen unless one is given.
        round ??= Math.min(
            Number.isInteger(previous?.round) ? previous.round + 1 : 1,
            config.review.maxRounds,
        )
        if (round > 1 && previous)
            writeJson(path.join(out, "previous.json"), { defects: previous.defects ?? [] })
        manifest = {
            target,
            route: screen.id,
            round,
            shots,
            ...(noSpec.length > 0
                ? {
                      noSpec: Object.fromEntries(
                          noSpec.map((width) => [
                              String(width),
                              "no mockup was drawn at this width: judge it against the brief and the other width's spec",
                          ]),
                      ),
                  }
                : {}),
            output: `design/review/${screen.id}.json`,
            images,
        }
    }
    writeJson(path.join(out, "manifest.json"), manifest)
    return { out, manifest }
}

if (isEntrypoint(import.meta.url)) {
    const options = parseArgs(process.argv.slice(2), ["changed"])
    const root = path.resolve(options.root ?? process.cwd())
    const target = options._[0]
    if (!target && !options.changed)
        failExit("usage: npm run design:review-pack -- --changed | choice | emails | <screen-id> [--round N]")
    try {
        if (options.changed) {
            const { packs, current } = buildChangedPacks(root)
            for (const pack of packs)
                log(`${pack.screen} (${pack.why}, round ${pack.round}): ${path.relative(root, pack.out)}/`)
            log(
                `${packs.length} screen${packs.length === 1 ? "" : "s"} to review; ${current.length} still current (no review needed). Give each reviewer one folder and nothing else.`,
            )
            process.exit(0)
        }
        const { out, manifest } = buildReviewPack(root, target, {
            round: options.round === undefined ? undefined : Number(options.round),
        })
        log(
            `review pack: ${path.relative(root, out)}/ (${manifest.images.length} images). Give the reviewer this folder and nothing else.`,
        )
    } catch (error) {
        failExit(error instanceof Error ? error.message : String(error))
    }
}
