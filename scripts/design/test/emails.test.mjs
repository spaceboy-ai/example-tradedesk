// The email checks (E1-E8) end to end: the kernel's real emails, rendered by
// firebase/functions/scripts/render-emails.ts in an invented brand
// (Tallybird, with a mark served by a tiny site), shot in the machine's
// Chromium at both widths, light and dark. They pass every check; then each
// negative edit to one message fails the check it should, for the right
// reason, and only that check. Skips when there is no Chromium (same as
// fixture.test.mjs).

import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import { resolveChromiumExecutablePath } from "../../brief/chromium.mjs"
import { loadEmails, resultFor, runEmailChecks } from "../check.mjs"
import { DESIGN_SCRIPTS_DIR, KERNEL_ROOT, designPaths, loadChromium, loadSharp } from "../lib/common.mjs"
import { loadPlaceholderWords } from "../lib/checks.mjs"
import { renderEmails, shootEmails } from "../shoot.mjs"
import { readDefaults } from "../starter-defaults.mjs"

const chromiumPath = resolveChromiumExecutablePath()
const skip =
    chromiumPath === undefined && !process.env.BRIEF_BROWSER_CDP_URL ? "no Chromium on this machine" : false

const BRAND = {
    name: "Tallybird",
    accent: "#0f766e",
    accentDark: "#5eead4",
    company: "Tallybird Labs",
    mark: { src: "/brand/icon.png", width: 28, height: 28 },
}

