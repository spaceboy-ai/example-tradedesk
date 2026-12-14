// Runs the "Stamp app icon" step of every build workflow the kernel ships,
// exactly as written in the YAML, against a small fixture project, the way a
// runner would (bash -eo pipefail, RUNNER_TEMP set, the system python3).
//
// Why: on 2026-12-09 every iOS build failed in this step before signing.
// The step ran `python3 -m pip install pillow`, and the macOS runner image's
// Python refuses that (PEP 668, "externally-managed-environment"). The
// static checks in app-build-repo.test.mjs could not see it; only running the
// step on the runner's own image does. .github/workflows/app-build-steps.yml
// runs this file on macos-15 (the iOS runner) and ubuntu-latest (the Android
// runner). It needs network access (pip downloads Pillow).
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { deflateSync } from "node:zlib"
import { parse } from "yaml"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

const WORKFLOWS = [
    ".github/workflows/ios-build.yml",
    ".github/workflows/android-build.yml",
    ".github/app-build-repo/workflows/ios-build.yml",
    ".github/app-build-repo/workflows/android-build.yml",
]

const IOS_ICON = "ios/App/View/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png"
const ANDROID_RES = "android/app/src/main/res"

/** The step's script, as the runner would execute it. */
export const stampStep = (workflowPath) => {
    const doc = parse(readFileSync(join(root, workflowPath), "utf8"))
    const [job] = Object.values(doc.jobs)
    const step = job.steps.find((candidate) => candidate.name === "Stamp app icon")
    assert.ok(step, `${workflowPath} has no "Stamp app icon" step`)
    return step.run
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
})
const crc32 = (buffer) => {
    let c = 0xffffffff
    for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, "ascii"), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
}
/** A solid RGBA PNG, written without any image library. */
const solidPng = (size, [r, g, b, a]) => {
    const header = Buffer.alloc(13)
    header.writeUInt32BE(size, 0)
    header.writeUInt32BE(size, 4)
    header[8] = 8 // bit depth
    header[9] = 6 // RGBA
    const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(size).fill([r, g, b, a]).flat())])
    const pixels = Buffer.concat(Array(size).fill(row))
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(pixels)),
        chunk("IEND", Buffer.alloc(0)),
    ])
}
const pngSize = (path) => {
    const bytes = readFileSync(path)
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}

const fixtureProject = () => {
    const dir = mkdtempSync(join(tmpdir(), "app-icon-step-"))
    const write = (path, content) => {
        mkdirSync(dirname(join(dir, path)), { recursive: true })
        writeFileSync(join(dir, path), content)
    }
    write("repobot.project.json", JSON.stringify({ marketing: { brand: { icon: "/brand/icon.png" } } }))
    write("web/app/public/brand/icon.png", solidPng(64, [0x12, 0x34, 0x56, 0xff]))
    write(IOS_ICON, solidPng(8, [0, 0, 0, 0xff]))
    write(`${ANDROID_RES}/drawable/ic_launcher_foreground.xml`, "<vector/>")
    write(`${ANDROID_RES}/values/ic_launcher_colors.xml`, "<resources/>")
    mkdirSync(join(dir, "scripts/lib"), { recursive: true })
    copyFileSync(join(root, "scripts/lib/stamp-app-icon.py"), join(dir, "scripts/lib/stamp-app-icon.py"))
    return dir
}

for (const workflow of WORKFLOWS) {
    test(`${workflow}: "Stamp app icon" runs on this runner's own Python and stamps the brand icon`, () => {
        const project = fixtureProject()
        const runnerTemp = mkdtempSync(join(tmpdir(), "runner-temp-"))
        // GitHub's default `run` shell: bash --noprofile --norc -eo pipefail.
        const result = spawnSync(
            "bash",
            ["--noprofile", "--norc", "-eo", "pipefail", "-c", stampStep(workflow)],
            {
                cwd: project,
                env: { ...process.env, RUNNER_TEMP: runnerTemp },
                encoding: "utf8",
                timeout: 300_000,
            },
        )
        assert.equal(result.status, 0, `step failed:\n${result.stdout}\n${result.stderr}`)
        assert.deepEqual(pngSize(join(project, IOS_ICON)), [1024, 1024])
        assert.ok(existsSync(join(project, `${ANDROID_RES}/drawable/ic_launcher_foreground.png`)))
        assert.ok(!existsSync(join(project, `${ANDROID_RES}/drawable/ic_launcher_foreground.xml`)))
        assert.match(
            readFileSync(join(project, `${ANDROID_RES}/values/ic_launcher_colors.xml`), "utf8"),
            /#123456/,
        )
    })
}
