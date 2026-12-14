// Regression test for the misdirected-agent bug: a workspace agent asked to
// "redesign this page" restyled web/app/src/View/Blank/ while the pong pack
// owned `/`, because the composed repo's AGENTS.md never said which pack was
// active. compose-pack.sh must stamp an unmissable, marker-delimited agent
// map (scripts/generate-agent-map.mjs: active key, home view dir, PACK.md
// path, routes/sections, user-editable surfaces) into AGENTS.md, and every
// catalog must carry a homeViewDir that actually exists in the kernel. The
// AGENT_MAP marker is a cross-repo contract: the platform's runtime brief
// inlines the section it finds, and its publish gate refuses templates
// without it.
//
// Run: node --test scripts/compose-pack.test.mjs

import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { test as nodeTest } from "node:test"
import { NOT_APPLICABLE, isDerivedProject } from "./lib/kernel-only.mjs"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// Kernel-only: these tests compose packs from the kernel's full catalog. In a
// project built from the starter (one pack, already made its own) they report
// one passing "not applicable" result instead of failing (scripts/lib/kernel-only.mjs).
const derived = isDerivedProject(repoRoot)
if (derived) {
    console.log(`compose-pack.test.mjs: ${NOT_APPLICABLE}`)
    nodeTest(NOT_APPLICABLE, () => {})
}
const test = derived ? () => {} : nodeTest
const packsDir = path.join(repoRoot, "packs")

