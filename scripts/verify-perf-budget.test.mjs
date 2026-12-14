import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import {
    foreignTemplateSource,
    googleFamilies,
    renderBlocking,
    sourcesByFile,
} from "./verify-perf-budget.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

test("renderBlocking counts head stylesheets and classic scripts, not modules or print sheets", () => {
    const html = `<head>
        <link rel="stylesheet" href="/assets/index.css">
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sora&display=swap">
        <link rel="stylesheet" media="print" href="/print.css">
        <link rel="preconnect" href="https://fonts.gstatic.com">
        <script type="module" src="/assets/index.js"></script>
        <script src="/legacy.js"></script>
        <script defer src="/deferred.js"></script>
    </head><body><link rel="stylesheet" href="/late.css"></body>`
    const { blocking, crossOrigin } = renderBlocking(html, "http://127.0.0.1:1")
    assert.deepEqual(blocking, [
        "/assets/index.css",
        "https://fonts.googleapis.com/css2?family=Sora&display=swap",
        "/legacy.js",
    ])
    assert.deepEqual(crossOrigin, ["https://fonts.googleapis.com/css2?family=Sora&display=swap"])
})

test("googleFamilies reads every family of a css2 URL", () => {
    assert.deepEqual(
        googleFamilies(
            "https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,wght@0,400&family=Jost:wght@300..600&display=swap",
        ),
        ["Bodoni Moda", "Jost"],
    )
})

test("assets built from another template's views are flagged; the active one, kernel surfaces and shared code are not", () => {
    const templates = {
        roots: new Set(["src/View/Games/Astro", "src/View/Blank", "src/View/LoginPage"]),
        active: "src/View/Blank",
    }
    assert.equal(
        foreignTemplateSource("src/View/Games/Astro/AstroPage.tsx", templates),
        "src/View/Games/Astro",
    )
    assert.equal(foreignTemplateSource("src/View/Blank/BlankPage.tsx", templates), undefined)
    assert.equal(foreignTemplateSource("src/View/LoginPage/LoginPage.tsx", templates), undefined)
    assert.equal(foreignTemplateSource("src/main.tsx", templates), undefined)
    const sources = sourcesByFile({
        "src/View/Games/Astro/AstroPage.tsx": {
            file: "assets/AstroPage-1.js",
            src: "src/View/Games/Astro/AstroPage.tsx",
            css: ["assets/AstroPage-2.css"],
        },
        "_shared.js": { file: "assets/shared-3.js" },
    })
    assert.equal(sources.get("assets/AstroPage-2.css"), "src/View/Games/Astro/AstroPage.tsx")
    assert.equal(sources.get("assets/shared-3.js"), undefined)
})

test("the budget file states its numbers and how to change them", () => {
    const config = JSON.parse(readFileSync(path.join(root, "perf-budget.json"), "utf8"))
    assert.match(config.$comment, /deliberate|on purpose/)
    for (const key of [
        "jsKb",
        "cssKb",
        "totalKb",
        "renderBlockingRequests",
        "crossOriginRenderBlockingRequests",
    ]) {
        assert.equal(typeof config.budgets[key], "number", key)
    }
    assert.ok(
        config.pages.some((page) => page.path === "/") && config.pages.some((page) => page.path === "/login"),
    )
})
