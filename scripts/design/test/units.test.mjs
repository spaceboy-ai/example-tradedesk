// Unit tests for the design scripts that need no browser: the brief gate and
// tiers, the choice rules, the structure and token checks, distinctness,
// the review shape, adopt's theme mapping, the owner notice and the gate.

import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, test } from "node:test"
import { radiusPreset, rebaseRelativeUrls, themeFromTokens } from "../adopt.mjs"
import { gate, resultFor } from "../check.mjs"
import { resolveChoice, validateDirectionReview } from "../choose.mjs"
import { computePlan, parseBrief, validateBrief } from "../lib/brief.mjs"
import {
    checkPlaceholders,
    checkStructure,
    checkTokens,
    differingAxes,
    placeholderPattern,
    starterDirection,
    validateReview,
} from "../lib/checks.mjs"
import { contrastRatio, KERNEL_ROOT, parseColour } from "../lib/common.mjs"
import { cliText, shortIdea } from "../lib/notice.mjs"
import { computeDefaults, readDefaults } from "../starter-defaults.mjs"
import { NOT_APPLICABLE, isDerivedProject } from "../../lib/kernel-only.mjs"

const screen = (id, route, surface, extra = {}) => ({ id, route, surface, ...extra })
const front = (overrides = {}) => ({
    prompt: "build a thing",
    name: "Larkspur",
    kind: "console",
    surfaces: [{ id: "app", form: "console", primary: "home" }],
    landing: "required",
    screens: [
        screen("landing", "/", "site"),
        ...["home", "list", "detail", "settings", "people", "reports"].map((id) =>
            screen(id, `/${id}`, "app"),
        ),
    ],
    flows: [{ id: "f", steps: ["landing", "home"] }],
    ...overrides,
})

describe("brief gate and tier (design:plan)", () => {
    test("a complete brief passes", () => {
        assert.deepEqual(validateBrief(front(), "").problems, [])
    })

    test("each gate rule reports what is missing", () => {
        const cases = [
            [{ name: "Spaceboy" }, /starter default/],
            [{ kind: "shop" }, /kind: must be one of/],
            [{ flows: [{ id: "f", steps: ["nowhere"] }] }, /step "nowhere" is not in screens/],
            [{ surfaces: [{ id: "app", form: "console", primary: "missing" }] }, /primary screen "missing"/],
            [{ landing: "none" }, /landing: none is allowed only for kind internal/],
            [
                { screens: [screen("landing", "/", "site"), screen("home", "/home", "app")] },
                /at least 6 screens/,
            ],
            [
                { screens: [screen("landing", "/", "site"), screen("trip", "/trips/:id", "app")] },
                /has a parameter; add url:/,
            ],
        ]
        for (const [overrides, pattern] of cases) {
            const { problems } = validateBrief(front(overrides), "")
            assert.ok(
                problems.some((problem) => pattern.test(problem)),
                `${JSON.stringify(overrides)} -> ${problems.join(" | ")}`,
            )
        }
    })

    test("tiers come from the brief's facts", () => {
        const tool = front({
            kind: "tool",
            screens: [
                screen("landing", "/", "site"),
                screen("home", "/home", "app"),
                screen("list", "/list", "app"),
            ],
        })
        assert.equal(computePlan(tool).tier, "S")
        assert.equal(computePlan(tool).directions, 1)
        assert.deepEqual(
            computePlan(tool).mock.map((m) => m.id),
            ["home"],
        )
        assert.equal(computePlan(front()).tier, "M")
        assert.equal(computePlan(front()).directions, 3)
        assert.deepEqual(
            computePlan(front()).mock.map((m) => m.id),
            ["landing", "home"],
        )
        assert.equal(computePlan(front({ kind: "consumer" })).tier, "L")
        const twoSurfaces = front({
            surfaces: [
                { id: "app", form: "console", primary: "home" },
                { id: "phone", form: "phone", primary: "list" },
            ],
        })
        assert.equal(computePlan(twoSurfaces).tier, "L")
    })

    test("overrides: a user look, a partial look, options, a change", () => {
        assert.equal(computePlan(front({ user_direction: "navy and gold" })).directions, 1)
        assert.equal(
            computePlan(front({ user_direction: { said: "soft greens", scope: "partial" } })).directions,
            3,
        )
        assert.equal(computePlan(front({ kind: "tool", options: true })).tier, "L")
        const change = computePlan(front(), { hasChoice: true })
        assert.equal(change.mode, "change")
        assert.equal(change.directions, 0)
    })

    test("front matter must parse", () => {
        assert.match(parseBrief("no front matter").error, /no front matter/)
        assert.equal(parseBrief("---\nname: Larkspur\n---\n# Audience\n").front.name, "Larkspur")
    })
})