const packKeys = (derived ? [] : readdirSync(packsDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((key) => existsSync(path.join(packsDir, key, "catalog.json")))

// A dev-pack switch stamps overlay state into the checkout and snapshots the
// pristine bytes to .dev/studio-overlay.json (scripts/lib/pack-switch.mjs);
// compose restores those bytes into the staged tree. Expectations about the
// kernel's pristine documents must read through the same snapshot, or the
// tests only pass with the blank pack active.
function readPristine(relativePath) {
    const statePath = path.join(repoRoot, ".dev", "studio-overlay.json")
    if (existsSync(statePath)) {
        const pristine = JSON.parse(readFileSync(statePath, "utf8")).pristine ?? {}
        if (pristine[relativePath] !== undefined) {
            return pristine[relativePath]
        }
    }
    return readFileSync(path.join(repoRoot, relativePath), "utf8")
}

test("AGENTS.md sources carry the owner-facing narration rule", () => {
    // Published templates are composed from the kernel AGENTS.md (packs) or
    // ship their own copy (standalone templates), and template publishes
    // clone repobot-base from its remote — a fix that only lives in the
    // platform's runtime prompt or in a dirty local checkout evaporates on
    // the next game publish. Pin the rule in every AGENTS.md source so
    // dropping it fails this gate instead of resurfacing as engineer-speak
    // narration to non-technical users (the Pong-to-racer transcript).
    // Markdown sources hard-wrap at ~80 cols, so match on
    // whitespace-normalized text.
    const flatten = (text) => text.replace(/\s+/g, " ")
    const kernelAgents = flatten(readFileSync(path.join(repoRoot, "AGENTS.md"), "utf8"))
    assert.ok(
        kernelAgents.includes("for the app's owner, not for an"),
        "kernel AGENTS.md lost the owner-facing narration rule",
    )
    assert.ok(
        kernelAgents.includes("never internal mechanics"),
        "kernel AGENTS.md lost the no-internal-mechanics clause",
    )
    assert.ok(
        kernelAgents.includes("image generation tool"),
        "kernel AGENTS.md lost the image-generation capability rule",
    )
    // Card-only platform actions (born of a real session: "add google
    // sign-in" on a project with no auth got both hand-wired auth AND the
    // SET_AUTH_METHODS card, whose confirm launches the platform's own
    // wiring run — duplicated work on divergent lines). The rule lives in
    // the platform's runtime brief too, but the repo copy is what agents
    // reading AGENTS.md natively see.
    assert.ok(
        kernelAgents.includes("propose the card and stop"),
        "kernel AGENTS.md lost the card-only platform-actions rule",
    )

    const templatesDir = path.join(repoRoot, "templates")
    const standaloneKeys = readdirSync(templatesDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .filter((key) => existsSync(path.join(templatesDir, key, "template.json")))
    for (const key of standaloneKeys) {
        const agentsPath = path.join(templatesDir, key, "AGENTS.md")
        assert.ok(existsSync(agentsPath), `standalone template '${key}' has no AGENTS.md`)
        const agents = flatten(readFileSync(agentsPath, "utf8"))
        assert.ok(
            agents.includes("never internal mechanics"),
            `standalone template '${key}' AGENTS.md lost the owner-facing narration rule`,
        )
        assert.ok(
            agents.includes("image generation tool"),
            `standalone template '${key}' AGENTS.md lost the image-generation capability rule`,
        )
    }
})

test("every pack catalog declares an existing homeViewDir", () => {
    assert.ok(packKeys.length > 0, "no packs found")
    for (const key of packKeys) {
        const catalog = JSON.parse(readFileSync(path.join(packsDir, key, "catalog.json"), "utf8"))
        // Derived templates inherit the base pack's home view; they declare
        // a content seed instead (validated by verify-pack-catalogs.mjs).
        if (catalog.remixOf !== undefined) {
            assert.ok(
                existsSync(path.join(packsDir, catalog.remixOf, "catalog.json")),
                `remix '${key}' points at a base pack with no catalog: ${catalog.remixOf}`,
            )
            assert.ok(
                typeof catalog.contentSeed === "string" &&
                    existsSync(path.join(repoRoot, catalog.contentSeed)),
                `remix '${key}' contentSeed does not exist: ${catalog.contentSeed}`,
            )
            continue
        }
        assert.ok(
            typeof catalog.homeViewDir === "string" && catalog.homeViewDir.length > 0,
            `pack '${key}' catalog.json is missing homeViewDir`,
        )
        assert.ok(
            existsSync(path.join(repoRoot, catalog.homeViewDir)),
            `pack '${key}' homeViewDir does not exist: ${catalog.homeViewDir}`,
        )
    }
})

test("every pack catalog declares a base from the workspace taxonomy", () => {
    // The platform's workspace groups projects around ~4 configurable base
    // templates (landing page, web app, store, game) and presents complete
    // vertical starters separately; `base` is the catalog field that
    // declares which family a pack belongs to, and `isBase: true` marks the
    // one canonical configurable base of a family. The vocabulary is
    // append-only and mirrored by the platform's TemplateRegistry
    // (packs/README.md) — never rename or remove a value.
    const baseValues = ["landing", "app", "store", "game", "content"]
    for (const key of packKeys) {
        const catalog = JSON.parse(readFileSync(path.join(packsDir, key, "catalog.json"), "utf8"))
        // Derived templates inherit the base pack's taxonomy.
        if (catalog.remixOf !== undefined) continue
        assert.ok(
            baseValues.includes(catalog.base),
            `pack '${key}' must declare base as one of ${baseValues.join(" | ")}` +
                ` (got ${JSON.stringify(catalog.base)})`,
        )
        if ("isBase" in catalog) {
            assert.equal(
                catalog.isBase,
                true,
                `pack '${key}' isBase must be exactly true when present (omit it otherwise)`,
            )
        }
        // Physical-cluster coherence: packs whose home surface lives in the
        // games cluster are `game`, and the shared full-stack app chassis
        // (View/Site) is `app` — the taxonomy names the clustering that
        // already exists, so the two must never drift apart.
        if (catalog.homeViewDir.startsWith("web/app/src/View/Games/")) {
            assert.equal(catalog.base, "game", `pack '${key}' lives in the games cluster`)
        }
        if (catalog.homeViewDir === "web/app/src/View/Site") {
            assert.equal(catalog.base, "app", `pack '${key}' lives on the View/Site app chassis`)
        }
    }
})

test("build workflows only require dispatch inputs the platform always sends non-empty", () => {
    // Incident guard: GitHub's workflow_dispatch REST API treats an empty
    // string for a `required: true` input as "not provided" and rejects the
    // dispatch with a 422. The platform legitimately sends empty backend
    // config (graphql_url) for client-only packs, so the only inputs these
    // workflows may declare required are the ones the platform can never
    // send empty. This mirrors requiredBuildWorkflowInputs in the platform's
    // GitHubAppWrapper fake — keep the two in sync.
    const alwaysNonEmptyInputs = ["kind", "build_id", "app_name"]
    for (const workflowFile of ["ios-build.yml", "android-build.yml"]) {
        const source = readFileSync(path.join(repoRoot, ".github", "workflows", workflowFile), "utf8")
        const requiredInputs = []
        // Input blocks live under `workflow_dispatch: inputs:` with the input
        // name at 12-space indent and its properties at 16-space indent.
        let currentInput = null
        for (const line of source.split("\n")) {
            const inputName = line.match(/^ {12}(\w+):\s*$/)
            if (inputName) {
                currentInput = inputName[1]
                continue
            }
            if (currentInput && /^ {16}required:\s*true\s*$/.test(line)) {
                requiredInputs.push(currentInput)
            }
        }
        assert.deepEqual(
            requiredInputs.sort(),
            [...alwaysNonEmptyInputs].sort(),
            `${workflowFile} must only mark inputs required when the platform always` +
                ` dispatches them non-empty (GitHub 422s on empty required inputs)`,
        )
    }
})

// The 2026-09-15 publish outage: every CLI script gating on
// `path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)` was a
// SILENT no-op when invoked by absolute path through a symlink — node
// canonicalizes the main module's URL, argv[1] stays as typed. macOS mktemp
// workdirs live under /var/folders (symlink to /private/var/folders), so
// publish-templates.sh composed every template without its agent map and the
// publish gate refused all of them. The scripts now share
// scripts/lib/is-entry.mjs, which realpaths the comparison; this pins the
// exact invocation shape that regressed.
test("CLI scripts run their main when invoked through a symlinked path", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "is-entry-"))
    try {
        const link = path.join(tmp, "kernel")
        execFileSync("ln", ["-s", repoRoot, link])
        // No pack argument: main() prints usage and exits 1. A broken guard
        // skips main() entirely and exits 0 with no output — the silent
        // no-op this test exists to catch.
        const result = (() => {
            try {
                execFileSync("node", [path.join(link, "scripts", "generate-agent-map.mjs")], {
                    stdio: "pipe",
                })
                return { status: 0 }
            } catch (error) {
                return { status: error.status }
            }
        })()
        assert.equal(
            result.status,
            1,
            "generate-agent-map.mjs invoked via a symlinked absolute path must run its main (usage exit 1), not silently no-op",
        )
    } finally {
        rmSync(tmp, { recursive: true, force: true })
    }
})

