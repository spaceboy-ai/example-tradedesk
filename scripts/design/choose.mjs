#!/usr/bin/env node
// npm run design:choose [-- --reason "<one line>"] [--reviewer separate-pass]
// npm run design:choose -- --pick <id-or-name>      (the owner's switch)
// npm run design:choose -- --auto                   (back to the reviewed choice)
//
// Resolves the fresh-context reviews of the directions
// (design/directions/review-1.json, review-2.json, and review-3.json when
// the first two disagree) into design/choice.json, following the rules in
// docs/design/review-prompts.md, then writes design/choice.md and the owner
// notice (design/notice/). Nobody is asked anything.
//
// The number of directions in plan.json is a default. Drawing more or fewer
// is the agent's call; --reason records one line saying why, and is needed
// only when the count differs.

import { existsSync } from "node:fs"
import path from "node:path"
import { isEntrypoint } from "../lib/is-entry.mjs"
import { adopt } from "./adopt.mjs"
import { designPaths, failExit, log, parseArgs, readJson, slug, writeJson } from "./lib/common.mjs"
import { readDirections, writeNotice } from "./lib/notice.mjs"

const CRITERIA = ["A", "B", "C", "D", "E"]

export function validateDirectionReview(review, ids) {
    const problems = []
    if (!review || typeof review !== "object") return ["not a JSON object"]
    for (const id of ids) {
        const entry = review.directions?.[id]
        if (!entry) {
            problems.push(`directions.${id} is missing`)
            continue
        }
        for (const criterion of CRITERIA) {
            const score = entry.scores?.[criterion]
            if (!Number.isInteger(score) || score < 1 || score > 5)
                problems.push(`directions.${id}.scores.${criterion} must be 1 to 5`)
            if (typeof entry.evidence?.[criterion] !== "string" || entry.evidence[criterion].trim() === "") {
                problems.push(`directions.${id}.evidence.${criterion} is missing`)
            }
        }
    }
    const ranking = review.ranking
    if (
        !Array.isArray(ranking) ||
        ranking.length !== ids.length ||
        new Set(ranking).size !== ids.length ||
        !ids.every((id) => ranking.includes(id))
    ) {
        problems.push(`ranking must list each of ${ids.join(", ")} once (no ties)`)
    }
    if (
        !Array.isArray(review.why) ||
        review.why.length !== 2 ||
        review.why.some((line) => typeof line !== "string" || line.trim() === "")
    ) {
        problems.push("why must be exactly two sentences")
    }
    return problems
}

const total = (review, id) =>
    CRITERIA.reduce((sum, criterion) => sum + (review.directions[id]?.scores?.[criterion] ?? 0), 0)

/**
 * The resolution rules. `reviews` are the passes in order (2 or 3);
 * `eligible` the directions that passed the stage-2 gate; `failing` (optional)
 * maps an ineligible id to why it failed. Returns
 * { chosen, runner_up, scores, why, rule, ineligible_top } or { needThirdPass: true }.
 *
 * Honesty rules (friction 92): a pass "agrees" only when its own top pick is
 * the chosen direction; a top pick that failed the directions check is named
 * with the reason; `why` is quoted only from a pass whose own top pick was
 * the chosen direction, never from a pass that argued for another one.
 */
