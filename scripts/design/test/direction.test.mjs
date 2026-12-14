// Direction tokens reach every starter surface: the resolver, design:adopt
// writing `direction`, design:choose's honesty about an ineligible top pick,
// D15 (marks and tokens on the starter's own surfaces), D5's reserved test
// addresses, and adopt keeping relative font paths.

import assert from "node:assert/strict"
import { describe, test } from "node:test"
import {
    contrastRatio,
    directionFromTokens,
    resolveSurfaceTokens,
    surfaceCustomProperties,
} from "../../../web/design-system/src/theme/direction.mjs"
import { rebaseRelativeUrls, themeFromTokens } from "../adopt.mjs"
import { failingReasons, resolveChoice } from "../choose.mjs"
import { checkPlaceholders, checkSurfaces, withoutReservedAddresses } from "../lib/checks.mjs"

const playroom = {
    ground: "#ffd23f",
    surface: "#ffffff",
    ink: "#1b1446",
    accent: "#ff5b35",
    accentInk: "#1b1446",
    display: "Bricolage Grotesque",
    text: "Nunito",
    outline: 3,
    shadow: "hard",
    shadowX: 6,
    shadowY: 6,
    radius: 16,
    radiusLg: 28,
    radiusControl: 999,
}

describe("direction tokens", () => {
    test("no direction: every surface resolves to null (renders as before)", () => {
        for (const surface of ["auth", "console", "checkout", "email"]) {
            assert.equal(resolveSurfaceTokens({ brand: { primary: "#1f6feb" } }, surface), null)
        }
        assert.deepEqual(surfaceCustomProperties(null), {})
    })

    test("direction values reach auth and checkout as written", () => {
        const theme = { direction: directionFromTokens(playroom, "d") }
        const auth = resolveSurfaceTokens(theme, "auth")
        assert.equal(auth.ground, "#ffd23f")
        assert.equal(auth.outline, 3)
        assert.equal(auth.shadow.css, "6px 6px 0 #1b1446")
        assert.deepEqual(auth.radius, { sm: 8, md: 16, lg: 28, control: 999 })
        assert.match(auth.displayFont, /Bricolage Grotesque/)
        assert.equal(auth.accentInk, "#1b1446")
        assert.equal(resolveSurfaceTokens(theme, "checkout").ground, "#ffd23f")
    })

    test("the console is calm by default and the direction on request", () => {
        const direction = directionFromTokens(playroom)
        const calm = resolveSurfaceTokens({ direction }, "console")
        assert.notEqual(calm.ground, "#ffd23f")
        assert.equal(calm.outline, 1)
        assert.equal(calm.shadow.css, "2px 2px 0 #1b1446")
        assert.ok(calm.radius.lg <= 16)
        const raw = resolveSurfaceTokens(
            { direction, surfaces: { console: { palette: "direction" } } },
            "console",
        )
        assert.equal(raw.ground, "#ffd23f")
        assert.equal(raw.outline, 3)
        const tinted = resolveSurfaceTokens(
            { direction, surfaces: { console: { ground: "#fffaf0" } } },
            "console",
        )
        assert.equal(tinted.ground, "#fffaf0")
        assert.equal(tinted.outline, 1)
    })

    test("text on the accent is contrast-checked", () => {
        const direction = directionFromTokens({ ...playroom, accent: "#1b1446", accentInk: "#2a2260" })
        assert.ok(contrastRatio(direction.accent, direction.accentInk) >= 4.5)
        const tokens = resolveSurfaceTokens({ direction: { ...direction, accentInk: "#2a2260" } }, "auth")
        assert.equal(tokens.accentInkRequested, "#2a2260")
        assert.ok(tokens.accentInkContrast >= 4.5)
    })
})

describe("design:adopt writes the direction block", () => {
    test("theme gains direction, display font and accent ink; surfaces survive", () => {
        const theme = themeFromTokens({ surfaces: { console: { palette: "direction" } } }, playroom, "d")
        assert.equal(theme.direction.id, "d")
        assert.equal(theme.direction.ground, "#ffd23f")
        assert.equal(theme.direction.outline, 3)
        assert.deepEqual(theme.direction.shadow, { style: "hard", x: 6, y: 6 })
        assert.match(theme.displayFontFamily, /Bricolage Grotesque/)
        assert.equal(theme.palette.accentText, "#1b1446")
        assert.deepEqual(theme.surfaces, { console: { palette: "direction" } })
    })

    test("relative font paths still resolve from design/spec/", () => {
        const html = `<style>@font-face{src:url(../../../web/app/public/fonts/b.woff2) format("woff2")}</style>`
        assert.match(
            rebaseRelativeUrls(html, "/r/design/directions/d", "/r/design/spec"),
            /url\(\.\.\/\.\.\/web\/app\/public\/fonts\/b\.woff2\)/,
        )
    })
})

const review = (ranking, why) => ({
    directions: Object.fromEntries(
        ["a", "b", "c"].map((id) => [
            id,
            {
                scores: { A: 4, B: 4, C: 4, D: 4, E: 4 },
                evidence: { A: `${id} evidence A`, B: "b", C: "c", D: "d", E: "e" },
            },
        ]),
    ),
    ranking,
    why,
})

