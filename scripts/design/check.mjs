#!/usr/bin/env node
// npm run design:check [-- --stage directions] [--root DIR]
// npm run design:check -- --gate [--target production|development]
//
// Runs the scripted design checks on what design:shoot recorded and writes
// the result, one machine-readable entry per check with a one-line reason:
//
//   (default)            D1-D14 on the built routes and E1-E8 on every email
//                        the app can send -> design/check.json
//   --stage directions   D2, D4, D5, D9, D10 on every direction's mockups,
//                        plus DX1 (complete), DX2 (distinct, advisory) and
//                        DX3 (not the starter default) -> design/directions/check.json
//   --gate               no browser: reads design/check.json. Production
//                        (--target production, or REPOBOT_DEPLOY_TARGET=prod)
//                        fails on a blocking failure or a result older than
//                        the tree; development only warns. Not applicable
//                        while the project has no design/brief.md.
//
// Blocking checks are the objective ones (config.json "blocking"); the rest
// warn. An owner acceptance in design/accepted.json
// ([{ "check": "D11", "route": "rider-trip", "at": "2026-12-01" }]) lets one
// failing check through.

import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { isEntrypoint } from "../lib/is-entry.mjs"
import { normaliseScreens, readBrief } from "./lib/brief.mjs"
import {
    checkBrand,
    checkSurfaces,
    checkContrast,
    checkCoverage,
    checkEmailAddress,
    checkEmailAlt,
    checkEmailBrand,
    checkEmailContrast,
    checkEmailPlaceholders,
    checkEmailSubject,
    checkEmailText,
    checkEmailUrls,
    checkLanding,
    checkOverflow,
    checkPageErrors,
    checkPlaceholders,
    checkPrimary,
    checkReview,
    checkStates,
    checkStructure,
    checkTargets,
    checkTokens,
    differingAxes,
    loadPlaceholderWords,
    runKernelSafety,
    starterDirection,
} from "./lib/checks.mjs"
import {
    DESIGN_SCRIPTS_DIR,
    KERNEL_ROOT,
    config,
    designPaths,
    designTreeHash,
    loadSharp,
    log,
    messages,
    parseArgs,
    readJson,
    sha256File,
    writeJson,
} from "./lib/common.mjs"
import { writeNotice } from "./lib/notice.mjs"
import { directionScreens } from "./shoot.mjs"
import { readDefaults } from "./starter-defaults.mjs"

/** Every measurement file in a shots folder, with the current PNG hash. */
export function loadShots(dir, { email = false } = {}) {
    if (!existsSync(dir)) return []
    return readdirSync(dir)
        .filter((file) => file.endsWith(".json") && file !== "manifest.json" && file !== "emails.json")
        .map((file) => {
            const record = readJson(path.join(dir, file))
            const png = path.join(dir, file.replace(/\.json$/, ".png"))
            return {
                ...record,
                screen: record.screen,
                state: record.state ?? null,
                png,
                sha256: sha256File(png) ?? null,
            }
        })
        .filter((record) => (email ? record.email !== undefined : record.email === undefined))
}

/** The emails design:shoot rendered (emails.json, each message's parts read in) and their shots. */
export function loadEmails(dir) {
    const index = readJson(path.join(dir, "emails.json"), null)
    if (index === null) return null
    const read = (file) =>
        file && existsSync(path.join(dir, file)) ? readFileSync(path.join(dir, file), "utf8") : ""
    const messages = (index.messages ?? []).map((message) => ({
        ...message,
        html: read(message.html),
        text: read(message.text),
    }))
    return { ...index, messages, shots: loadShots(dir, { email: true }) }
}

/** E1-E8 on the rendered emails; every check skips when there is nothing to judge. */
export async function runEmailChecks(emails, { sharp, defaults, words }) {
    const ids = ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"]
    if (emails === null || emails.skipped) {
        const skipped = emails?.skipped ?? "no emails rendered (run npm run design:shoot)"
        return Object.fromEntries(ids.map((id) => [id, { failures: [], warnings: [], skipped }]))
    }
    if (emails.error) {
        return Object.fromEntries(
            ids.map((id) => [
                id,
                id === "E1"
                    ? { failures: [{ screen: "email", detail: emails.error }], warnings: [] }
                    : { failures: [], warnings: [], skipped: "the emails could not be rendered (see E1)" },
            ]),
        )
    }
    const { messages, shots, brand } = emails
    return {
        E1: checkEmailText({ messages }),
        E2: checkEmailPlaceholders({ messages, shots, words }),
        E3: await checkEmailContrast({ shots, sharp }),
        E4: checkEmailUrls({ messages }),
        E5: checkEmailBrand({ messages, shots, brand, defaults }),
        E6: checkEmailAddress({ messages }),
        E7: checkEmailSubject({ messages, defaults }),
        E8: checkEmailAlt({ messages }),
    }
}

