#!/usr/bin/env node
// npm run design:plan [-- --root <dir>]
//
// Reads design/brief.md, runs the stage-1 gate (front matter parses, the
// name is not a starter default, flows use listed screens, every surface has
// a primary screen, landing rules, category minimum screens) and writes
// design/plan.json: the tier, the default number of directions, the screens
// to mock per direction, and every screen with its widths and states.
// Exit 1 with the list of what is missing when the gate fails.

import { existsSync } from "node:fs"
import path from "node:path"
import { isEntrypoint } from "../lib/is-entry.mjs"
import { computePlan, readBrief, validateBrief } from "./lib/brief.mjs"
import { designPaths, failExit, log, parseArgs, writeJson } from "./lib/common.mjs"
import { readDefaults } from "./starter-defaults.mjs"

export function runPlan(root) {
    const paths = designPaths(root)
    const brief = readBrief(paths)
    if (brief.error) return { ok: false, problems: [brief.error], warnings: [] }
    const { problems, warnings } = validateBrief(brief.front, brief.prose, {
        starterSiteNames: readDefaults().siteNames,
    })
    if (problems.length > 0) return { ok: false, problems, warnings }
    const plan = computePlan(brief.front, { hasChoice: existsSync(paths.choice) })
    writeJson(paths.plan, plan)
    return { ok: true, plan, problems, warnings }
}

if (isEntrypoint(import.meta.url)) {
    const options = parseArgs(process.argv.slice(2))
    const root = path.resolve(options.root ?? process.cwd())
    const result = runPlan(root)
    for (const warning of result.warnings) log(`note: ${warning}`)
    if (!result.ok) {
        console.error("[design] design/brief.md is not ready:")
        for (const problem of result.problems) console.error(`  - ${problem}`)
        failExit("fix the brief and run npm run design:plan again.")
    }
    const { plan } = result
    log(`tier ${plan.tier} (${plan.tier_reason}); ${plan.screens.length} screens.`)
    if (plan.mode === "change") {
        log("design/choice.json exists: mock new screens in design/spec/ in the chosen direction.")
    } else {
        log(
            `directions: ${plan.directions} (${plan.reason}); mock per direction: ${plan.mock
                .map((entry) => `${entry.id} at ${entry.widths.join(" and ")}`)
                .join(", ")}.`,
        )
        log(
            "This number is a default. Drawing more or fewer is your call: record one line of reason with design:choose -- --reason.",
        )
    }
    log("wrote design/plan.json")
}
