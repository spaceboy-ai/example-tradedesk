// Tests for prune-retired-kernel-paths.mjs against throwaway project trees.

import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { pruneRetiredPaths } from "./prune-retired-kernel-paths.mjs"

const sha = (text) => createHash("sha256").update(text).digest("hex")

function write(root, relativePath, text) {
    mkdirSync(path.dirname(path.join(root, relativePath)), { recursive: true })
    writeFileSync(path.join(root, relativePath), text)
}

function makeProject() {
    const root = mkdtempSync(path.join(tmpdir(), "retired-paths-"))
    write(
        root,
        "packs/retired.json",
        JSON.stringify({
            contractVersion: 10,
            paths: [
                "packs/wedding/",
                "web/app/src/View/Wedding/",
                "web/app/src/View/Band/",
                "web/app/src/Utils/useAnimationFrameLoop.ts",
                "web/app/public/wedding/",
                "../outside/",
            ],
        }),
    )
    write(root, "packs/wedding/catalog.json", "{}\n")
    write(root, "web/app/src/View/Wedding/WeddingPage.tsx", "export default 1\n")
    write(
        root,
        "web/app/src/View/Wedding/.pristine-manifest.json",
        JSON.stringify({ "WeddingPage.tsx": sha("export default 1\n") }),
    )
    write(root, "web/app/src/View/Band/BandPage.tsx", "edited by the project\n")
    write(
        root,
        "web/app/src/View/Band/.pristine-manifest.json",
        JSON.stringify({ "BandPage.tsx": sha("export default 1\n") }),
    )
    write(root, "web/app/src/Utils/useAnimationFrameLoop.ts", "export {}\n")
    write(root, "web/app/src/View/Kept/KeptPage.tsx", "export default 1\n")
    return root
}

test("lists retired paths without touching the tree", () => {
    const root = makeProject()
    try {
        const { removable, modified } = pruneRetiredPaths(root)
        assert.deepEqual(removable, [
            "packs/wedding",
            "web/app/src/View/Wedding",
            "web/app/src/Utils/useAnimationFrameLoop.ts",
        ])
        assert.deepEqual(
            modified.map((entry) => entry.path),
            ["web/app/src/View/Band"],
        )
        assert.ok(existsSync(path.join(root, "packs/wedding/catalog.json")))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test("--apply deletes pristine retired paths and keeps a changed view", () => {
    const root = makeProject()
    try {
        pruneRetiredPaths(root, { apply: true })
        assert.ok(!existsSync(path.join(root, "packs/wedding")))
        assert.ok(!existsSync(path.join(root, "web/app/src/View/Wedding")))
        assert.ok(!existsSync(path.join(root, "web/app/src/Utils/useAnimationFrameLoop.ts")))
        assert.ok(existsSync(path.join(root, "web/app/src/View/Band/BandPage.tsx")))
        assert.ok(existsSync(path.join(root, "web/app/src/View/Kept/KeptPage.tsx")))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test("--apply --force also deletes a changed view", () => {
    const root = makeProject()
    try {
        pruneRetiredPaths(root, { apply: true, force: true })
        assert.ok(!existsSync(path.join(root, "web/app/src/View/Band")))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test("a tree without the list is a no-op", () => {
    const root = mkdtempSync(path.join(tmpdir(), "retired-paths-"))
    try {
        assert.deepEqual(pruneRetiredPaths(root, { apply: true }), { removable: [], modified: [] })
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