function screenLabel(screens, id) {
    return screens.find((screen) => screen.id === id)?.name ?? id
}

/** Turns raw findings into the check.json entry (status, one-line reason, plain notice). */
export function resultFor(id, raw, { screens = [], accepted = [] } = {}) {
    const meta = config.checks[id]
    const acceptance = accepted.filter((entry) => entry.check === id)
    const isAccepted = (failure) => acceptance.some((entry) => !entry.route || entry.route === failure.screen)
    const failures = raw.failures.filter((failure) => !isAccepted(failure))
    const acceptedFailures = raw.failures.filter(isAccepted)
    let status = "pass"
    if (raw.skipped) status = "skip"
    else if (failures.length > 0) status = meta.blocking ? "fail" : "warn"
    else if ((raw.warnings ?? []).length > 0) status = "warn"
    const where = (failure) =>
        [failure.screen, failure.width, failure.state]
            .filter((part) => part !== undefined && part !== null)
            .join(" ")
    let reason
    if (raw.skipped) reason = `skipped: ${raw.skipped}`
    else if (failures.length > 0) {
        const first = failures[0]
        reason = `${failures.length} finding${failures.length === 1 ? "" : "s"}; first: ${where(first)}${first.element ? `, ${first.element}` : ""}: ${first.detail}`
    } else if ((raw.warnings ?? []).length > 0) {
        const first = raw.warnings[0]
        reason = `passes, with ${raw.warnings.length} note${raw.warnings.length === 1 ? "" : "s"}; first: ${where(first)}: ${first.detail}`
    } else
        reason =
            acceptedFailures.length > 0
                ? `passes with ${acceptedFailures.length} accepted by the owner`
                : "passes"
    const affected = [...new Set(failures.map((failure) => failure.screen))]
    const notice =
        failures.length === 0
            ? []
            : messages[id].includes("{screen}")
              ? affected.map((screen) => messages[id].replace("{screen}", screenLabel(screens, screen)))
              : [messages[id]]
    return {
        id,
        title: meta.title,
        blocking: meta.blocking,
        status,
        reason: reason.replace(/\s+/g, " ").slice(0, 400),
        notice,
        failures,
        warnings: raw.warnings ?? [],
        ...(acceptedFailures.length > 0 ? { accepted: acceptedFailures } : {}),
    }
}

function summarise(results) {
    const count = (status) => results.filter((result) => result.status === status).length
    return {
        pass: count("pass"),
        fail: count("fail"),
        warn: count("warn"),
        skip: count("skip"),
        failing: results.filter((result) => result.status === "fail").map((result) => result.id),
        advisory: results.filter((result) => result.status === "warn").map((result) => result.id),
    }
}