export function resolveChoice(reviews, eligible, failing = {}) {
    if (eligible.length === 0)
        throw new Error(
            "no direction passed the directions check; revise them (npm run design:check -- --stage directions)",
        )
    const firstOf = (review) => review.ranking.find((id) => eligible.includes(id))
    const topOf = (review) => review.ranking[0]
    const scores = {}
    for (const id of eligible) {
        const pair = reviews.slice(0, 2)
        scores[id] = pair.reduce((sum, review) => sum + total(review, id), 0) / pair.length
    }
    const criterionMean = (id, criterion) =>
        reviews.slice(0, 2).reduce((sum, review) => sum + review.directions[id].scores[criterion], 0) /
        Math.min(reviews.length, 2)
    const byScore = [...eligible].sort(
        (a, b) =>
            scores[b] - scores[a] ||
            criterionMean(b, "A") - criterionMean(a, "A") ||
            criterionMean(b, "B") - criterionMean(a, "B") ||
            a.localeCompare(b),
    )
    const ineligibleTop = [
        ...new Set(reviews.map(topOf).filter((id) => id !== undefined && !eligible.includes(id))),
    ].map((id) => ({
        id,
        passes: reviews.map((review, index) => (topOf(review) === id ? index + 1 : null)).filter(Boolean),
        why: failing[id] ?? "it failed the directions check (design/directions/check.json)",
    }))
    let chosen
    let rule
    const firsts = reviews.map(firstOf)
    const tops = reviews.map(topOf)
    const agreeing = (id) => tops.filter((top) => top === id).length
    if (reviews.length === 1) {
        chosen = firsts[0]
        rule = tops[0] === chosen ? "one pass" : "one pass; its top pick was not eligible"
    } else if (firsts[0] === firsts[1]) {
        chosen = firsts[0]
        const own = agreeing(chosen)
        rule =
            own >= 2
                ? "both passes agree"
                : own === 1
                  ? "one pass ranked it first; the other pass's top pick was not eligible"
                  : "highest-ranked eligible direction in both passes; neither pass's top pick was eligible"
    } else if (reviews.length < 3) {
        return { needThirdPass: true }
    } else {
        const counts = new Map()
        for (const id of firsts) counts.set(id, (counts.get(id) ?? 0) + 1)
        const majority = [...counts.entries()].find(([, count]) => count >= 2)
        if (majority) {
            chosen = majority[0]
            rule =
                agreeing(chosen) >= 2
                    ? "two of three passes"
                    : "two of three passes, counting only eligible directions"
        } else {
            chosen = byScore[0]
            rule = "highest mean total"
        }
    }
    const whySource = reviews.find((review) => topOf(review) === chosen)
    const why = whySource ? whySource.why : evidenceWhy(reviews, chosen)
    const runnerUp = byScore.find((id) => id !== chosen) ?? null
    return { chosen, runner_up: runnerUp, scores, why, rule, ineligible_top: ineligibleTop }
}