describe("email checks on the kernel's emails", { skip }, () => {
    let root
    let browser
    let site
    let rendered
    const sharp = loadSharp()
    const defaults = readDefaults()
    const words = loadPlaceholderWords(
        path.join(DESIGN_SCRIPTS_DIR, "placeholder-words.txt"),
        defaults.siteNames,
    )

    const check = async () => {
        const raw = await runEmailChecks(loadEmails(designPaths(root).shots), { sharp, defaults, words })
        return Object.entries(raw).map(([id, value]) => resultFor(id, value))
    }
    const failing = (results) =>
        results.filter((result) => result.status === "fail").map((result) => result.id)
    const status = (results, id) => results.find((result) => result.id === id)

    /** Changes one message (or the brand), re-shoots it, checks, restores. */
    async function withEdit(id, change, assertions) {
        const original = structuredClone(rendered)
        const message = rendered.messages.find((entry) => entry.id === id)
        change(message, rendered)
        try {
            await shootEmails(root, { browser, rendered, only: [`email-${id}`] })
            await assertions(await check())
        } finally {
            rendered = original
            await shootEmails(root, { browser, rendered, only: [`email-${id}`] })
        }
    }

    before(async () => {
        root = mkdtempSync(path.join(tmpdir(), "design-emails-"))
        const icon = await sharp({
            create: { width: 56, height: 56, channels: 3, background: "#0f766e" },
        })
            .png()
            .toBuffer()
        const server = createServer((request, response) => {
            if (request.url === "/brand/icon.png")
                response.writeHead(200, { "content-type": "image/png" }).end(icon)
            else response.writeHead(404).end()
        })
        site = await new Promise((resolve) =>
            server.listen(0, "127.0.0.1", () =>
                resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` }),
            ),
        )
        const brandFile = path.join(root, "brand.json")
        writeFileSync(brandFile, JSON.stringify(BRAND))
        rendered = renderEmails(KERNEL_ROOT, { siteUrl: site.baseUrl, brandFile })
        assert.equal(rendered.error, undefined, rendered.error)
        browser = await loadChromium().launch({ headless: true, executablePath: chromiumPath })
        await shootEmails(root, { browser, rendered })
    })

    after(async () => {
        await browser?.close()
        site?.server.close()
        if (root) rmSync(root, { recursive: true, force: true })
    })

    test("every email the kernel sends passes E1-E8", async () => {
        const ids = rendered.messages.map((message) => message.id)
        for (const id of ["auth-magicLink", "auth-confirmation", "auth-recovery", "purchaseReceipt"]) {
            assert.ok(ids.includes(id), `${id} was rendered`)
        }
        const emails = loadEmails(designPaths(root).shots)
        // Four shots per message: 390 and 1440, light and dark.
        assert.equal(emails.shots.length, ids.length * 4)
        const results = await check()
        assert.deepEqual(
            results
                .filter((result) => result.status !== "pass")
                .map((result) => `${result.id}: ${result.reason}`),
            [],
        )
    })

    test("E1 fails when the plain-text part leaves out the code", async () => {
        await withEdit(
            "auth-magicLink",
            (message) => {
                message.text = message.text.replaceAll(message.code, "")
            },
            (results) => {
                assert.deepEqual(failing(results), ["E1"])
                assert.match(status(results, "E1").reason, /leaves out the code/)
            },
        )
    })

    test("E2 fails on placeholder text", async () => {
        await withEdit(
            "purchaseReceipt",
            (message) => {
                message.html = message.html.replace("<h1", "<p>Lorem ipsum dolor sit amet.</p><h1")
            },
            (results) => {
                assert.deepEqual(failing(results), ["E2"])
                assert.match(status(results, "E2").reason, /lorem/)
            },
        )
    })

    test("E3 fails on faint text in dark mode", async () => {
        await withEdit(
            "purchaseReceipt",
            (message) => {
                message.html = message.html.replace(
                    " .em-body{color:#c8c8ce!important}",
                    " .em-body{color:#3a3a40!important}",
                )
            },
            (results) => {
                assert.deepEqual(failing(results), ["E3"])
                assert.match(status(results, "E3").reason, /dark/)
            },
        )
    })

    test("E4 warns on a long address printed as link text", async () => {
        const long = `https://tallybird.example.test/auth/confirm?token=${"x".repeat(43)}`
        await withEdit(
            "purchaseReceipt",
            (message) => {
                message.html = message.html.replace("</h1>", `</h1><p><a href="${long}">${long}</a></p>`)
                message.text = `${message.text}\n${long}\n`
            },
            (results) => {
                assert.deepEqual(failing(results), [])
                assert.equal(status(results, "E4").status, "warn")
                assert.equal(status(results, "E4").blocking, false)
            },
        )
    })

    test("E5 fails when the product has no mark", async () => {
        await withEdit(
            "purchaseReceipt",
            (_message, all) => {
                all.brand = { ...all.brand, mark: null }
            },
            (results) => {
                assert.deepEqual(failing(results), ["E5"])
                assert.match(status(results, "E5").reason, /no mark/)
            },
        )
    })

    test("E6 fails on a street address in the footer", async () => {
        await withEdit(
            "subscriptionStarted",
            (message) => {
                message.text = message.text.replace(
                    "Tallybird Labs",
                    "Tallybird Labs\n500 Market Street, Springfield, IL 62701",
                )
            },
            (results) => {
                assert.deepEqual(failing(results), ["E6"])
                assert.match(status(results, "E6").reason, /address-looking/)
            },
        )
    })

    test("E7 fails on a missing subject", async () => {
        await withEdit(
            "cfoClientInvite",
            (message) => {
                message.subject = ""
            },
            (results) => {
                assert.deepEqual(failing(results), ["E7"])
                assert.match(status(results, "E7").reason, /no subject/)
            },
        )
    })

    test("E8 fails on an image without alt", async () => {
        await withEdit(
            "purchaseReceipt",
            (message) => {
                message.html = message.html.replace(/(<img\b[^>]*?)\salt="[^"]*"/, "$1")
            },
            (results) => {
                assert.deepEqual(failing(results), ["E8"])
                assert.match(status(results, "E8").reason, /no alt/)
            },
        )
    })

    test("a render failure fails E1 and skips the rest; no emails at all skips every check", async () => {
        const broken = await runEmailChecks(
            { error: "the emails could not be rendered: boom" },
            { sharp, defaults, words },
        )
        assert.equal(resultFor("E1", broken.E1).status, "fail")
        assert.equal(resultFor("E3", broken.E3).status, "skip")
        const none = await runEmailChecks(null, { sharp, defaults, words })
        assert.ok(Object.values(none).every((value) => value.skipped))
    })
})