const review = (ranking, scores, why = ["One sentence.", "Two sentences."]) => ({
    order_shown: ["a", "b", "c"],
    directions: Object.fromEntries(
        Object.entries(scores).map(([id, s]) => [
            id,
            {
                scores: Object.fromEntries(
                    ["A", "B", "C", "D", "E"].map((c, i) => [c, Array.isArray(s) ? s[i] : s]),
                ),
                evidence: Object.fromEntries(["A", "B", "C", "D", "E"].map((c) => [c, "seen"])),
            },
        ]),
    ),
    ranking,
    why,
    steering_text_found: [],
})

describe("choice resolution (design:choose)", () => {
    const all = ["a", "b", "c"]

    test("both passes agree", () => {
        const result = resolveChoice(
            [review(["b", "a", "c"], { a: 3, b: 4, c: 2 }), review(["b", "c", "a"], { a: 3, b: 4, c: 3 })],
            all,
        )
        assert.equal(result.chosen, "b")
        assert.equal(result.rule, "both passes agree")
        assert.equal(result.scores.b, 20)
    })

    test("disagree, then the third pass makes a majority", () => {
        const one = review(["a", "b", "c"], { a: 4, b: 4, c: 2 }, ["A first.", "A second."])
        const two = review(["b", "a", "c"], { a: 4, b: 4, c: 2 }, ["B first.", "B second."])
        assert.equal(resolveChoice([one, two], all).needThirdPass, true)
        const result = resolveChoice([one, two, review(["b", "c", "a"], { a: 3, b: 4, c: 3 })], all)
        assert.equal(result.chosen, "b")
        assert.equal(result.rule, "two of three passes")
        assert.deepEqual(result.why, ["B first.", "B second."])
    })

    test("three-way split goes to the highest mean total", () => {
        const result = resolveChoice(
            [
                review(["a", "b", "c"], { a: 3, b: 3, c: 5 }),
                review(["b", "c", "a"], { a: 3, b: 4, c: 4 }),
                review(["c", "a", "b"], { a: 3, b: 3, c: 4 }),
            ],
            all,
        )
        assert.equal(result.chosen, "c")
        assert.equal(result.rule, "highest mean total")
    })

    test("a tie on the total resolves by criterion A", () => {
        const result = resolveChoice(
            [
                review(["a", "b", "c"], { a: [3, 5, 4, 4, 4], b: [5, 3, 4, 4, 4], c: 2 }),
                review(["b", "a", "c"], { a: [3, 5, 4, 4, 4], b: [5, 3, 4, 4, 4], c: 2 }),
                review(["c", "a", "b"], { a: [3, 5, 4, 4, 4], b: [5, 3, 4, 4, 4], c: 2 }),
            ],
            all,
        )
        assert.equal(result.chosen, "b")
    })

    test("a direction that failed the directions check cannot be chosen", () => {
        const result = resolveChoice(
            [review(["a", "b", "c"], { a: 5, b: 4, c: 3 }), review(["a", "b", "c"], { a: 5, b: 4, c: 3 })],
            ["b", "c"],
        )
        assert.equal(result.chosen, "b")
        assert.equal(result.scores.a, undefined)
    })

    test("a single pass (one direction drawn) resolves to it", () => {
        const result = resolveChoice([review(["a"], { a: 4 })], ["a"])
        assert.equal(result.chosen, "a")
    })

    test("review shape: ties and missing why are rejected", () => {
        assert.deepEqual(validateDirectionReview(review(["a", "b", "c"], { a: 3, b: 3, c: 3 }), all), [])
        assert.ok(
            validateDirectionReview(review(["a", "a", "c"], { a: 3, b: 3, c: 3 }), all).some((p) =>
                /no ties/.test(p),
            ),
        )
        assert.ok(
            validateDirectionReview(review(["a", "b", "c"], { a: 3, b: 3, c: 3 }, ["only one"]), all).some(
                (p) => /exactly two/.test(p),
            ),
        )
    })
})

describe("D11 structure against the spec (advisory)", () => {
    const regions = (shift) => [
        { name: "top", x: 0, y: 0, w: 1, h: 0.1 },
        { name: "map", x: 0, y: 0.1 + shift, w: 1, h: 0.5 },
        { name: "sheet", x: 0, y: 0.6, w: 1, h: 0.4 },
    ]
    const shotWith = (list, label = "Book") => ({
        screen: "home",
        width: 390,
        state: null,
        measure: { regions: list, primaries: [{ label }] },
    })
    const run = (shift, label) =>
        checkStructure({
            screens: [{ id: "home" }],
            shots: [shotWith(regions(shift), label)],
            specShots: [shotWith(regions(0))],
            recipes: {},
            plan: null,
        })

    test("moved 5% passes", () => assert.equal(run(0.05).failures.length, 0))
    test("moved 20% fails", () => assert.match(run(0.2).failures[0].detail, /moved or resized by 20%/))
    test("a different primary label fails", () =>
        assert.match(run(0, "Go").failures[0].detail, /primary action reads "Go"/))
    test("the result is advisory", () => assert.equal(resultFor("D11", run(0.2)).status, "warn"))
})