test("compose stamps the generated agent map into AGENTS.md", () => {
    const outputRoot = mkdtempSync(path.join(os.tmpdir(), "compose-pack-test-"))
    try {
        // The incident pack; one compose is enough since the stamp is
        // catalog-driven and the catalogs are validated above.
        const key = "blank"
        const outputDir = path.join(outputRoot, key)
        execFileSync("bash", [path.join(repoRoot, "scripts", "compose-pack.sh"), key, outputDir], {
            stdio: "pipe",
        })

        const active = JSON.parse(readFileSync(path.join(outputDir, "packs", "active.json"), "utf8"))
        assert.equal(active.key, key)

        const catalog = JSON.parse(readFileSync(path.join(packsDir, key, "catalog.json"), "utf8"))
        const agents = readFileSync(path.join(outputDir, "AGENTS.md"), "utf8")

        // The marker pair is the cross-repo contract (platform brief +
        // publish gate detect it) — both ends must survive composition.
        assert.ok(agents.includes("<!-- AGENT_MAP:v1 -->"), "AGENTS.md is missing the AGENT_MAP marker")
        assert.ok(agents.includes("<!-- /AGENT_MAP -->"), "AGENTS.md is missing the AGENT_MAP close marker")
        const sectionAt = agents.indexOf("## Pack map")
        assert.notEqual(sectionAt, -1, "AGENTS.md is missing the Pack map section")
        // The map must be the first section (right under the H1), before
        // the generic repo map, so exploring agents cannot skim past it.
        const firstSectionAt = agents.indexOf("\n## ")
        assert.equal(sectionAt, firstSectionAt + 1, "Pack map section must be the first section in AGENTS.md")
        assert.ok(agents.includes(`Active pack: **${key}**`), "missing active pack pointer")
        assert.ok(agents.includes(`\`${catalog.homeViewDir}/\``), "missing home view dir pointer")
        assert.ok(agents.includes(`packs/${key}/PACK.md`), "missing PACK.md pointer")
        // The kernel's owner-facing narration rule must survive composition
        // into the published template. (Whitespace-normalized: markdown
        // sources hard-wrap.)
        assert.ok(
            agents.replace(/\s+/g, " ").includes("never internal mechanics"),
            "composed AGENTS.md lost the owner-facing narration rule",
        )
        assert.ok(
            agents.replace(/\s+/g, " ").includes("image generation tool"),
            "composed AGENTS.md lost the image-generation capability rule",
        )
        assert.ok(
            agents.replace(/\s+/g, " ").includes("propose the card and stop"),
            "composed AGENTS.md lost the card-only platform-actions rule",
        )

        // Native twins of packs/active.json: compose must stamp the pack key
        // into the compiled ActivePack constants so the iOS/Android home
        // surfaces match the web home surface.
        const activePackSwift = readFileSync(
            path.join(outputDir, "ios", "App", "Config", "ActivePack.swift"),
            "utf8",
        )
        assert.ok(
            activePackSwift.includes(`static let key = "${key}"`),
            "ActivePack.swift was not stamped with the pack key",
        )
        const activePackKotlin = readFileSync(
            path.join(
                outputDir,
                "android",
                "app",
                "src",
                "main",
                "kotlin",
                "com",
                "baseapp",
                "android",
                "config",
                "ActivePack.kt",
            ),
            "utf8",
        )
        // Pristine kernel defaults: the platform's agent-free template flip
        // restores these when flipping to a pack without its own manifest or
        // landing skeleton — without them, a Site-cluster manifest stamped by
        // an earlier flip keeps owning `/` forever.
        assert.equal(
            readFileSync(path.join(outputDir, "packs", ".defaults", "repobot.project.json"), "utf8"),
            readPristine("repobot.project.json"),
            "packs/.defaults/repobot.project.json must be the kernel's pristine manifest",
        )
        assert.equal(
            readFileSync(path.join(outputDir, "packs", ".defaults", "repobot.landing.json"), "utf8"),
            readPristine("repobot.landing.json"),
            "packs/.defaults/repobot.landing.json must be the kernel's pristine landing document",
        )
        assert.equal(
            readFileSync(path.join(outputDir, "packs", ".defaults", "repobot.theme.json"), "utf8"),
            readPristine("repobot.theme.json"),
            "packs/.defaults/repobot.theme.json must be the kernel's pristine theme document",
        )
        assert.equal(
            readFileSync(path.join(outputDir, "packs", ".defaults", "repobot.content.json"), "utf8"),
            readPristine("repobot.content.json"),
            "packs/.defaults/repobot.content.json must be the kernel's pristine content contract",
        )

        assert.ok(
            activePackKotlin.includes(`const val KEY = "${key}"`),
            "ActivePack.kt was not stamped with the pack key",
        )

        // Regression test for the stale-generated-types bug: a project created
        // from a published template hit TS errors because the composed repo
        // shipped generated GraphQL types that predated the kernel's Shop
        // operations. compose-pack.sh must run codegen so the staged tree
        // always carries generated types matching its schema + operations.
        const webTypes = readFileSync(
            path.join(outputDir, "web", "app", "src", "generated", "graphql", "types.ts"),
            "utf8",
        )
        const kernelWebTypes = readFileSync(
            path.join(repoRoot, "web", "app", "src", "generated", "graphql", "types.ts"),
            "utf8",
        )
        assert.equal(webTypes, kernelWebTypes, "composed web types diverge from fresh codegen")
        assert.ok(
            webTypes.includes("useShopProductQuery"),
            "composed web types are missing hooks for the kernel's Shop operations",
        )
        assert.ok(
            existsSync(path.join(outputDir, "firebase", "functions", "generated", "GraphqlResolverTypes.ts")),
            "composed repo is missing firebase/functions generated resolver types",
        )

        // The deploy manifest defaults auth methods to email codes for packs
        // that don't declare any (the zero-setup method every provisioned
        // project supports).
        const manifest = JSON.parse(readFileSync(path.join(outputDir, "repobot.deploy.json"), "utf8"))
        assert.deepEqual(manifest.authMethods, ["email-code"])
        // A pack without a content seed declares no manageable domains —
        // absence, not an empty list, so the platform's Manage gate reads
        // pre-contract and domainless manifests identically.
        assert.ok(
            !("contentDomains" in manifest),
            "a pack without a content seed must not declare contentDomains",
        )
        // Same posture for form kinds: a pack with no managed forms carries
        // no formKinds key at all — the dashboard's typed views gate on
        // presence, and pre-kind manifests read identically to kindless ones.
        assert.ok(!("formKinds" in manifest), "a pack without declared forms must not carry formKinds")
        // The base taxonomy rides the manifest so the platform can place the
        // project in the workspace without re-reading the pack catalog. A
        // starter project (every game) carries no isBase key at all —
        // absence, not false, is the "not a configurable base" signal.
        assert.equal(manifest.base, "app", "manifest must carry the pack's base family")
        assert.ok(!("isBase" in manifest), "a starter project must not carry isBase in the manifest")

        // The theme contract must ship in every composed template: the design
        // system derives its tokens from it, and agents are taught (AGENTS.md)
        // to edit it first for restyling requests. A composed tree without it
        // would fall back to defaults silently and orphan the /theme recipe.
        const themePath = path.join(outputDir, "repobot.theme.json")
        assert.ok(existsSync(themePath), "composed repo is missing repobot.theme.json")
        const theme = JSON.parse(readFileSync(themePath, "utf8"))
        assert.ok(
            typeof theme.brand?.primary === "string" && theme.brand.primary.startsWith("#"),
            "repobot.theme.json lost its brand.primary default",
        )
        assert.ok(agents.includes("repobot.theme.json"), "composed AGENTS.md lost the theming recipe pointer")
        // The landing layout contract ships too; packs without a landing
        // surface (blank) keep the kernel default document untouched.
        const kernelLanding = readPristine("repobot.landing.json")
        const stagedLanding = readFileSync(path.join(outputDir, "repobot.landing.json"), "utf8")
        assert.equal(
            stagedLanding,
            kernelLanding,
            "a pack without a landing surface must keep the kernel's repobot.landing.json",
        )
        // Same for the business-content contract: packs without manageable
        // business facts (blank) keep the kernel default document untouched.
        assert.equal(
            readFileSync(path.join(outputDir, "repobot.content.json"), "utf8"),
            readPristine("repobot.content.json"),
            "a pack without a content seed must keep the kernel's repobot.content.json",
        )
        // The eject seam ships with every template: the @ui registry and the
        // pristine manifest that guards the base design system.
        assert.ok(
            existsSync(path.join(outputDir, "web", "app", "src", "Theme", "ui.ts")),
            "composed repo is missing the @ui registry (web/app/src/Theme/ui.ts)",
        )
        assert.ok(
            existsSync(path.join(outputDir, "web", "design-system", ".pristine-manifest.json")),
            "composed repo is missing the design-system pristine manifest",
        )
        // The other pristine surfaces the platform's kernel refresh covers
        // (verify-ds-pristine.mjs SURFACES) ship their manifests too — the
        // visual surfaces and the backend surfaces alike, because the
        // refresh classifier reads the OLD manifest out of the customer
        // repo to prove which files are still pristine.
        for (const surfaceDir of [
            "web/app/src/View/Landing",
            "web/app/src/View/Site",
            "packs",
            "firebase/functions/migrations",
            "firebase/functions/src/Services",
            "firebase/functions/src/DependencyWrappers",
            "firebase/functions/src/Graphql/Resolvers",
            "Graphql/Core",
            "web/core",
        ]) {
            assert.ok(
                existsSync(path.join(outputDir, ...surfaceDir.split("/"), ".pristine-manifest.json")),
                `composed repo is missing the ${surfaceDir} pristine manifest`,
            )
        }

        // Packs without their own repobot.project.json keep the kernel's
        // empty IA manifest (the setup flow owns it from there).
        const iaManifest = JSON.parse(readFileSync(path.join(outputDir, "repobot.project.json"), "utf8"))
        assert.equal(iaManifest.marketing.pages.length, 0, "blank compose leaked marketing pages")
        assert.equal(
            iaManifest.dashboard.destinations.length,
            0,
            "blank compose leaked dashboard destinations",
        )

        // Local build artifacts ignored only by NESTED .gitignore files must
        // still be excluded from the staged tree: compose-pack.sh's rsync
        // reads the root .gitignore alone, so these need root-level entries.
        // Beyond bloat, copying a live Gradle build dir makes the rsync fail
        // nondeterministically (files vanish mid-copy during a concurrent
        // build) — which broke template publishes.
        for (const artifact of [
            ["android", "app", "build"],
            ["android", ".gradle"],
            ["android", ".kotlin"],
            ["android", "local.properties"],
            ["node_modules"],
        ]) {
            assert.ok(
                !existsSync(path.join(outputDir, ...artifact)),
                `composed repo leaked local artifact: ${artifact.join("/")}`,
            )
        }
    } finally {
        rmSync(outputRoot, { recursive: true, force: true })
    }
})

