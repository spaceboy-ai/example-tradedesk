// The cold-boot dep cache must cover every package the kernel's web source
// can import — statically or through a lazy chunk. Vite only pre-optimizes
// what its boot-time scan reaches, and a composed project ships a subset of
// the kernel's pages, so a package only a lazy chunk imports (recharts via
// ChartCard's chunk) went un-optimized until a scaffolded dashboard first
// pulled it — the mid-session re-optimize then broke the already-loaded
// graph ("Failed to fetch dynamically imported module ChartCardChart.tsx").
// web/app/optimizeDepsInclude.mjs closes that by deriving the include list
// from the installed dependency surface; this test holds the other side:
// no source file may import a package that derivation misses.
//
// Run: node --test scripts/dep-cache-coverage.test.mjs

import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "node:test"
import { optimizeDepsInclude } from "../web/app/optimizeDepsInclude.mjs"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const SOURCE_ROOTS = ["web/app/src", "web/core/src", "web/design-system/src"]

// Source-consumed workspace packages: served as source, never pre-bundled.
const WORKSPACE_PACKAGES = new Set(["@base/core", "@base/design-system"])

// Build-time only: .css.ts modules are compiled server-side by the
// vanilla-extract plugin; their imports never reach the client.
const BUILD_TIME_PACKAGES = new Set(["@vanilla-extract/css"])

/** The npm package name of a bare import specifier. */
function packageName(specifier) {
    const parts = specifier.split("/")
    return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]
}

function* walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
            yield* walk(full)
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
            yield full
        }
    }
}

/** Lex TypeScript/TSX into identifier, string, and punctuation tokens,
 * dropping comments. String contents (including JSX attribute values) stay
 * inside one string token, so words inside them are never read as code. An
 * unterminated quote ends at the line break, which limits the damage when JSX
 * text holds an apostrophe. */
function tokenize(source) {
    const tokens = []
    let i = 0
    let line = 0
    const push = (type, value) => tokens.push({ type, value, line })
    const skipTemplate = () => {
        // i is just past the opening backtick.
        while (i < source.length) {
            const c = source[i]
            if (c === "\\") i += 2
            else if (c === "`") return void i++
            else if (c === "$" && source[i + 1] === "{") {
                i += 2
                let depth = 1
                while (i < source.length && depth > 0) {
                    const d = source[i]
                    if (d === "`") {
                        i++
                        skipTemplate()
                        continue
                    }
                    if (d === "{") depth++
                    else if (d === "}") depth--
                    else if (d === "\n") line++
                    i++
                }
            } else {
                if (c === "\n") line++
                i++
            }
        }
    }
    while (i < source.length) {
        const c = source[i]
        if (c === "\n") {
            line++
            i++
        } else if (/\s/.test(c)) {
            i++
        } else if (c === "/" && source[i + 1] === "/") {
            while (i < source.length && source[i] !== "\n") i++
        } else if (c === "/" && source[i + 1] === "*") {
            const end = source.indexOf("*/", i + 2)
            const stop = end === -1 ? source.length : end + 2
            for (; i < stop; i++) if (source[i] === "\n") line++
        } else if (c === '"' || c === "'") {
            let j = i + 1
            while (j < source.length && source[j] !== c && source[j] !== "\n") j += source[j] === "\\" ? 2 : 1
            push("string", source.slice(i + 1, j))
            i = source[j] === c ? j + 1 : j
        } else if (c === "`") {
            i++
            skipTemplate()
            push("string", "")
        } else if (/[A-Za-z_$]/.test(c)) {
            let j = i + 1
            while (j < source.length && /[\w$]/.test(source[j])) j++
            push("ident", source.slice(i, j))
            i = j
        } else {
            push("punct", c)
            i++
        }
    }
    return tokens
}

/** Every bare (package) import in a source file, in real syntax only:
 * static `import ... from "x"` and `import "x"`, `export ... from "x"` (each
 * at the start of a statement), `import("x")`, and `require("x")`.
 * `import type` is erased at runtime and skipped. Strings, JSX attribute
 * values, template literals, and comments never count. */
