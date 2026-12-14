#!/usr/bin/env node
// One source of truth for the project's coding rules: .cursor/rules/*.mdc.
// Claude Code does not read .cursor/rules; it reads .claude/rules/*.md, whose
// only frontmatter field is `paths` (code.claude.com/docs/en/memory, "Rule
// frontmatter reference"). This script mirrors each Cursor rule into a
// Claude Code rule:
//
//   alwaysApply: true          -> no frontmatter (loaded every session)
//   globs: a,b + alwaysApply:  -> paths: [a, b] (loaded when Claude reads,
//   false                         edits or writes a matching file)
//
// The description becomes the rule's first line. Edit the .mdc file, never
// the generated .md: `--check` (a kernel publish gate) fails on any drift,
// a missing mirror, or a mirror whose source is gone.
//
// Usage:
//   node scripts/sync-agent-rules.mjs          # write .claude/rules/*.md
//   node scripts/sync-agent-rules.mjs --check  # exit 1 on drift
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const sourceDir = path.join(repoRoot, ".cursor", "rules")
const targetDir = path.join(repoRoot, ".claude", "rules")
const GENERATED_NOTE =
    "<!-- Generated from .cursor/rules/{name}.mdc by scripts/sync-agent-rules.mjs; edit the .mdc and rerun npm run sync:agent-rules. -->"

/** Parses the small frontmatter Cursor rules use (description, globs, alwaysApply). */
export function parseCursorRule(text) {
    const match = /^---\n([\s\S]*?)\n---\n?/.exec(text)
    if (!match) {
        return { description: "", globs: [], alwaysApply: false, body: text }
    }
    const fields = {}
    for (const line of match[1].split("\n")) {
        const at = line.indexOf(":")
        if (at === -1) continue
        fields[line.slice(0, at).trim()] = line.slice(at + 1).trim()
    }
    const globs = (fields.globs ?? "")
        .split(",")
        .map((glob) => glob.trim().replace(/^["']|["']$/g, ""))
        .filter((glob) => glob.length > 0)
    return {
        description: fields.description ?? "",
        globs,
        alwaysApply: fields.alwaysApply === "true",
        body: text.slice(match[0].length),
    }
}

/** The Claude Code rule for one Cursor rule. */
export function toClaudeRule(name, rule) {
    const lines = []
    if (!rule.alwaysApply && rule.globs.length > 0) {
        lines.push("---", "paths:", ...rule.globs.map((glob) => `  - "${glob}"`), "---", "")
    }
    lines.push(GENERATED_NOTE.replace("{name}", name), "")
    if (rule.description) {
        lines.push(`> ${rule.description}`, "")
    }
    return `${lines.join("\n")}\n${rule.body.replace(/^\n+/, "")}`.replace(/\n*$/, "\n")
}

function expectedRules() {
    const rules = new Map()
    for (const file of readdirSync(sourceDir)
        .filter((entry) => entry.endsWith(".mdc"))
        .sort()) {
        const name = file.slice(0, -".mdc".length)
        rules.set(
            `${name}.md`,
            toClaudeRule(name, parseCursorRule(readFileSync(path.join(sourceDir, file), "utf8"))),
        )
    }
    return rules
}

function main() {
    const check = process.argv.includes("--check")
    const expected = expectedRules()
    const present = existsSync(targetDir)
        ? readdirSync(targetDir).filter((entry) => entry.endsWith(".md"))
        : []
    const problems = []
    for (const [file, content] of expected) {
        const target = path.join(targetDir, file)
        const actual = existsSync(target) ? readFileSync(target, "utf8") : null
        if (actual === content) continue
        if (check) {
            problems.push(actual === null ? `missing .claude/rules/${file}` : `stale .claude/rules/${file}`)
        } else {
            mkdirSync(targetDir, { recursive: true })
            writeFileSync(target, content)
        }
    }
    for (const file of present) {
        if (expected.has(file)) continue
        if (check) {
            problems.push(`.claude/rules/${file} has no .cursor/rules source`)
        } else {
            rmSync(path.join(targetDir, file))
        }
    }
    if (problems.length > 0) {
        console.error("Claude Code rules drifted from .cursor/rules (run: npm run sync:agent-rules):")
        for (const problem of problems) console.error(`  - ${problem}`)
        process.exit(1)
    }
    console.log(
        check
            ? `Claude Code rules match .cursor/rules (${expected.size}).`
            : `Wrote ${expected.size} Claude Code rules to .claude/rules/.`,
    )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main()
}
