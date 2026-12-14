// Projects made from the last v11 and the last v12 kernels survive the
// upgrade to this kernel: after the platform's kernel refresh, their backend
// and web app type-check and every email renders, with and without the
// app's own email templates; a later refresh never touches the app-owned
// seed files; and a project's own icons and first page are never replaced
// by the starter's neutral defaults.
//
// How an upgrade lands: the platform's KernelRefreshService discovers every
// directory with a .pristine-manifest.json in the new kernel and, per path
// whose manifest hash changed between the project's (old) manifest and the
// new one (classifyKernelPaths): adds it when the project lacks it,
// replaces it when the project's copy is pristine, deletes it when the new
// kernel dropped it and the copy is pristine, and leaves anything drifted
// to an agent. Files outside a manifest surface (Config/, Graphql
// operations, Data/, generated/, scripts/) are NOT delivered; kernel code
// in a surface must compile against their older versions. `refresh()` below
// is that rule, applied to a real v11 tree (`git archive` of V11_REF).
//
//   npm run test:kernel-upgrade      (needs the V11_REF commit; CI fetches it)

import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { isDerivedProject } from "./lib/kernel-only.mjs"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
/** The last kernel at contract v11 (main before the direction-tokens change). */
const V11_REF = process.env.KERNEL_UPGRADE_BASE ?? "3288343fbaf94d962c4633e700c7d5f4f13dba7b"
/** The last kernel at contract v12 (main before kernel train 1). */
const V12_REF = process.env.KERNEL_UPGRADE_BASE_V12 ?? "faa31adc49cfebf19ce270f82a3e369ceaf878c9"
const seeds = JSON.parse(readFileSync(path.join(repoRoot, "scripts/kernel-seed-files.json"), "utf8")).files
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex")
const git = (...args) => execFileSync("git", ["-C", repoRoot, ...args], { maxBuffer: 256 * 1024 * 1024 })

/** The platform's per-path decision (KernelRefreshService.classifyKernelPaths). */
export function classify({ oldHash, newHash, customerHash }) {
    if (newHash === undefined) {
        if (customerHash === undefined) return "skip"
        return customerHash === oldHash ? "remove" : "conflict"
    }
    if (customerHash === newHash) return "skip"
    if (customerHash === undefined) return "add"
    if (oldHash !== undefined && customerHash === oldHash) return "replace"
    return "conflict"
}

function* surfaces(dir, rel = "") {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (["node_modules", ".git", ".dev", "dist", "lib"].includes(entry.name)) continue
        if (entry.isDirectory()) yield* surfaces(path.join(dir, entry.name), path.join(rel, entry.name))
        else if (entry.name === ".pristine-manifest.json") yield rel
    }
}

/** Refreshes every kernel surface of `project` to this kernel; returns the decisions by repo path. */
function refresh(project) {
    const decisions = {}
    for (const surface of surfaces(repoRoot)) {
        const next = JSON.parse(readFileSync(path.join(repoRoot, surface, ".pristine-manifest.json"), "utf8"))
        const ownManifest = path.join(project, surface, ".pristine-manifest.json")
        const old = existsSync(ownManifest) ? JSON.parse(readFileSync(ownManifest, "utf8")) : {}
        for (const file of new Set([...Object.keys(old), ...Object.keys(next)])) {
            if (old[file] === next[file]) continue
            const target = path.join(project, surface, file)
            const decision = classify({
                oldHash: old[file],
                newHash: next[file],
                customerHash: existsSync(target) ? sha(readFileSync(target)) : undefined,
            })
            decisions[`${surface}/${file}`] = decision
            if (decision === "add" || decision === "replace") {
                mkdirSync(path.dirname(target), { recursive: true })
                cpSync(path.join(repoRoot, surface, file), target)
            }
            if (decision === "remove") rmSync(target)
        }
        mkdirSync(path.dirname(ownManifest), { recursive: true })
        cpSync(path.join(repoRoot, surface, ".pristine-manifest.json"), ownManifest)
    }
    return decisions
}

