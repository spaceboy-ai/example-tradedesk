// End to end on the Tallybird fixture (an invented three-route product):
// plan -> shoot directions -> directions check -> choose -> adopt -> shoot
// routes -> review files -> design:check -> gate. The fixture passes every
// check; then each negative edit fails the check it should, for the right
// reason, and only that check. Drives the machine's real Chromium; skips
// when none is available (same as page-check.test.mjs).

import assert from "node:assert/strict"
import { rmSync } from "node:fs"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import { resolveChromiumExecutablePath } from "../../brief/chromium.mjs"
import { gate, runBuildChecks, runDirectionChecks } from "../check.mjs"
import { choose } from "../choose.mjs"
import { loadChromium, readJson } from "../lib/common.mjs"
import { runPlan } from "../plan.mjs"
import { buildChangedPacks } from "../review-pack.mjs"
import { shootDirections, shootRoutes } from "../shoot.mjs"
import { KERNEL_SAFETY_SCRIPTS } from "../lib/checks.mjs"
import { edit, makeProject, passKernelSafety, startSite, writeReviews } from "./helpers.mjs"

const chromiumPath = resolveChromiumExecutablePath()
const skip =
    chromiumPath === undefined && !process.env.BRIEF_BROWSER_CDP_URL ? "no Chromium on this machine" : false