export function bareImports(source) {
    const found = new Set()
    const tokens = tokenize(source)
    const bare = (value) => value && !value.startsWith(".") && found.add(value)
    for (let n = 0; n < tokens.length; n++) {
        const token = tokens[n]
        if (token.type !== "ident") continue
        const prev = tokens[n - 1]
        const next = tokens[n + 1]
        if (prev && prev.value === "." && prev.type === "punct") continue // member access, e.g. foo.import
        if ((token.value === "import" || token.value === "require") && next?.value === "(" && next.type === "punct") {
            const spec = tokens[n + 2]
            const close = tokens[n + 3]
            if (spec?.type === "string" && close?.value === ")" && close.type === "punct") bare(spec.value)
            continue
        }
        if (token.value !== "import" && token.value !== "export") continue
        // Static forms must begin a statement: first token, after `;` or `}`, or on a new line.
        const startsStatement =
            !prev || (prev.type === "punct" && (prev.value === ";" || prev.value === "}")) || prev.line < token.line
        if (!startsStatement) continue
        if (next?.type === "ident" && next.value === "type") {
            const after = tokens[n + 2]
            if (after && (after.value === "{" || after.value === "*" || after.type === "ident")) {
                // `import type X from` / `import type {`: erased. (`import type from "x"` is a default import named type.)
                if (!(after.type === "ident" && after.value === "from")) continue
            }
        }
        if (token.value === "import" && next?.type === "string") {
            bare(next.value) // side-effect import
            continue
        }
        for (let k = n + 1; k < tokens.length; k++) {
            const t = tokens[k]
            if (t.type === "punct" && t.value === ";") break
            if (t.type === "string") {
                const before = tokens[k - 1]
                if (before.type === "ident" && before.value === "from") bare(t.value)
                break
            }
        }
    }
    return found
}

test("every bare import in kernel web source is servable from the cold-boot dep cache", () => {
    const include = new Set(optimizeDepsInclude(path.join(repoRoot, "web/app")))
    const missing = new Map()
    for (const root of SOURCE_ROOTS) {
        for (const file of walk(path.join(repoRoot, root))) {
            // Compiled server-side by the vanilla-extract plugin.
            if (file.endsWith(".css.ts")) continue
            for (const specifier of bareImports(readFileSync(file, "utf8"))) {
                const name = packageName(specifier)
                if (WORKSPACE_PACKAGES.has(name) || BUILD_TIME_PACKAGES.has(name)) continue
                // The @ui and @ui/console aliases are the kernel's eject seams, not packages.
                if (name === "@ui" || name === "@ui/console") continue
                if (!include.has(name)) {
                    missing.set(name, path.relative(repoRoot, file))
                }
            }
        }
    }
    assert.deepEqual(
        [...missing.entries()],
        [],
        "packages imported by web source but absent from the derived optimizeDeps.include " +
            "(add them to the owning package.json dependencies): " +
            [...missing.entries()].map(([name, file]) => `${name} (${file})`).join(", "),
    )
})

test("the derived include list covers the lazy-chunk dependency that broke in the field", () => {
    const include = optimizeDepsInclude(path.join(repoRoot, "web/app"))
    assert.ok(include.includes("recharts"), "recharts (ChartCard's lazy chunk) must be pre-optimized")
})

test("bareImports matches real import, export-from, dynamic import and require syntax", () => {
    const cases = [
        ['import React from "react"', "react"],
        ["import { a, b } from 'pkg-a'", "pkg-a"],
        ['import * as ns from "@scope/pkg/sub"', "@scope/pkg/sub"],
        ['import def, { x } from "multi"', "multi"],
        ['import "side-effect"', "side-effect"],
        ['import {\n  a,\n  b,\n} from "multiline"', "multiline"],
        ['export { a } from "re-export"', "re-export"],
        ['export * from "star-export"', "star-export"],
        ['export * as ns from "ns-export"', "ns-export"],
        ['const x = await import("dynamic")', "dynamic"],
        ['const m = require("cjs")', "cjs"],
        ['const a = 1;import b from "after-semicolon"', "after-semicolon"],
        ['const lazy = () => import( "spaced" )', "spaced"],
        ['import x from "a" // trailing comment', "a"],
    ]
    for (const [source, expected] of cases) {
        assert.deepEqual([...bareImports(source)], [expected], source)
    }
})

test("bareImports ignores relative imports and type-only imports", () => {
    assert.deepEqual([...bareImports('import a from "./a"\nimport b from "../b"\nimport("./c")')], [])
    assert.deepEqual([...bareImports('import type { T } from "types-only"\nexport type { U } from "types-only"')], [])
})

test("bareImports does not treat the word import in strings, JSX attributes or comments as an import", () => {
    const falsePositives = [
        'const key = "money.orders.import"',
        'const key = \'money.orders.import\'',
        'return <Button submit="Run the import" />',
        "return <Button submit='Run the import' />",
        'const t = `Run the import "x"`',
        '// import "commented"',
        '/* import x from "block-commented" */',
        'const s = "import x from \\"quoted\\""',
        'const u = obj.import("not-a-package")',
        'const label = "do the import" + "x"',
        "return <p>Don't import \"fake\" here</p>",
    ]
    for (const source of falsePositives) {
        assert.deepEqual([...bareImports(source)], [], source)
    }
})