function projectAt(ref) {
    const root = mkdtempSync(path.join(tmpdir(), "kernel-upgrade-"))
    // The whole tree but the native apps and docs (not part of these builds).
    const archive = git("archive", ref, "--", ".", ":(exclude)ios", ":(exclude)android", ":(exclude)docs")
    execFileSync("tar", ["-x", "-C", root], { input: archive, maxBuffer: 256 * 1024 * 1024 })
    for (const dir of ["", "firebase/functions", "web/app", "web/design-system", "web/core"]) {
        const modules = path.join(repoRoot, dir, "node_modules")
        if (existsSync(modules) && existsSync(path.join(root, dir)))
            symlinkSync(modules, path.join(root, dir, "node_modules"))
    }
    return root
}

const v11Project = () => projectAt(V11_REF)
const v12Project = () => projectAt(V12_REF)

const tsc = path.join(repoRoot, "node_modules/typescript/bin/tsc")
function typecheck(cwd) {
    const result = spawnSync(process.execPath, [tsc, "-p", "tsconfig.json", "--noEmit"], {
        cwd,
        encoding: "utf8",
    })
    return { ok: result.status === 0, output: `${result.stdout}${result.stderr}`.slice(0, 4000) }
}

/** What a project's build does before compiling: regenerate generated/ from the (refreshed) SDL. */
function prebuild(root) {
    execFileSync("bash", ["prebuild.sh"], {
        cwd: path.join(root, "firebase/functions"),
        env: { ...process.env, PREBUILD_FORCE: "1" },
        stdio: "pipe",
    })
}

function renderEmails(root) {
    const out = execFileSync(
        process.execPath,
        ["--import", "tsx", "scripts/render-emails.ts", "--site-url", "http://localhost:5173"],
        {
            cwd: path.join(root, "firebase/functions"),
            encoding: "utf8",
            maxBuffer: 64 * 1024 * 1024,
        },
    )
    return JSON.parse(out).messages.map((message) => message.id)
}

function reachable(ref) {
    try {
        git("cat-file", "-e", `${ref}^{commit}`)
        return true
    } catch {
        try {
            git("fetch", "--depth=1", "origin", ref)
            return true
        } catch {
            return false
        }
    }
}

let available = true
let availableV12 = true
before(() => {
    available = reachable(V11_REF)
    availableV12 = reachable(V12_REF)
})