describe("design process on the Tallybird fixture", { skip }, () => {
    let root
    let browser
    let site
    const timings = {}

    const status = (report, id) => report.results.find((result) => result.id === id)
    const reshoot = (only) =>
        shootRoutes(root, { baseUrl: site.baseUrl, browser, identityCheck: false, only })
    const check = (kernelSafety = passKernelSafety) => runBuildChecks(root, { kernelSafety })
    const failing = (report) =>
        report.results.filter((result) => result.status === "fail").map((result) => result.id)

    /** Applies an edit to a site page, re-shoots that screen, checks, restores. */
    async function withEdit(file, from, to, screen, assertions) {
        const restore = edit(root, file, from, to)
        try {
            await reshoot([screen])
            await assertions(await check())
        } finally {
            restore()
            await reshoot([screen])
        }
    }

    before(async () => {
        root = makeProject()
        browser = await loadChromium().launch({ headless: true, executablePath: chromiumPath })
        site = await startSite(root)
    })

    after(async () => {
        await browser?.close()
        site?.server.close()
        if (root) rmSync(root, { recursive: true, force: true })
        console.log(`[design fixture timings] ${JSON.stringify(timings)}`)
    })

    test("the whole process passes", async () => {
        const plan = runPlan(root)
        assert.deepEqual(plan.problems, [])
        assert.equal(plan.plan.tier, "S")
        assert.equal(plan.plan.directions, 1)

        let started = Date.now()
        await shootDirections(root, { browser })
        const directions = await runDirectionChecks(root)
        timings.directions_ms = Date.now() - started
        assert.deepEqual(
            directions.summary.failing,
            [],
            JSON.stringify(directions.results.filter((r) => r.status === "fail")),
        )
        assert.equal(directions.directions.a.ok, true)

        const { choice, notice } = choose(root)
        assert.equal(choice.by, "single")
        assert.match(notice.headline, /^Tallybird is built in Kitchen table: warm paper/)
        assert.equal(readJson(path.join(root, "repobot.theme.json")).brand.primary, "#0b6e4f")

        started = Date.now()
        const { shots } = await reshoot()
        timings.shoot_ms = Date.now() - started
        assert.equal(Object.keys(shots).length, 12)
        writeReviews(root)
        started = Date.now()
        const report = await check()
        timings.check_ms = Date.now() - started
        for (const result of report.results) {
            // The fixture has no functions to send mail from: E1-E8 run in emails.test.mjs.
            const expected = result.id.startsWith("E") ? "skip" : "pass"
            assert.equal(result.status, expected, `${result.id}: ${result.reason}`)
            assert.equal(typeof result.reason, "string")
        }
        assert.equal(gate(root, { target: "production" }).ok, true)
    })

    test("re-shooting an unchanged screen gives the same hash (reviews stay valid)", async () => {
        const before = readJson(path.join(root, ".dev", "design", "shots", "manifest.json")).shots[
            "landing-1440"
        ].sha256
        await reshoot(["landing"])
        const after = readJson(path.join(root, ".dev", "design", "shots", "manifest.json")).shots[
            "landing-1440"
        ].sha256
        assert.equal(after, before)
    })

    test("D2 fails on overflow at 390", () =>
        withEdit(
            "site/split.html",
            '<section data-region="action">',
            '<div style="width:620px;height:8px;background:#1b1a17"></div><section data-region="action">',
            "split",
            (report) => {
                assert.equal(status(report, "D2").status, "fail")
                assert.match(status(report, "D2").reason, /split 390/)
                assert.match(status(report, "D2").reason, /wide|beyond/)
            },
        ))

    test("D3 fails on a page error", () =>
        withEdit(
            "site/history.html",
            "</body>",
            "<script>console.error('ledger failed')</script></body>",
            "history",
            (report) => {
                assert.equal(status(report, "D3").status, "fail")
                assert.match(status(report, "D3").reason, /ledger failed/)
            },
        ))

    test("D4 fails on low contrast", () =>
        withEdit(
            "site/history.html",
            ".item span { color: #5f5a52;",
            ".item span { color: #c9c3b6;",
            "history",
            (report) => {
                assert.equal(status(report, "D4").status, "fail")
                assert.match(status(report, "D4").reason, /:1; needs 4\.5:1/)
            },
        ))

    test("D5 fails on placeholder text", () =>
        withEdit("site/history.html", "Pizza night", "Lorem ipsum dolor", "history", (report) => {
            assert.equal(status(report, "D5").status, "fail")
            assert.match(status(report, "D5").reason, /lorem/i)
        }))

    test("D6 and D1 fail when there is no landing page", async () => {
        site.server.close()
        site = await startSite(root, { "/": 404 })
        try {
            await reshoot(["landing"])
            const report = await check()
            assert.equal(status(report, "D6").status, "fail")
            assert.match(status(report, "D6").reason, /does not render \(HTTP 404\)/)
            assert.equal(status(report, "D1").status, "fail")
        } finally {
            site.server.close()
            site = await startSite(root)
            await reshoot(["landing"])
        }
    })

    test("D6 fails on blank page under the footer", () =>
        withEdit(
            "site/landing.html",
            "</body>",
            '<div style="height:400px"></div></body>',
            "landing",
            (report) => {
                assert.equal(status(report, "D6").status, "fail")
                assert.match(status(report, "D6").reason, /blank page under the footer/)
            },
        ))

    test("D7 fails on a missing state", () =>
        withEdit("site/split.html", 'if (state === "empty")', 'if (state === "never")', "split", (report) => {
            assert.equal(status(report, "D7").status, "fail")
            assert.match(status(report, "D7").reason, /__state=empty looks exactly like the filled screen/)
        }))

    test("D8 fails on a starter icon", async () => {
        const { cpSync, mkdtempSync, readFileSync, writeFileSync } = await import("node:fs")
        const { execFileSync } = await import("node:child_process")
        const { tmpdir } = await import("node:os")
        const { KERNEL_ROOT } = await import("../lib/common.mjs")
        const file = path.join(root, "web", "app", "public", "favicon.ico")
        const original = readFileSync(file)
        // The starter's icon is the neutral placeholder render, not whatever
        // this checkout commits: in the kernel the two are the same file
        // (neutral-defaults.test.mjs), but a project built from the starter
        // ships its own favicon, which D8 rightly passes.
        const neutral = mkdtempSync(path.join(tmpdir(), "d8-neutral-"))
        try {
            execFileSync(
                process.execPath,
                [
                    path.join(KERNEL_ROOT, "scripts", "brand", "image-tool.mjs"),
                    "generate",
                    "--neutral",
                    "--no-native",
                    "--favicons-dir",
                    neutral,
                    "--ios-icon",
                    path.join(neutral, "AppIcon-1024.png"),
                ],
                { cwd: KERNEL_ROOT, stdio: "pipe" },
            )
            cpSync(path.join(neutral, "favicon.ico"), file)
        } finally {
            rmSync(neutral, { recursive: true, force: true })
        }
        try {
            const report = await check()
            assert.equal(status(report, "D8").status, "fail")
            assert.match(status(report, "D8").reason, /favicon\.ico is still the starter's/)
        } finally {
            writeFileSync(file, original)
        }
    })

    test("D9 fails on a control too small to tap", () =>
        withEdit(
            "site/history.html",
            '<a href="/">Home</a>',
            '<a href="/" style="min-height:0;min-width:0;height:18px;font-size:12px">Home</a>',
            "history",
            (report) => {
                assert.equal(status(report, "D9").status, "fail")
                assert.match(status(report, "D9").reason, /history 390.*"Home"/)
            },
        ))

    test("D10 warns (never blocks) on two primary actions", () =>
        withEdit(
            "site/history.html",
            '<a href="/">Home</a>',
            '<a href="/" data-primary>Home</a>',
            "history",
            (report) => {
                assert.equal(status(report, "D10").status, "warn")
                assert.equal(status(report, "D10").blocking, false)
                assert.ok(!failing(report).includes("D10"))
            },
        ))

    test("D11 warns when the build drifts from the spec", () =>
        withEdit(
            "site/history.html",
            '<section class="list" data-region="list">',
            '<section class="list" data-region="trips">',
            "history",
            (report) => {
                assert.equal(status(report, "D11").status, "warn")
                assert.match(
                    status(report, "D11").reason,
                    /regions \[top, trips, action\]; the spec has \[top, list, action\]/,
                )
            },
        ))

    test("D12 warns on an off-token colour", () =>
        withEdit(
            "site/history.html",
            ".item strong { font-size: 17px;",
            ".item strong { color: #7a1fa2; font-size: 17px;",
            "history",
            (report) => {
                assert.equal(status(report, "D12").status, "warn")
                assert.match(status(report, "D12").reason, /colours outside the tokens/)
            },
        ))

    test("D13 fails when a kernel safety script fails, and runs the real scripts", async () => {
        const report = await check(() => ({
            failures: [
                { screen: "verify-auth-surface.mjs", detail: "[verify-auth-surface] FAIL: password field" },
            ],
            warnings: [],
        }))
        assert.equal(status(report, "D13").status, "fail")
        assert.match(status(report, "D13").reason, /password field/)
        const real = await runBuildChecks(root)
        assert.equal(
            status(real, "D13").status,
            "fail",
            "the fixture has no scripts/, so the real runner reports them missing",
        )
        assert.match(status(real, "D13").reason, new RegExp(KERNEL_SAFETY_SCRIPTS[0].replace(".", "\\.")))
    })

    test("D14 fails on a stale review, and the gate holds production only", async () => {
        writeReviews(root)
        assert.equal(failing(await check()).length, 0)
        const restore = edit(root, "site/history.html", "Pizza night", "Pizza and film night")
        try {
            await reshoot(["history"])
            const report = await check()
            assert.equal(status(report, "D14").status, "fail")
            assert.match(status(report, "D14").reason, /history.*reviewed screenshot is not the current one/)
            assert.equal(gate(root, { target: "production" }).ok, false)
            assert.equal(gate(root, { target: "development" }).ok, true)
        } finally {
            restore()
            await reshoot(["history"])
        }
    })

    test("a live clock keeps the review current; a real change re-packs only that screen, as round 2", async () => {
        const restoreClock = edit(
            root,
            "site/history.html",
            "</body>",
            `<p data-design-volatile style="width:14ch">Updated <span id="clock"></span></p><script>document.getElementById("clock").textContent = String(Date.now())</script></body>`,
        )
        try {
            await reshoot(["history"])
            writeReviews(root)
            assert.equal(status(await check(), "D14").status, "pass")
            await reshoot(["history"])
            const manifest = readJson(path.join(root, ".dev", "design", "shots", "manifest.json"))
            assert.notEqual(manifest.shots["history-390"].sha256, manifest.shots["history-390"].stableHash)
            assert.equal(status(await check(), "D14").status, "pass", "only the clock moved")
            assert.deepEqual(buildChangedPacks(root).packs, [])

            const restoreText = edit(root, "site/history.html", "Pizza night", "Pizza and film night")
            try {
                await reshoot(["history"])
                const d14 = status(await check(), "D14")
                assert.equal(d14.status, "fail")
                assert.deepEqual([...new Set(d14.failures.map((failure) => failure.screen))], ["history"])
                const { packs, current } = buildChangedPacks(root)
                assert.deepEqual(
                    packs.map((pack) => [pack.screen, pack.why, pack.round]),
                    [["history", "stale", 2]],
                )
                assert.deepEqual(current.sort(), ["landing", "split"])
                const pack = path.join(root, ".dev", "design", "review-pack", "history")
                assert.equal(readJson(path.join(pack, "previous.json")).defects.length, 1)
                assert.equal(
                    readJson(path.join(pack, "manifest.json")).shots["390"],
                    readJson(path.join(root, ".dev", "design", "shots", "history-390.json")).stableHash,
                )
            } finally {
                restoreText()
            }
        } finally {
            restoreClock()
            await reshoot(["history"])
            writeReviews(root)
        }
    })

    test("the gate refuses production when check.json is older than the tree", async () => {
        writeReviews(root)
        await check()
        assert.equal(gate(root, { target: "production" }).ok, true)
        const restore = edit(root, "design/brief.md", "Brisk, warm, exact.", "Brisk, warm and exact.")
        try {
            const result = gate(root, { target: "production" })
            assert.equal(result.ok, false)
            assert.match(result.lines.join("\n"), /older than the latest changes/)
        } finally {
            restore()
        }
    })
})