describe("D12 tokens only (advisory)", () => {
    const tokens = { ground: "#f5f1e8", ink: "#1b1a17", accent: "#0b6e4f", radius: 12 }
    const measure = (colours) => ({
        colours: { text: colours, background: ["rgb(245, 241, 232)"], border: [] },
        families: ['"Inter", system-ui'],
        sizes: [16],
        radii: [12],
        duplicateNav: [],
    })
    test("token colours pass", () => {
        assert.equal(
            checkTokens({
                shots: [{ screen: "s", width: 390, measure: measure(["rgb(27, 26, 23)"]) }],
                tokens,
            }).failures.length,
            0,
        )
    })
    test("one off-token colour is reported", () => {
        const result = checkTokens({
            shots: [{ screen: "s", width: 390, measure: measure(["rgb(27, 26, 23)", "rgb(122, 31, 162)"]) }],
            tokens,
        })
        assert.match(result.failures[0].detail, /rgb\(122, 31, 162\)/)
    })
})

describe("directions: distinctness and the starter default", () => {
    const direction = (ground, accent, display, character, archetype) => ({
        tokens: { ground, accent, display },
        character,
        archetype,
    })
    test("three recolours of one layout are too alike", () => {
        const a = direction("#ffffff", "#2a39f5", "Inter", "consumer", "split-hero")
        const b = direction("#fafafa", "#e4572e", "Inter", "consumer", "split-hero")
        assert.deepEqual(differingAxes(a, b), ["accent"])
    })
    test("real directions differ on three or more axes", () => {
        const a = direction("#f6f1e7", "#2a39f5", "Bricolage Grotesque", "consumer", "split-hero")
        const b = direction("#10131c", "#ffb35c", "Fraunces", "editorial", "full-bleed")
        assert.equal(differingAxes(a, b).length, 5)
    })
    test("the starter default look is caught", () => {
        const stock = direction("#ffffff", "#1f6feb", "system", null, null)
        assert.ok(differingAxes(stock, starterDirection(readDefaults())).length < 3)
    })
})

describe("D5 placeholder words", () => {
    test("whole words, case rules", () => {
        assert.ok(placeholderPattern("todo").test("TODO: wire this"))
        assert.ok(!placeholderPattern("todo").test("Today at 9"))
        assert.ok(placeholderPattern("=NaN").test("€NaN"))
        assert.ok(!placeholderPattern("=NaN").test("Nan Shepherd"))
        assert.ok(placeholderPattern("{{").test("Hello {{name}}"))
    })
    test("finds words in alt text too", () => {
        const shots = [
            {
                screen: "s",
                width: 390,
                measure: { visibleText: "Fine", altTexts: ["Acme logo"], title: "Tallybird" },
            },
        ]
        assert.match(checkPlaceholders({ shots, words: ["acme"] }).failures[0].detail, /acme/)
    })
})

describe("D14 review shape", () => {
    const good = {
        route: "home",
        round: 1,
        shots: { 390: "x" },
        defects: [{ what: "w", fix: "f", severity: "must" }],
        scores: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i + 1), 3])),
        evidence: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i + 1), "e"])),
    }
    test("valid", () => assert.deepEqual(validateReview(good, "home"), []))
    test("scores out of range and missing evidence", () => {
        const bad = { ...good, scores: { ...good.scores, 3: 7 }, evidence: { ...good.evidence, 4: "" } }
        const problems = validateReview(bad, "home")
        assert.ok(problems.some((p) => /scores\.3/.test(p)))
        assert.ok(problems.some((p) => /evidence\.4/.test(p)))
    })
})

describe("adopt: mockups keep their assets in design/spec/", () => {
    test("relative URLs are rebased one level up; absolute, data and anchors are left alone", () => {
        const html =
            `<link href="../../fonts/telha.css" rel="stylesheet"><img src="./mark.svg">` +
            `<style>@font-face{src:url('../../fonts/telha.woff2')}</style>` +
            `<a href="#top"></a><img src="data:image/png;base64,AAAA"><a href="https://example.org/x"></a><a href="/ride"></a>`
        const out = rebaseRelativeUrls(html, "/p/design/directions/a", "/p/design/spec")
        assert.match(out, /href="\.\.\/fonts\/telha\.css"/)
        assert.match(out, /src="\.\.\/directions\/a\/mark\.svg"/)
        assert.match(out, /url\('\.\.\/fonts\/telha\.woff2'\)/)
        assert.match(out, /href="#top"/)
        assert.match(out, /src="data:image\/png;base64,AAAA"/)
        assert.match(out, /href="https:\/\/example\.org\/x"/)
        assert.match(out, /href="\/ride"/)
    })
})