/** Two sentences from the reviewers' own evidence for the chosen direction, when no pass argued for it first. */
function evidenceWhy(reviews, chosen) {
    const evidence = reviews[0]?.directions?.[chosen]?.evidence ?? {}
    const sentence = (text) => {
        const trimmed = String(text ?? "").trim()
        return trimmed === "" ? null : /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`
    }
    return [
        "No review pass ranked this direction first among all directions; it is the highest-ranked one that passed the directions check.",
        sentence(evidence.A) ??
            sentence(evidence.B) ??
            "The reviewers' scores for it are in design/choice.json.",
    ]
}

/** Why each failing direction failed, from design/directions/check.json. */
export function failingReasons(checkReport) {
    const reasons = {}
    for (const [id, entry] of Object.entries(checkReport?.directions ?? {})) {
        if (entry?.ok !== false) continue
        const details = (checkReport.results ?? [])
            .filter((result) => result.direction === id && result.status === "fail")
            .map((result) => {
                const first = result.failures?.[0]
                const detail = first?.detail ?? first?.what ?? result.notice?.[0] ?? ""
                return `${result.id}${result.title ? ` ${result.title}` : ""}${detail ? `: ${detail}` : ""}`
            })
        reasons[id] =
            details.length > 0
                ? `it failed ${details.join("; ")}`
                : `it failed ${(entry.failing ?? []).join(", ") || "the directions check"}`
    }
    return reasons
}

export function choose(
    root,
    { pick, auto = false, reason, reviewer = "fresh-context", now = new Date() } = {},
) {
    const paths = designPaths(root)
    const directions = readDirections(paths)
    if (directions.length === 0) throw new Error("no directions in design/directions/")
    const ids = directions.map((direction) => direction.id)
    const plan = readJson(paths.plan, null)
    const previous = readJson(paths.choice, null)
    const checkReport = readJson(paths.directionsCheck, null)
    const eligible = ids.filter((id) => checkReport?.directions?.[id]?.ok !== false)
    if (checkReport === null) throw new Error("run npm run design:check -- --stage directions first")

    const planned = plan?.directions ?? null
    const directionsReason = reason ?? previous?.directions_reason ?? null
    if (planned && planned > 0 && ids.length !== planned && !directionsReason) {
        throw new Error(
            `${ids.length} directions drawn where plan.json suggests ${planned}. That is your call; record one line of why with --reason "..."`,
        )
    }

    let choice
    if (pick) {
        const found = directions.find(
            (direction) => direction.id === pick || slug(direction.name ?? "") === slug(pick),
        )
        if (!found)
            throw new Error(
                `no direction "${pick}"; there are ${directions.map((d) => `${d.id} (${d.name})`).join(", ")}`,
            )
        choice = { ...(previous ?? {}), chosen: found.id, by: "user", at: now.toISOString() }
        if (previous?.by !== "user") choice.reviewed = previous?.chosen ?? null
    } else if (previous?.by === "user" && !auto) {
        choice = previous
    } else if (ids.length === 1) {
        if (!eligible.includes(ids[0]))
            throw new Error(`direction ${ids[0]} fails the directions check; revise it`)
        choice = {
            chosen: ids[0],
            by: "single",
            reviewer: null,
            scores: {},
            why: [],
            runner_up: null,
            at: now.toISOString(),
        }
    } else {
        const reviews = []
        for (let pass = 1; pass <= 3; pass += 1) {
            const file = path.join(paths.directions, `review-${pass}.json`)
            if (!existsSync(file)) continue
            const review = readJson(file)
            const problems = validateDirectionReview(review, ids)
            if (problems.length > 0)
                throw new Error(
                    `design/directions/review-${pass}.json: ${problems.slice(0, 3).join("; ")} (re-run that review)`,
                )
            reviews.push(review)
        }
        if (reviews.length < 2) {
            throw new Error(
                "two review passes are needed: prompt (a) in docs/design/review-prompts.md, in order a, b, c and then c, b, a, saved as design/directions/review-1.json and review-2.json",
            )
        }
        const result = resolveChoice(reviews, eligible, failingReasons(checkReport))
        if (result.needThirdPass) {
            const error = new Error(
                "the two passes disagree: run a third pass in order b, a, c and save it as design/directions/review-3.json",
            )
            error.code = 2
            throw error
        }
        choice = {
            chosen: result.chosen,
            by: "review",
            reviewer,
            rule: result.rule,
            scores: result.scores,
            why: result.why,
            runner_up: result.runner_up,
            ineligible_top: result.ineligible_top,
            at: now.toISOString(),
        }
    }
    choice.directions_planned = planned
    choice.directions_drawn = ids.length
    choice.directions_reason = directionsReason
    writeJson(paths.choice, choice)
    const adopted =
        previous?.chosen !== choice.chosen || !existsSync(paths.tokens)
            ? adopt(root, { direction: choice.chosen })
            : null
    const notice = writeNotice(paths)
    return { choice, notice, adopted }
}

if (isEntrypoint(import.meta.url)) {
    const options = parseArgs(process.argv.slice(2), ["auto"])
    const root = path.resolve(options.root ?? process.cwd())
    try {
        const { choice, notice, adopted } = choose(root, {
            pick: options.pick,
            auto: options.auto === true,
            reason: options.reason,
            reviewer: options.reviewer,
        })
        log(`chosen: ${notice.chosen.name} (${choice.by}${choice.rule ? `, ${choice.rule}` : ""}).`)
        for (const top of choice.ineligible_top ?? []) {
            log(
                `not chosen although review pass ${top.passes.join(" and ")} ranked it first: ${top.id}, because ${top.why}.`,
            )
        }
        if (adopted)
            log("adopted it: design/spec/, design/spec/tokens.json and repobot.theme.json are updated.")
        if (choice.by === "user")
            log(`Switched to ${notice.chosen.name}. Tell your agent: "rebuild to the chosen design".`)
        log(
            "wrote design/choice.json, design/choice.md and design/notice/. Do not ask the user; tell them in your final message (design/choice.md says it in plain words).",
        )
    } catch (error) {
        console.error(`[design] ${error instanceof Error ? error.message : String(error)}`)
        process.exit(error?.code === 2 ? 2 : 1)
    }
}