/** D1-D14 on the built routes. `kernelSafety` is injectable for tests. */
export async function runBuildChecks(root, { kernelSafety = runKernelSafety, sharp = loadSharp(root) } = {}) {
    const paths = designPaths(root)
    const brief = readBrief(paths)
    if (brief.error) throw new Error(`${brief.error} (write it, then npm run design:plan)`)
    const treeHash = designTreeHash(root)
    const screens = normaliseScreens(brief.front)
    const plan = readJson(paths.plan, null)
    const shots = loadShots(paths.shots)
    // The starter's own surfaces (sign-in, code entry, console, checkout), shot by design:shoot.
    const surfaceShots = loadShots(path.join(paths.shots, "surfaces"))
    const specShots = loadShots(paths.specShots)
    const tokens = readJson(paths.tokens, null)
    const theme = readJson(paths.theme, {})
    const project = readJson(paths.project, {})
    const defaults = readDefaults()
    const accepted = readJson(paths.accepted, [])
    const words = loadPlaceholderWords(
        path.join(DESIGN_SCRIPTS_DIR, "placeholder-words.txt"),
        defaults.siteNames ?? [],
    )
    const recipes =
        readJson(
            path.join(root, "docs", "design", "exemplars", "index.json"),
            readJson(path.join(KERNEL_ROOT, "docs", "design", "exemplars", "index.json"), {}),
        ).recipes ?? {}

    const raw = {
        D1: checkCoverage({ screens, shots, project }),
        D2: checkOverflow({ shots: [...shots, ...surfaceShots] }),
        D3: checkPageErrors({ shots: [...shots, ...surfaceShots] }),
        D4: await checkContrast({ shots: [...shots, ...surfaceShots], sharp }),
        D5: checkPlaceholders({ shots: [...shots, ...surfaceShots], words }),
        D6: checkLanding({ screens, shots, landing: brief.front.landing ?? "required" }),
        D7: await checkStates({ screens, shots, sharp }),
        D8: checkBrand({ root, defaults, shots, tokens, theme, project }),
        D9: checkTargets({ shots }),
        D10: checkPrimary({ shots }),
        D11: checkStructure({ screens, shots, specShots, recipes, plan }),
        D12: checkTokens({ shots, tokens }),
        D13: kernelSafety(root),
        D14: checkReview({ root, screens, shots, reviewDir: paths.review }),
        D15: checkSurfaces({ surfaceShots, shots, theme, project, emails: loadEmails(paths.shots) }),
        ...(await runEmailChecks(loadEmails(paths.shots), { sharp, defaults, words })),
    }
    const results = Object.entries(raw).map(([id, value]) => resultFor(id, value, { screens, accepted }))
    const choice = readJson(paths.choice, null)
    const report = {
        schema: "spaceboy.design-check.v1",
        stage: "build",
        at: new Date().toISOString(),
        tree: treeHash ?? null,
        name: brief.front.name,
        summary: summarise(results),
        ...(choice?.by === "user" && results.find((result) => result.id === "D14")?.status === "fail"
            ? { changed: messages.changed }
            : {}),
        results,
    }
    writeJson(paths.check, report)
    // Refresh the owner notice's "screens still differ" count.
    if (choice) writeNotice(paths)
    return report
}

/** Stage 2: the mockups of every direction. */
export async function runDirectionChecks(root, { sharp = loadSharp(root) } = {}) {
    const paths = designPaths(root)
    const plan = readJson(paths.plan, null)
    const defaults = readDefaults()
    const words = loadPlaceholderWords(
        path.join(DESIGN_SCRIPTS_DIR, "placeholder-words.txt"),
        defaults.siteNames ?? [],
    )
    const ids = existsSync(paths.directions)
        ? readdirSync(paths.directions, { withFileTypes: true })
              .filter(
                  (entry) =>
                      entry.isDirectory() &&
                      existsSync(path.join(paths.directions, entry.name, "direction.json")),
              )
              .map((entry) => entry.name)
              .sort()
        : []
    const exemplars = readJson(
        path.join(root, "docs", "design", "exemplars", "index.json"),
        readJson(path.join(KERNEL_ROOT, "docs", "design", "exemplars", "index.json"), {}),
    )
    const references = [starterDirection(defaults), ...(exemplars.tokens ?? [])]
    const directions = {}
    const all = []
    for (const id of ids) {
        const direction = readJson(path.join(paths.directions, id, "direction.json"))
        const shots = loadShots(path.join(paths.directions, id, "shots"))
        const complete = { failures: [], warnings: [] }
        for (const screen of directionScreens(paths, id)) {
            for (const width of screen.widths) {
                if (!shots.some((shot) => shot.screen === screen.id && shot.width === width)) {
                    complete.failures.push({
                        screen: screen.id,
                        width,
                        detail: `design/directions/${id}/${screen.id}.html is missing or was not shot at ${width}`,
                    })
                }
            }
        }
        if (!direction.tokens || !direction.name || !direction.idea) {
            complete.failures.push({
                screen: "direction.json",
                detail: "direction.json needs name, idea and tokens",
            })
        }
        const notDefault = { failures: [], warnings: [] }
        for (const reference of references) {
            const axes = differingAxes(direction, reference)
            if (axes.length < config.distinctness.minAxes) {
                notDefault.failures.push({
                    screen: "direction.json",
                    detail: `too close to ${reference.id ?? reference.name}: differs only on ${axes.join(", ") || "nothing"}`,
                })
            }
        }
        const raw = {
            DX1: complete,
            D2: checkOverflow({ shots }),
            D4: await checkContrast({ shots, sharp }),
            D5: checkPlaceholders({ shots, words }),
            D9: checkTargets({ shots }),
            D10: checkPrimary({ shots }),
            DX3: notDefault,
        }
        const results = Object.entries(raw).map(([checkId, value]) => ({
            direction: id,
            ...resultFor(checkId, value),
        }))
        all.push(...results)
        directions[id] = {
            name: direction.name,
            ok: results.every((result) => result.status !== "fail"),
            failing: results.filter((result) => result.status === "fail").map((result) => result.id),
        }
    }
    const distinct = { failures: [], warnings: [] }
    for (let i = 0; i < ids.length; i += 1) {
        for (let j = i + 1; j < ids.length; j += 1) {
            const a = readJson(path.join(paths.directions, ids[i], "direction.json"))
            const b = readJson(path.join(paths.directions, ids[j], "direction.json"))
            const axes = differingAxes(a, b)
            if (axes.length < config.distinctness.minAxes) {
                distinct.failures.push({
                    screen: `${ids[i]} and ${ids[j]}`,
                    detail: `differ only on ${axes.join(", ") || "nothing"}; aim for ${config.distinctness.minAxes} of ground, accent, display type, character, layout`,
                })
            }
        }
    }
    all.push(resultFor("DX2", distinct))
    const report = {
        schema: "spaceboy.design-check.v1",
        stage: "directions",
        at: new Date().toISOString(),
        planned: plan?.directions ?? null,
        drawn: ids.length,
        directions,
        summary: summarise(all),
        results: all,
    }
    writeJson(paths.directionsCheck, report)
    return report
}

