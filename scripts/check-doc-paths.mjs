// Docs drift guardrail: every repo-relative file path referenced in AGENTS.md,
// docs/**/*.md, and .cursor/rules/**/*.mdc must exist. Renames that orphan the
// guidance fail CI instead of silently rotting.
//
// In a project built from the starter (scripts/lib/kernel-only.mjs), the
// kernel's guides cite starter files the project may have deleted on purpose
// (a static game drops the push service worker, the brand folder, the fonts).
// A cited path this project's git history shows it removed is reported as a
// note, not a failure; a path that never existed here still fails. The
// kernel itself gets no such allowance. The note needs history: CI checks
// out the docs job with full depth.
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { isDerivedProject } from "./lib/kernel-only.mjs"

const repoRoot = path.resolve(
    process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), ".."),
)
const derived = isDerivedProject(repoRoot)

/** Paths this repo's history deleted (derived projects only); undefined without git history. */
function removedPaths() {
    try {
        const out = execFileSync(
            "git",
            ["-C", repoRoot, "log", "--no-renames", "--diff-filter=D", "--name-only", "--format="],
            { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] },
        )
        return out.split("\n").filter(Boolean)
    } catch {
        return undefined
    }
}

function isShallow() {
    try {
        return (
            execFileSync("git", ["-C", repoRoot, "rev-parse", "--is-shallow-repository"], {
                encoding: "utf8",
                stdio: ["ignore", "pipe", "ignore"],
            }).trim() === "true"
        )
    } catch {
        return true
    }
}

let removed
let fullHistory = true
function wasRemoved(referenced) {
    if (removed === undefined) {
        const found = removedPaths()
        removed = found ?? []
        fullHistory = found !== undefined && !isShallow()
    }
    return removed.some((file) => file === referenced || file.startsWith(`${referenced}/`))
}

function collectMarkdownFiles(dir) {
    if (!existsSync(dir)) return []
    return readdirSync(dir).flatMap((entry) => {
        const full = path.join(dir, entry)
        if (statSync(full).isDirectory()) return collectMarkdownFiles(full)
        return /\.(md|mdc)$/.test(entry) ? [full] : []
    })
}

// Machine-written docs are exempt: the platform commits the setup brief into
// composed projects, and its prose cites example and to-be-created paths
// (override recipes, artwork destinations) that legitimately don't exist yet.
// Checking it turned every fresh project's first CI run red.
const generatedDocs = new Set([
    path.join(repoRoot, "docs", "setup-brief.md"),
    // Generated from kernel sources (scripts/generate-landing-reference.mjs,
    // scripts/generate-web-app-reference.mjs); their prose is JSDoc extracted
    // verbatim and may cite example paths.
    path.join(repoRoot, "docs", "landing-content.md"),
    path.join(repoRoot, "docs", "web-app-content.md"),
])

const files = [
    path.join(repoRoot, "AGENTS.md"),
    ...collectMarkdownFiles(path.join(repoRoot, "docs")),
    ...collectMarkdownFiles(path.join(repoRoot, ".cursor", "rules")),
]
    .filter(existsSync)
    .filter((file) => !generatedDocs.has(file))

// Match backticked repo-relative paths like `firebase/functions/src/...` or `docs/testing.md`.
const pathPattern =
    /`((?:AGENTS\.md|repobot\.sandbox\.json|env\.manifest\.json|firebase\/|web\/|Graphql\/|protobufs\/|scripts\/|docs\/|\.cursor\/|\.github\/)[A-Za-z0-9_\-./*]*)`/g

let failures = 0
let notes = 0
for (const file of files) {
    const content = readFileSync(file, "utf8")
    for (const match of content.matchAll(pathPattern)) {
        const referenced = match[1].replace(/\/$/, "")
        if (referenced.includes("*") || referenced.includes("<")) continue
        // Convention: `path` (new) marks a file the reader is being told to create.
        const afterMatch = content.slice(
            (match.index ?? 0) + match[0].length,
            (match.index ?? 0) + match[0].length + 7,
        )
        if (afterMatch.startsWith(" (new)")) continue
        if (!existsSync(path.join(repoRoot, referenced))) {
            if (derived && wasRemoved(referenced)) {
                notes++
                console.log(
                    `${path.relative(repoRoot, file)}: cites ${referenced}, which this project removed (a starter file; not a failure)`,
                )
                continue
            }
            console.error(`${path.relative(repoRoot, file)}: referenced path does not exist: ${referenced}`)
            failures++
        }
    }
}

if (failures > 0) {
    console.error(`\n${failures} broken doc path reference(s). Update the docs to match the code.`)
    if (derived && !fullHistory) {
        console.error(
            "(no full git history here, so starter files this project removed cannot be told apart: fetch full history, e.g. actions/checkout fetch-depth: 0)",
        )
    }
    process.exit(1)
}
console.log(
    `Doc path check passed (${files.length} guidance files scanned${notes > 0 ? `; ${notes} citation(s) of starter files this project removed` : ""}).`,
)
