// What the owner is told about the design (INFORM.md): which direction the
// app is built in and why. Never a question, never a score, nothing to wait
// for. design:choose writes these files and design:check refreshes the
// count of screens that still differ; the CLI and the console only display
// them:
//
//   design/choice.md            the one-screen summary (committed)
//   design/notice/cli.txt       the block `spaceboy push` prints; the CLI
//                               replaces {design_url} with the console page
//   design/notice/notice.json   the same content, structured, for the
//                               console's Design page and `--json` output

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { readJson, slug, writeJson } from "./common.mjs"

const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six"]

export function firstSentence(text) {
    const sentence = String(text ?? "").split(/(?<=\.)\s/)[0].trim()
    return sentence.endsWith(".") ? sentence : `${sentence}.`
}

/** The idea, shortened at a comma to fit one CLI column. */
export function shortIdea(text, max = 56) {
    const sentence = firstSentence(text).replace(/\.$/, "")
    if (sentence.length <= max) return `${sentence}.`
    const parts = sentence.split(/,\s*/)
    let out = parts[0]
    for (const part of parts.slice(1)) {
        if (`${out}, ${part}`.length > max) break
        out = `${out}, ${part}`
    }
    return `${out}.`
}

function lowerFirst(text) {
    return text.charAt(0).toLowerCase() + text.slice(1)
}

export function readDirections(paths) {
    if (!existsSync(paths.directions)) return []
    return readdirSync(paths.directions, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(path.join(paths.directions, entry.name, "direction.json")))
        .map((entry) => ({ id: entry.name, ...readJson(path.join(paths.directions, entry.name, "direction.json")) }))
        .sort((a, b) => a.id.localeCompare(b.id))
}

/** Screens that still differ or fail, from design/check.json (blocking first). */
export function outstanding(paths) {
    const report = readJson(paths.check, null)
    if (!report) return { screens: 0, blocking: 0, items: [] }
    const items = []
    for (const result of report.results ?? []) {
        if (result.status !== "fail" && result.status !== "warn") continue
        if (result.status === "warn" && result.failures.length === 0) continue
        for (const [index, line] of (result.notice ?? []).entries()) {
            items.push({ check: result.id, blocking: result.status === "fail", what: line, screen: result.failures[index]?.screen ?? null })
        }
    }
    items.sort((a, b) => Number(b.blocking) - Number(a.blocking))
    const screens = new Set(items.map((item) => item.screen ?? item.what)).size
    return { screens, blocking: items.filter((item) => item.blocking).length, items }
}

export function buildNotice(paths) {
    const choice = readJson(paths.choice, null)
    if (!choice) return null
    const directions = readDirections(paths)
    const product = readJson(paths.plan, null)?.name ?? readJson(paths.tokens, null)?.name ?? "the app"
    const chosen = directions.find((direction) => direction.id === choice.chosen) ?? { id: choice.chosen, name: choice.chosen, idea: "" }
    const others = directions.filter((direction) => direction.id !== chosen.id)
    const count = directions.length
    const headline =
        count > 1
            ? `${NUMBER_WORDS[count] ?? count} directions were drawn for ${product}. The app is built in ${chosen.name}.`
            : `${product} is built in ${chosen.name}: ${lowerFirst(shortIdea(chosen.idea).replace(/\.$/, ""))}.`
    const runnerUp = directions.find((direction) => direction.id === choice.runner_up) ?? others[0]
    const left = outstanding(paths)
    return {
        product,
        headline,
        chosen: { id: chosen.id, name: chosen.name },
        by: choice.by,
        at: choice.at,
        directions: directions.map((direction) => ({
            id: direction.id,
            name: direction.name,
            idea: direction.idea,
            short: shortIdea(direction.idea),
            swatches: ["ground", "ink", "accent", "signal"].map((key) => direction.tokens?.[key] ?? null),
            display: direction.tokens?.display ?? direction.tokens?.text ?? null,
            chosen: direction.id === chosen.id,
        })),
        why: count > 1 ? (choice.why ?? []) : [],
        rule: choice.rule ?? null,
        ineligible_top: (choice.ineligible_top ?? []).map((top) => ({
            ...top,
            name: directions.find((direction) => direction.id === top.id)?.name ?? top.id,
        })),
        switch: count > 1 && runnerUp ? `npm run design:choose -- --pick ${slug(runnerUp.name ?? runnerUp.id)}` : null,
        still_differ: left.screens,
        holds_back_publishing: left.blocking > 0,
        items: left.items,
    }
}

function wrap(text, width = 72, indent = "  ") {
    const lines = []
    let line = ""
    for (const word of text.split(/\s+/)) {
        if (`${line} ${word}`.trim().length > width) {
            lines.push(`${indent}${line.trim()}`)
            line = word
        } else line = `${line} ${word}`
    }
    if (line.trim()) lines.push(`${indent}${line.trim()}`)
    return lines
}

export function cliText(notice) {
    const lines = ["Design", `  ${notice.headline}`]
    if (notice.directions.length > 1) {
        const nameWidth = Math.max(...notice.directions.map((direction) => direction.name.length)) + 3
        lines.push("")
        for (const direction of notice.directions) {
            const mark = direction.chosen ? ">" : " "
            const row = `  ${mark} ${direction.name.padEnd(nameWidth)}${direction.short.padEnd(58)}${direction.chosen ? "chosen" : ""}`
            lines.push(row.trimEnd())
        }
        lines.push("")
        lines.push(...wrap(notice.why.join(" ")))
        for (const top of notice.ineligible_top ?? []) {
            lines.push(...wrap(`${top.name} was ranked first by a reviewer but could not be chosen: ${top.why}.`))
        }
        lines.push("")
        lines.push("  See all three:  {design_url}".replace("three", NUMBER_WORDS[notice.directions.length]?.toLowerCase() ?? "of them"))
        if (notice.switch) lines.push(`  To switch:      ${notice.switch}`)
    } else {
        lines.push("  See it:  {design_url}")
    }
    if (notice.still_differ > 0) {
        lines.push(`  ${notice.still_differ} screen${notice.still_differ === 1 ? "" : "s"} still differ${notice.still_differ === 1 ? "s" : ""} from the design. Details: design/check.json`)
    }
    return `${lines.join("\n")}\n`
}

export function choiceMarkdown(notice) {
    const lines = [`# Design: ${notice.chosen.name}`, "", notice.headline, ""]
    if (notice.directions.length > 1) {
        for (const direction of notice.directions) {
            lines.push(`- **${direction.name}**${direction.chosen ? " (chosen)" : ""}: ${lowerFirst(firstSentence(direction.idea))}`)
        }
        lines.push("", ...wrap(notice.why.join(" "), 72, ""), "")
        if (notice.rule) lines.push(`How it was chosen: ${notice.rule}.`, "")
        for (const top of notice.ineligible_top ?? []) {
            lines.push(...wrap(`${top.name} was ranked first by a reviewer but could not be chosen: ${top.why}.`, 72, ""), "")
        }
        lines.push("Open the directions side by side: `design/directions/index.html`")
        if (notice.switch) lines.push(`Switch: \`${notice.switch}\``)
    } else {
        lines.push("Open it: `design/directions/index.html`")
    }
    return `${lines.join("\n")}\n`
}

export function writeNotice(paths) {
    const notice = buildNotice(paths)
    if (!notice) return null
    mkdirSync(paths.notice, { recursive: true })
    writeJson(path.join(paths.notice, "notice.json"), notice)
    writeFileSync(path.join(paths.notice, "cli.txt"), cliText(notice))
    writeFileSync(paths.choiceMd, choiceMarkdown(notice))
    return notice
}