/** The deploy gate: reads design/check.json, never shoots. */
export function gate(root, { target = "development" } = {}) {
    const paths = designPaths(root)
    const production = target === "production" || target === "prod"
    if (!existsSync(paths.brief)) {
        return {
            ok: true,
            applicable: false,
            lines: [
                "not applicable: this tree has no design/brief.md (the design process has not been started).",
            ],
        }
    }
    const lines = []
    const problems = []
    const report = readJson(paths.check, null)
    if (report === null) {
        problems.push(`${messages.missing} Run npm run design:shoot and npm run design:check.`)
    } else {
        const tree = designTreeHash(root)
        if (report.tree && tree && report.tree !== tree) {
            problems.push(`${messages.stale} Run npm run design:shoot and npm run design:check again.`)
        }
        for (const result of report.results ?? []) {
            if (result.status === "fail") problems.push(`${result.id} ${result.title}: ${result.reason}`)
            else if (result.status === "warn")
                lines.push(`advisory ${result.id} ${result.title}: ${result.reason}`)
        }
        if (report.changed) problems.push(report.changed)
    }
    if (problems.length === 0) return { ok: true, applicable: true, lines: ["design checks pass.", ...lines] }
    return {
        ok: !production,
        applicable: true,
        lines: [
            ...(production
                ? ["design checks block the production deploy:"]
                : ["design checks have failures (development deploys proceed; production is held):"]),
            ...problems.map((problem) => `  - ${problem}`),
            ...lines,
        ],
    }
}

function printResults(report) {
    for (const result of report.results) {
        const tag =
            result.status === "fail"
                ? "FAIL"
                : result.status === "warn"
                  ? "warn"
                  : result.status === "skip"
                    ? "skip"
                    : "ok  "
        log(
            `${tag} ${result.direction ? `${result.direction} ` : ""}${result.id} ${result.title}: ${result.reason}`,
        )
    }
    const { summary } = report
    log(
        `${summary.pass} pass, ${summary.fail} fail (blocking), ${summary.warn} advisory, ${summary.skip} skipped.`,
    )
}

if (isEntrypoint(import.meta.url)) {
    const options = parseArgs(process.argv.slice(2), ["gate"])
    const root = path.resolve(options.root ?? process.cwd())
    try {
        if (options.gate) {
            const target = options.target ?? process.env.REPOBOT_DEPLOY_TARGET ?? "development"
            const result = gate(root, { target })
            for (const line of result.lines) log(line)
            process.exit(result.ok ? 0 : 1)
        } else if (options.stage === "directions") {
            const report = await runDirectionChecks(root)
            printResults(report)
            if (report.drawn !== report.planned && report.planned !== null) {
                log(
                    `note: ${report.drawn} directions drawn, plan.json suggests ${report.planned}; record why with design:choose -- --reason "..."`,
                )
            }
            log("wrote design/directions/check.json")
            process.exit(report.summary.fail > 0 ? 1 : 0)
        } else {
            const report = await runBuildChecks(root)
            printResults(report)
            log("wrote design/check.json")
            process.exit(report.summary.fail > 0 ? 1 : 0)
        }
    } catch (error) {
        console.error(`[design] ${error instanceof Error ? error.message : String(error)}`)
        process.exit(1)
    }
}
