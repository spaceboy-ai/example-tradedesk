#!/usr/bin/env node
// Removes kernel paths the starter has retired (packs/retired.json) from a
// project that took a kernel update. A kernel update brings the new files
// but cannot be relied on to delete whole directories the new kernel no
// longer ships, and those leftovers import kernel modules that are gone
// (pack registers, pack keys, shared pack helpers), so typecheck and tests
// fail until they are removed.
//
//   node scripts/prune-retired-kernel-paths.mjs            # list what is present
//   node scripts/prune-retired-kernel-paths.mjs --apply    # delete it
//   node scripts/prune-retired-kernel-paths.mjs --apply --force
//                                                          # also delete modified ones
//
// A retired directory that carries its own .pristine-manifest.json (the view
// trees) is only deleted when every file in it still matches the recorded
// hash and nothing was added: a project that built on a retired view keeps
// it and gets a "modified" line instead, unless --force. Everything else on
// the list (pack catalogs, pinned tests, pack imagery, templates) is never
// edited in a project, so it is deleted as listed. In the kernel checkout
// itself nothing on the list exists, so the script is a no-op there.

import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { isEntrypoint } from "./lib/is-entry.mjs"

const MANIFEST_NAME = ".pristine-manifest.json"
const IGNORED_FILES = new Set([MANIFEST_NAME, ".kernel-refresh-ref", ".pinned-tests.json"])

function* walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name)
        if (entry.isDirectory()) yield* walk(fullPath)
        else yield fullPath
    }
}

/** Why a retired directory differs from its recorded hashes, or [] when it does not. */
function driftAgainstManifest(dirPath) {
    const manifestPath = path.join(dirPath, MANIFEST_NAME)
    if (!existsSync(manifestPath)) return []
    let manifest
    try {
        manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
    } catch {
        return [`unreadable ${MANIFEST_NAME}`]
    }
    const drift = []
    for (const filePath of walk(dirPath)) {
        const relativePath = path.relative(dirPath, filePath).split(path.sep).join("/")
        if (IGNORED_FILES.has(path.basename(relativePath))) continue
        const recorded = manifest[relativePath]
        if (recorded === undefined) {
            drift.push(`added: ${relativePath}`)
            continue
        }
        const actual = createHash("sha256").update(readFileSync(filePath)).digest("hex")
        if (actual !== recorded) drift.push(`modified: ${relativePath}`)
    }
    return drift
}

/**
 * Plan (and with apply, perform) the removal of retired paths under repoRoot.
 * Returns { removable, modified } as repo-relative paths.
 */
export function pruneRetiredPaths(repoRoot, { apply = false, force = false } = {}) {
    const listPath = path.join(repoRoot, "packs", "retired.json")
    if (!existsSync(listPath)) return { removable: [], modified: [] }
    const { paths } = JSON.parse(readFileSync(listPath, "utf8"))
    const removable = []
    const modified = []
    for (const listed of paths) {
        const relativePath = listed.replace(/\/$/, "")
        // Never follow a path out of the repo, whatever the list says.
        const absolutePath = path.resolve(repoRoot, relativePath)
        if (!absolutePath.startsWith(path.resolve(repoRoot) + path.sep)) continue
        if (!existsSync(absolutePath)) continue
        const drift = statSync(absolutePath).isDirectory() ? driftAgainstManifest(absolutePath) : []
        if (drift.length > 0 && !force) {
            modified.push({ path: relativePath, drift })
            continue
        }
        removable.push(relativePath)
        if (apply) rmSync(absolutePath, { recursive: true, force: true })
    }
    return { removable, modified }
}

if (isEntrypoint(import.meta.url)) {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
    const apply = process.argv.includes("--apply")
    const force = process.argv.includes("--force")
    const { removable, modified } = pruneRetiredPaths(repoRoot, { apply, force })
    if (removable.length === 0 && modified.length === 0) {
        console.log("No retired kernel paths in this checkout.")
        process.exit(0)
    }
    for (const relativePath of removable) console.log(`${apply ? "removed" : "retired"}: ${relativePath}`)
    for (const entry of modified) {
        console.log(`kept (changed in this project): ${entry.path}`)
        for (const line of entry.drift.slice(0, 5)) console.log(`    ${line}`)
    }
    if (!apply && removable.length > 0) console.log("\nRun with --apply to delete the retired paths.")
    if (modified.length > 0) {
        console.log(
            "\nChanged retired paths were kept: they import kernel modules that no longer exist." +
                " Move what you need into your own files, then rerun with --apply --force.",
        )
    }
}