const made = []
after(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

describe("kernel upgrade from the last v11 kernel", () => {
    test("seed files are listed in their surface's manifest with frozen bytes", () => {
        for (const [file, frozen] of Object.entries(seeds)) {
            const surface = [...surfaces(repoRoot)].find((dir) => file.startsWith(`${dir}/`))
            assert.ok(surface, `${file} lives in a manifest surface`)
            const manifest = JSON.parse(
                readFileSync(path.join(repoRoot, surface, ".pristine-manifest.json"), "utf8"),
            )
            assert.equal(
                manifest[file.slice(surface.length + 1)],
                frozen,
                `${file} is listed with its frozen hash`,
            )
            // The seed's bytes are frozen in the kernel only: a project owns
            // its copy from the first refresh on (kernel-seed-files.json), and
            // codegen:emails rewrites EmailBrand.generated.ts with its brand.
            // The manifest entry above is what keeps refreshes off it.
            if (isDerivedProject(repoRoot)) continue
            assert.equal(sha(readFileSync(path.join(repoRoot, file))), frozen, `${file} has its frozen bytes`)
        }
    })

    test("with no app templates: refreshed, it builds and every email renders", (t) => {
        if (!available) return t.skip(`kernel ${V11_REF} is not reachable (set KERNEL_UPGRADE_BASE)`)
        const root = v11Project()
        made.push(root)
        const decisions = refresh(root)
        assert.equal(decisions["firebase/functions/src/Services/Mail/AppMailTemplates.ts"], "add")
        assert.equal(decisions["firebase/functions/src/Services/Identity/TestPersonaSeed.ts"], "add")
        const conflicts = Object.entries(decisions).filter(([, decision]) => decision === "conflict")
        assert.deepEqual(conflicts, [], "an untouched v11 project refreshes without conflicts")
        prebuild(root)
        const backend = typecheck(path.join(root, "firebase/functions"))
        assert.ok(backend.ok, backend.output)
        const web = typecheck(path.join(root, "web/app"))
        assert.ok(web.ok, web.output)
        const ids = renderEmails(root)
        assert.ok(ids.includes("auth-magicLink") && ids.includes("purchaseReceipt"), ids.join(", "))
    })

    test("with app templates and its own email brand: a later refresh leaves them alone, it builds, the app email renders", (t) => {
        if (!available) return t.skip(`kernel ${V11_REF} is not reachable (set KERNEL_UPGRADE_BASE)`)
        const root = v11Project()
        made.push(root)
        refresh(root)
        const mail = path.join(root, "firebase/functions/src/Services/Mail")
        const own = `import type { HtmlMailTemplate, MailTemplate } from "./MailTemplates.js"

export const appMailTemplates = {
    pickupLogged: {
        subject: "Pickup logged on {{street}}",
        content: {
            headline: "Pickup logged",
            paragraphs: ["**{{rider}}** logged {{count}} parcels on {{street}}."],
            reason: "You received this because you ride for the co-op.",
        },
    },
} satisfies Record<string, MailTemplate | HtmlMailTemplate>

export const appMailSamples: Record<keyof typeof appMailTemplates, Record<string, string>> = {
    pickupLogged: { street: "Call Lane", rider: "Imani", count: "3" },
}
`
        writeFileSync(path.join(mail, "AppMailTemplates.ts"), own)
        const brand = path.join(mail, "EmailBrand.generated.ts")
        writeFileSync(brand, readFileSync(brand, "utf8").replace('name: ""', 'name: "Parcelhop"'))
        const ownBrand = readFileSync(brand, "utf8")
        // Refresh again (this kernel to itself, as a later kernel that did not
        // change the seeds would): nothing touches the app's files.
        const again = refresh(root)
        assert.deepEqual(again, {})
        assert.equal(readFileSync(path.join(mail, "AppMailTemplates.ts"), "utf8"), own)
        assert.equal(readFileSync(brand, "utf8"), ownBrand)
        prebuild(root)
        const backend = typecheck(path.join(root, "firebase/functions"))
        assert.ok(backend.ok, backend.output)
        // The send path renders the app's email (a v11 project's own
        // scripts/render-emails.ts is not refreshed, so it lists kernel ones).
        const rendered = execFileSync(
            process.execPath,
            [
                "--import",
                "tsx",
                "--input-type=module",
                "-e",
                'const { renderMailTemplate } = await import("./src/Services/Mail/MailTemplates.ts"); const m = renderMailTemplate("pickupLogged", { street: "Call Lane", rider: "Imani", count: "3" }); console.log(JSON.stringify({ subject: m.subject, text: m.text }))',
            ],
            { cwd: path.join(root, "firebase/functions"), encoding: "utf8" },
        )
        const message = JSON.parse(rendered.trim().split("\n").pop())
        assert.equal(message.subject, "Pickup logged on Call Lane")
        assert.match(message.text, /Imani logged 3 parcels on Call Lane/)
        assert.ok(renderEmails(root).includes("purchaseReceipt"))
    })

    test("a later kernel that changed a seed's bytes would never overwrite an app's copy", () => {
        // Drifted app copy + changed upstream bytes = handed to the agent, never replaced.
        assert.equal(
            classify({ oldHash: "seed-v1", newHash: "seed-v2", customerHash: "apps-own" }),
            "conflict",
        )
        // Unchanged upstream bytes = not a candidate at all (refresh() skips equal hashes).
        assert.equal(classify({ oldHash: undefined, newHash: "seed", customerHash: undefined }), "add")
    })
})

/** Relative imports in the delivered web tests that point at a file the project does not have. */
function unresolvedTestImports(root) {
    const missing = []
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name)
            if (entry.isDirectory()) walk(full)
            else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) {
                for (const [, spec] of readFileSync(full, "utf8").matchAll(/from "(\.\.?\/[^"]+)"/g)) {
                    const base = path.resolve(path.dirname(full), spec)
                    const found = ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"].some((ext) =>
                        existsSync(base + ext),
                    )
                    if (!found) missing.push(`${path.relative(root, full)} -> ${spec}`)
                }
            }
        }
    }
    walk(path.join(root, "web/app/tests"))
    return missing
}