describe("design:choose names an ineligible top pick (friction 92)", () => {
    test("never claims agreement and never quotes reasons given for another direction", () => {
        const reviews = [
            review(["a", "b", "c"], ["A is best.", "A again."]),
            review(["a", "b", "c"], ["A still.", "A more."]),
        ]
        const result = resolveChoice(reviews, ["b", "c"], { a: "it failed D4 Contrast: text 3.1:1" })
        assert.notEqual(result.rule, "both passes agree")
        assert.match(result.rule, /neither pass's top pick was eligible/)
        assert.deepEqual(result.ineligible_top, [
            { id: "a", passes: [1, 2], why: "it failed D4 Contrast: text 3.1:1" },
        ])
        assert.ok(!result.why.join(" ").includes("A is best"))
    })

    test("real agreement is still called agreement", () => {
        const reviews = [review(["b", "a", "c"], ["B1.", "B2."]), review(["b", "c", "a"], ["B3.", "B4."])]
        const result = resolveChoice(reviews, ["a", "b", "c"])
        assert.equal(result.rule, "both passes agree")
        assert.deepEqual(result.ineligible_top, [])
        assert.deepEqual(result.why, ["B1.", "B2."])
    })

    test("failing reasons come from the directions check report", () => {
        const reasons = failingReasons({
            directions: { a: { ok: false, failing: ["D4"] }, b: { ok: true } },
            results: [
                {
                    id: "D4",
                    title: "Contrast",
                    direction: "a",
                    status: "fail",
                    failures: [{ detail: "3.1:1" }],
                },
            ],
        })
        assert.deepEqual(reasons, { a: "it failed D4 Contrast: 3.1:1" })
    })
})

describe("D5 exempts reserved test addresses", () => {
    test("addresses at reserved domains are not placeholders; a bare example.com is", () => {
        assert.equal(withoutReservedAddresses("ada@example.test and bo@demo.example").trim(), "and")
        const shot = (text) => ({
            screen: "s",
            width: 390,
            measure: { visibleText: text, altTexts: [], title: "" },
        })
        assert.equal(
            checkPlaceholders({ shots: [shot("Signed in as ada@example.com")], words: ["example.com"] })
                .failures.length,
            0,
        )
        assert.equal(
            checkPlaceholders({ shots: [shot("Visit example.com")], words: ["example.com"] }).failures.length,
            1,
        )
    })
})

describe("D15 starter surfaces wear the theme", () => {
    const project = {
        marketing: { brand: { logo: "/brand/logo-1a2b3c4d.png", logoMark: "/brand/logo-mark-1a2b3c4d.png" } },
    }
    const theme = { direction: directionFromTokens(playroom) }
    const surfaceShot = (surface, roots, marks = []) => ({
        screen: `surface-${surface}`,
        width: 390,
        surface,
        measure: { brandMarks: marks, directionRoots: roots },
    })

    test("an old logo on a surface fails", () => {
        const result = checkSurfaces({
            surfaceShots: [
                surfaceShot(
                    "auth",
                    [{ surface: "auth", ground: "#ffd23f" }],
                    [{ element: "img", src: "/brand/logo-transparent.png" }],
                ),
            ],
            theme: {},
            project,
        })
        assert.equal(result.failures.length, 1)
        assert.match(result.failures[0].detail, /not one of the project's marks/)
    })

    test("the starter lettermark fails once the project has a mark", () => {
        const result = checkSurfaces({
            surfaceShots: [surfaceShot("auth", [], [{ element: "a", kind: "initial", src: null }])],
            theme: {},
            project,
        })
        assert.match(result.failures[0].detail, /initial lettermark/)
    })

    test("a surface that ignores the direction fails; one that paints it passes", () => {
        const missing = checkSurfaces({ surfaceShots: [surfaceShot("checkout", [])], theme, project })
        assert.match(missing.failures[0].detail, /data-direction="checkout"/)
        const wrong = checkSurfaces({
            surfaceShots: [
                surfaceShot("auth", [
                    {
                        surface: "auth",
                        element: "div",
                        ground: "#f6f7f9",
                        background: { r: 246, g: 247, b: 249, a: 1 },
                    },
                ]),
            ],
            theme,
            project,
        })
        assert.match(wrong.failures[0].detail, /ground is #ffd23f/)
        const right = checkSurfaces({
            surfaceShots: [
                surfaceShot(
                    "auth",
                    [{ surface: "auth", ground: "#ffd23f", background: { r: 255, g: 210, b: 63, a: 1 } }],
                    [{ src: "/brand/logo-1a2b3c4d.png", element: "img" }],
                ),
            ],
            theme,
            project,
        })
        assert.deepEqual(right.failures, [])
    })

    test("an email that does not paint the email ground fails", () => {
        const result = checkSurfaces({
            surfaceShots: [],
            theme,
            project,
            emails: { messages: [{ id: "magicLink", html: '<body style="background:#f4f4f2">' }] },
        })
        assert.match(result.failures[0].detail, /email ground #ffd23f/)
    })
})