test("compose emits authMethods and stamps them into native configs", () => {
    const outputRoot = mkdtempSync(path.join(os.tmpdir(), "compose-pack-auth-test-"))
    try {
        // The auth pack declares the zero-setup method set; compose must
        // carry it to the platform (repobot.deploy.json drives auth
        // provisioning + VITE_AUTH_METHODS) and to both native apps (which
        // compile AUTH_METHODS from their config files).
        const outputDir = path.join(outputRoot, "auth")
        execFileSync("bash", [path.join(repoRoot, "scripts", "compose-pack.sh"), "auth", outputDir], {
            stdio: "pipe",
        })

        const declared = JSON.parse(
            readFileSync(path.join(packsDir, "auth", "catalog.json"), "utf8"),
        ).authMethods
        assert.ok(Array.isArray(declared) && declared.length > 0, "auth pack lost its authMethods")

        const manifest = JSON.parse(readFileSync(path.join(outputDir, "repobot.deploy.json"), "utf8"))
        assert.deepEqual(manifest.authMethods, declared)

        const stamped = declared.join(",")
        for (const plist of ["Config.sandbox.plist", "Config.dev.plist", "Config.prod.plist"]) {
            const contents = readFileSync(path.join(outputDir, "ios", "App", "Config", plist), "utf8")
            assert.ok(
                /<key>AUTH_METHODS<\/key>\s*<string>([^<]*)<\/string>/.exec(contents)?.[1] === stamped,
                `${plist} was not stamped with AUTH_METHODS=${stamped}`,
            )
        }
        for (const flavor of ["sandbox", "development", "production"]) {
            const contents = readFileSync(
                path.join(outputDir, "android", "app", "src", flavor, "assets", "config.properties"),
                "utf8",
            )
            assert.ok(
                contents.includes(`AUTH_METHODS=${stamped}`),
                `${flavor} config.properties was not stamped with AUTH_METHODS=${stamped}`,
            )
        }

        // The auth pack ships in light mode: its catalog theme overlay must be
        // merged into repobot.theme.json (keeping the kernel's other defaults)
        // and the native theme constants regenerated to match.
        const theme = JSON.parse(readFileSync(path.join(outputDir, "repobot.theme.json"), "utf8"))
        assert.equal(theme.mode, "light", "auth pack theme overlay was not stamped")
        assert.ok(
            typeof theme.brand?.primary === "string" && theme.brand.primary.startsWith("#"),
            "theme overlay dropped the kernel's brand defaults",
        )
        const generatedSwift = readFileSync(
            path.join(outputDir, "ios", "App", "View", "Theme", "GeneratedTheme.swift"),
            "utf8",
        )
        assert.ok(
            generatedSwift.includes('static let defaultMode = "light"'),
            "native theme constants were not regenerated after the theme overlay",
        )
    } finally {
        rmSync(outputRoot, { recursive: true, force: true })
    }
})