describe("kernel upgrade from the last v12 kernel (kernel train 1: v13)", () => {
    test("untouched: refreshed without conflicts, it builds, every email renders, the delivered tests resolve", (t) => {
        if (!availableV12) return t.skip(`kernel ${V12_REF} is not reachable (set KERNEL_UPGRADE_BASE_V12)`)
        const root = v12Project()
        made.push(root)
        const decisions = refresh(root)
        const conflicts = Object.entries(decisions).filter(([, decision]) => decision === "conflict")
        assert.deepEqual(conflicts, [], "an untouched v12 project refreshes without conflicts")
        // Test sessions: the migration and the app's persona seed arrive.
        assert.equal(
            decisions["firebase/functions/migrations/20261202T120000__add_user_is_test_persona.sql"],
            "add",
        )
        assert.equal(decisions["firebase/functions/src/Services/Identity/TestPersonaSeed.ts"], "add")
        // The CSS diet's design-system half arrives (index.html stays the app's).
        assert.ok(existsSync(path.join(root, "web/design-system/src/theme/googleFonts.ts")))
        prebuild(root)
        const backend = typecheck(path.join(root, "firebase/functions"))
        assert.ok(backend.ok, backend.output)
        const web = typecheck(path.join(root, "web/app"))
        assert.ok(web.ok, web.output)
        const ids = renderEmails(root)
        assert.ok(ids.includes("auth-magicLink") && ids.includes("purchaseReceipt"), ids.join(", "))
        // The delivered (pinned) tests only import what the refresh delivers
        // (the stale-chunk runtime lives in the design system, not Config/).
        assert.deepEqual(unresolvedTestImports(root), [])
    })

    test("a project's own icons, brand and first page are never replaced by the neutral defaults", (t) => {
        if (!availableV12) return t.skip(`kernel ${V12_REF} is not reachable (set KERNEL_UPGRADE_BASE_V12)`)
        const root = v12Project()
        made.push(root)
        const own = {
            "web/app/public/favicon.ico": Buffer.from("parcelhop-ico"),
            "web/app/public/favicon-32x32.png": Buffer.from("parcelhop-32"),
            "web/app/public/apple-touch-icon.png": Buffer.from("parcelhop-180"),
            "web/app/public/brand/icon.png": Buffer.from("parcelhop-icon"),
        }
        for (const [file, bytes] of Object.entries(own)) writeFileSync(path.join(root, file), bytes)
        const blank = path.join(root, "web/app/src/View/Blank/BlankPage.tsx")
        const ownBlank = readFileSync(blank, "utf8").replace(/\n$/, "\n// Parcelhop's first page.\n")
        writeFileSync(blank, ownBlank)
        const decisions = refresh(root)
        for (const [file, bytes] of Object.entries(own)) {
            assert.equal(decisions[file], undefined, `${file} is not a kernel surface`)
            assert.ok(readFileSync(path.join(root, file)).equals(bytes), `${file} kept`)
        }
        // The edited first page goes to an agent; it is never overwritten.
        assert.equal(decisions["web/app/src/View/Blank/BlankPage.tsx"], "conflict")
        assert.equal(readFileSync(blank, "utf8"), ownBlank)
    })
})