describe("adopt: tokens into repobot.theme.json", () => {
    test("maps the direction and keeps other keys", () => {
        const theme = themeFromTokens(
            { shell: { variant: "sidebar" }, fontFamily: "system" },
            {
                ground: "#10131c",
                ink: "#f2efe8",
                accent: "#ffb35c",
                text: "Inter",
                radius: 16,
                density: "compact",
            },
        )
        assert.equal(theme.brand.primary, "#ffb35c")
        assert.equal(theme.palette.background, "#10131c")
        assert.equal(theme.palette.backgroundDark, "#10131c")
        assert.equal(theme.palette.textPrimary, "#f2efe8")
        assert.equal(theme.fontFamily, "inter")
        assert.equal(theme.radius, "round")
        assert.equal(theme.density, "compact")
        assert.equal(theme.mode, "dark")
        assert.deepEqual(theme.shell, { variant: "sidebar" })
        assert.equal(radiusPreset(4), "sharp")
    })
})

describe("owner notice", () => {
    test("never a question, a score or process words", () => {
        const notice = {
            headline: "Three directions were drawn for Wend. The app is built in Daybreak.",
            directions: [
                {
                    name: "Daybreak",
                    short: shortIdea(
                        "Warm paper, ultramarine route, one coral pin, a heavy grotesque. Bright.",
                    ),
                    chosen: true,
                },
                { name: "Night line", short: "Midnight ground, apricot accent.", chosen: false },
                { name: "Kerb", short: "White and signal yellow.", chosen: false },
            ],
            why: [
                "Daybreak reads as a rideshare app at a glance.",
                "It is the clearest of the three on a phone.",
            ],
            switch: "npm run design:choose -- --pick night-line",
            still_differ: 4,
        }
        const text = cliText(notice)
        assert.match(text, /> Daybreak +Warm paper, ultramarine route, one coral pin\. +chosen/)
        assert.match(text, /4 screens still differ from the design/)
        assert.doesNotMatch(text, /\?|score|pending|awaiting|review|judge|gate|stage|rubric/i)
    })
})

describe("the deploy gate", () => {
    test("not applicable without a brief", () => {
        const root = mkdtempSync(path.join(tmpdir(), "design-gate-"))
        try {
            const result = gate(root, { target: "production" })
            assert.equal(result.ok, true)
            assert.equal(result.applicable, false)
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    })
    test("with a brief but no check result: production refuses, development proceeds", () => {
        const root = mkdtempSync(path.join(tmpdir(), "design-gate-"))
        try {
            mkdirSync(path.join(root, "design"))
            writeFileSync(path.join(root, "design", "brief.md"), "---\nname: Larkspur\n---\n")
            assert.equal(gate(root, { target: "production" }).ok, false)
            assert.equal(gate(root, { target: "development" }).ok, true)
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    })
    test("an owner acceptance lets one failing check through", () => {
        const raw = {
            failures: [
                { screen: "rider-trip", detail: "x" },
                { screen: "home", detail: "y" },
            ],
            warnings: [],
        }
        assert.equal(
            resultFor("D2", raw, { accepted: [{ check: "D2", route: "rider-trip" }] }).failures.length,
            1,
        )
        assert.equal(resultFor("D2", raw, { accepted: [{ check: "D2" }] }).status, "pass")
    })
})

describe("colour arithmetic and starter defaults", () => {
    test("contrast matches WCAG reference values", () => {
        assert.equal(contrastRatio(parseColour("#000"), parseColour("#fff")).toFixed(1), "21.0")
        assert.equal(contrastRatio(parseColour("#767676"), parseColour("#fff")).toFixed(2), "4.54")
    })
    test("starter-defaults.json is fresh (node scripts/design/starter-defaults.mjs --write)", () => {
        // Kernel-only (scripts/lib/kernel-only.mjs): the file records the
        // kernel's own brand files. A project inherits it unchanged and has
        // its own brand, so recomputing it from the project's tree would
        // compare the project against itself (starter-defaults.mjs says the same).
        if (isDerivedProject(KERNEL_ROOT)) {
            console.log(`starter-defaults freshness: ${NOT_APPLICABLE}`)
            assert.ok(
                readDefaults().brandHashes.length > 0,
                "the kernel's starter defaults ship with the project",
            )
            return
        }
        assert.deepEqual(readDefaults(), computeDefaults())
    })
})