test("REPOBOT_COMPOSE_SKIP_CODEGEN=1 skips the kernel-wide prep", () => {
    // Batch callers (template publish, image staging) compose many packs
    // from one unchanging checkout and run the kernel-wide prep (theme gate
    // + codegen, ~40s) exactly once, passing the skip flag for every compose
    // after the first. Pin that the flag really skips codegen: a flagged
    // compose must stage generated files as they sit on disk, untouched.
    // Dropping the flag would silently re-serialize deploys into N codegen
    // passes — the regression this test exists to catch.
    const outputRoot = mkdtempSync(path.join(os.tmpdir(), "compose-pack-skip-test-"))
    const typesPath = path.join(repoRoot, "web", "app", "src", "generated", "graphql", "types.ts")
    const originalTypes = readFileSync(typesPath, "utf8")
    const marker = "// compose-pack-skip-codegen-test-marker"
    try {
        writeFileSync(typesPath, `${originalTypes}\n${marker}\n`)
        const outputDir = path.join(outputRoot, "blank")
        execFileSync("bash", [path.join(repoRoot, "scripts", "compose-pack.sh"), "blank", outputDir], {
            stdio: "pipe",
            env: { ...process.env, REPOBOT_COMPOSE_SKIP_CODEGEN: "1" },
        })
        const stagedTypes = readFileSync(
            path.join(outputDir, "web", "app", "src", "generated", "graphql", "types.ts"),
            "utf8",
        )
        assert.ok(
            stagedTypes.includes(marker),
            "flagged compose regenerated code: REPOBOT_COMPOSE_SKIP_CODEGEN=1 must skip codegen",
        )
        // The pack-level stamps must still run under the flag — skipping is
        // only about the kernel-wide prep, never the per-pack composition.
        const active = JSON.parse(readFileSync(path.join(outputDir, "packs", "active.json"), "utf8"))
        assert.equal(active.key, "blank", "flagged compose skipped the per-pack stamps")
    } finally {
        writeFileSync(typesPath, originalTypes)
        rmSync(outputRoot, { recursive: true, force: true })
    }
})
