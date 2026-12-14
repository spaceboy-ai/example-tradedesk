// The kernel's default icons are the brand kit's neutral placeholder and
// nothing else: the committed favicons and iOS icon are exactly what
// `brand:generate -- --neutral` writes, and the Android adaptive icon draws
// the same tile and square. A second, hand-made set of defaults would drift
// from the one brand source (brand-kit.mjs); this test catches that.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { test as nodeTest } from "node:test"
import { fileURLToPath } from "node:url"
import { NOT_APPLICABLE, isDerivedProject } from "../lib/kernel-only.mjs"
import { NEUTRAL_BRAND } from "./brand-kit.mjs"

const require = createRequire(import.meta.url)
const sharp = require("sharp")
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const publicDir = path.join(repoRoot, "web/app/public")
const iosIcon = path.join(repoRoot, "ios/App/View/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png")
const androidRes = path.join(repoRoot, "android/app/src/main/res")

// Kernel-only (scripts/lib/kernel-only.mjs): these judge the kernel's own
// committed icons. A project built from the starter replaces them with its
// brand (design check D8 then requires that), so here the file reports one
// passing "not applicable" result instead of failing on the project's brand.
const derived = isDerivedProject(repoRoot)
if (derived) {
    console.log(`neutral-defaults.test.mjs: ${NOT_APPLICABLE}`)
    nodeTest(NOT_APPLICABLE, () => {})
}
const test = derived ? () => {} : nodeTest

const hex = (data, index, channels) =>
    "#" +
    [...data.subarray(index, index + Math.min(channels, 3))]
        .map((v) => v.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()

const near = (a, b, tolerance = 12) =>
    [1, 3, 5].every(
        (i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= tolerance,
    )

async function pixels(file) {
    const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true })
    return { data, info }
}

test("committed favicons and iOS icon are the neutral placeholder (opaque, tile + square)", async () => {
    for (const file of [
        path.join(publicDir, "favicon-16x16.png"),
        path.join(publicDir, "favicon-32x32.png"),
        path.join(publicDir, "apple-touch-icon.png"),
        iosIcon,
    ]) {
        const { data, info } = await pixels(file)
        assert.equal(info.channels, 3, `${file} has no alpha channel`)
        const at = (x, y) => hex(data, (y * info.width + x) * info.channels, info.channels)
        assert.equal(at(0, 0), NEUTRAL_BRAND.tile.toUpperCase(), `${file} corner is the tile`)
        const mid = Math.floor(info.width / 2)
        // Resampling to 16px can shift the square's colour a few levels.
        assert.ok(near(at(mid, mid), NEUTRAL_BRAND.mark), `${file} centre is the square (${at(mid, mid)})`)
    }
})

test("the committed defaults are exactly what brand:generate --neutral writes", async () => {
    const scratch = mkdtempSync(path.join(os.tmpdir(), "neutral-defaults-"))
    try {
        execFileSync(
            process.execPath,
            [
                path.join(repoRoot, "scripts/brand/image-tool.mjs"),
                "generate",
                "--neutral",
                "--favicons-dir",
                scratch,
                "--ios-icon",
                path.join(scratch, "AppIcon-1024.png"),
            ],
            { cwd: repoRoot, stdio: "pipe" },
        )
        for (const [committed, fresh] of [
            [path.join(publicDir, "favicon-16x16.png"), path.join(scratch, "favicon-16x16.png")],
            [path.join(publicDir, "favicon-32x32.png"), path.join(scratch, "favicon-32x32.png")],
            [path.join(publicDir, "apple-touch-icon.png"), path.join(scratch, "apple-touch-icon.png")],
            [iosIcon, path.join(scratch, "AppIcon-1024.png")],
        ]) {
            const a = await pixels(committed)
            const b = await pixels(fresh)
            assert.deepEqual(a.info.width, b.info.width, committed)
            assert.ok(
                a.data.equals(b.data),
                `${committed} differs from the neutral render; re-run brand:generate -- --neutral`,
            )
        }
    } finally {
        rmSync(scratch, { recursive: true, force: true })
    }
})

test("the Android adaptive icon draws the same placeholder", () => {
    const colors = readFileSync(path.join(androidRes, "values/ic_launcher_colors.xml"), "utf8")
    assert.match(colors, new RegExp(`>${NEUTRAL_BRAND.tile}<`, "i"))
    const foreground = readFileSync(path.join(androidRes, "drawable/ic_launcher_foreground.xml"), "utf8")
    assert.match(foreground, new RegExp(`fillColor="${NEUTRAL_BRAND.mark}"`, "i"))
    // A centred square a third of the 108dp canvas.
    assert.match(foreground, /M36,36 h36 v36 h-36 z/)
})
