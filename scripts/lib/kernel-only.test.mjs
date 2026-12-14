// Kernel-only gates pass as "not applicable" in a project built from the
// starter and still run (and fail when broken) in the kernel repo; the
// project-shape predicates, the CI workflow's gating per shape, and the
// shape-aware docs check and pre-commit hook (docs/project-checks.md).
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import {
    DEPLOY_MANIFEST_FILE,
    NOT_APPLICABLE,
    TEMPLATE_REF_FILE,
    checkPlan,
    githubOutputLines,
    hasCustomWebApp,
    isClientOnly,
    isDerivedProject,
    isKernel,
    isStarterBuildScript,
    nextSteps,
    projectShape,
} from "./kernel-only.mjs"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")

// Runs in derived projects too (it ships with them), so it only judges temporary trees.
test("a tree without the stamp is the kernel; a stamped tree is a derived project", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "kernel-only-"))
    try {
        assert.equal(isDerivedProject(dir), false)
        writeFileSync(path.join(dir, TEMPLATE_REF_FILE), "rt-fixture\n")
        assert.equal(isDerivedProject(dir), true)
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

test("compose-pack.test.mjs passes as not applicable in a derived project without composing anything", () => {
    // A tree with no packs at all: in the kernel the same file would fail at once.
    const dir = mkdtempSync(path.join(os.tmpdir(), "kernel-only-compose-"))
    try {
        mkdirSync(path.join(dir, "scripts", "lib"), { recursive: true })
        copyFileSync(path.join(repoRoot, "scripts", "compose-pack.test.mjs"), path.join(dir, "scripts", "compose-pack.test.mjs"))
        copyFileSync(path.join(repoRoot, "scripts", "lib", "kernel-only.mjs"), path.join(dir, "scripts", "lib", "kernel-only.mjs"))
        // Without NODE_TEST_CONTEXT the child is a top-level run with its own exit status.
        const { NODE_TEST_CONTEXT: _parent, ...env } = process.env
        const run = () =>
            spawnSync(process.execPath, ["--test", "scripts/compose-pack.test.mjs"], { cwd: dir, env, encoding: "utf8" })

        const kernelShaped = run()
        assert.notEqual(kernelShaped.status, 0, "without the stamp the kernel-only tests must run (and fail here)")

        writeFileSync(path.join(dir, TEMPLATE_REF_FILE), "rt-fixture\n")
        const derived = run()
        assert.equal(derived.status, 0, derived.stdout + derived.stderr)
        assert.match(derived.stdout, /# pass 1/)
        assert.ok(derived.stdout.includes(NOT_APPLICABLE))
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

// ---------------------------------------------------------------- project shape (docs/project-checks.md)

const STARTER_BUILD =
    "tsc --noEmit --incremental --tsBuildInfoFile node_modules/.cache/repobot-typecheck.tsbuildinfo && vite build"

/**
 * The four shapes the table covers, as minimal trees: the kernel itself; a
 * full-stack product with its own brand (Wishreel); a client-only site still
 * on the starter's web app; a client-only game with its own build script
 * (Santa Pickleball).
 */
const FIXTURES = {
    kernel: { stamp: false, deploy: undefined, build: STARTER_BUILD },
    "derived full-stack, own brand": {
        stamp: true,
        deploy: { packKey: "auth", base: "app", clientOnly: false, capabilities: ["AUTH", "DATABASE"] },
        build: STARTER_BUILD,
    },
    "client-only, starter web app": {
        stamp: true,
        deploy: { packKey: "blank", base: "app", clientOnly: true, capabilities: [] },
        build: STARTER_BUILD,
    },
    "client-only, custom build": {
        stamp: true,
        deploy: { packKey: "blank", base: "app", clientOnly: true, capabilities: ["IOS", "ANDROID"] },
        build: "node build-game.mjs",
    },
}

const EXPECTED_SHAPES = {
    kernel: { kernel: true, derived: false, clientOnly: false, customWebApp: false },
    "derived full-stack, own brand": { kernel: false, derived: true, clientOnly: false, customWebApp: false },
    "client-only, starter web app": { kernel: false, derived: true, clientOnly: true, customWebApp: false },
    "client-only, custom build": { kernel: false, derived: true, clientOnly: true, customWebApp: true },
}

function materialise(fixture) {
    const dir = mkdtempSync(path.join(os.tmpdir(), "project-shape-"))
    if (fixture.stamp) writeFileSync(path.join(dir, TEMPLATE_REF_FILE), "rt-fixture\n")
    if (fixture.deploy) writeFileSync(path.join(dir, DEPLOY_MANIFEST_FILE), JSON.stringify(fixture.deploy))
    mkdirSync(path.join(dir, "web", "app"), { recursive: true })
    writeFileSync(
        path.join(dir, "web", "app", "package.json"),
        JSON.stringify({ name: "app", scripts: { build: fixture.build } }),
    )
    return dir
}

test("project shape predicates over the four fixture shapes", () => {
    for (const [name, fixture] of Object.entries(FIXTURES)) {
        const dir = materialise(fixture)
        try {
            assert.deepEqual(projectShape(dir), EXPECTED_SHAPES[name], name)
            assert.equal(isKernel(dir), EXPECTED_SHAPES[name].kernel, name)
            assert.equal(isClientOnly(dir), EXPECTED_SHAPES[name].clientOnly, name)
            assert.equal(hasCustomWebApp(dir), EXPECTED_SHAPES[name].customWebApp, name)
        } finally {
            rmSync(dir, { recursive: true, force: true })
        }
    }
})

test("starter build script recognition; a missing or unreadable web/app package is a custom web app", () => {
    assert.equal(isStarterBuildScript(STARTER_BUILD), true)
    assert.equal(isStarterBuildScript("vite build"), true)
    assert.equal(isStarterBuildScript("vite build --mode production"), true)
    assert.equal(isStarterBuildScript("node build-game.mjs"), false)
    assert.equal(isStarterBuildScript("node previte build.mjs"), false)
    assert.equal(isStarterBuildScript(undefined), false)
    const dir = mkdtempSync(path.join(os.tmpdir(), "project-shape-empty-"))
    try {
        assert.equal(hasCustomWebApp(dir), true)
        assert.equal(isClientOnly(dir), false, "no deploy manifest means full stack")
        writeFileSync(path.join(dir, DEPLOY_MANIFEST_FILE), "{ not json")
        assert.equal(isClientOnly(dir), false, "an unreadable manifest means full stack")
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

test("check plan and the CI outputs per shape", () => {
    assert.deepEqual(checkPlan(EXPECTED_SHAPES.kernel), { backend: true, kernelOnly: true, starterWebApp: true })
    assert.deepEqual(checkPlan(EXPECTED_SHAPES["derived full-stack, own brand"]), {
        backend: true,
        kernelOnly: false,
        starterWebApp: true,
    })
    assert.deepEqual(checkPlan(EXPECTED_SHAPES["client-only, starter web app"]), {
        backend: false,
        kernelOnly: false,
        starterWebApp: true,
    })
    assert.deepEqual(checkPlan(EXPECTED_SHAPES["client-only, custom build"]), {
        backend: false,
        kernelOnly: false,
        starterWebApp: false,
    })
    const dir = materialise(FIXTURES["client-only, custom build"])
    try {
        const outputFile = path.join(dir, "github-output")
        const { NODE_TEST_CONTEXT: _parent, ...env } = process.env
        const run = spawnSync(process.execPath, [path.join(repoRoot, "scripts/lib/kernel-only.mjs"), dir, "--github-output"], {
            env: { ...env, GITHUB_OUTPUT: outputFile, GITHUB_STEP_SUMMARY: "" },
            encoding: "utf8",
        })
        assert.equal(run.status, 0, run.stderr)
        assert.deepEqual(readFileSync(outputFile, "utf8").trim().split("\n"), [
            "kernel=false",
            "derived=true",
            "client_only=true",
            "custom_web_app=true",
            "run_backend=false",
            "run_kernel_only=false",
            "run_starter_web_app=false",
        ])
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

test("next steps: a client-only project is told no database and no Docker; full stack gets dev:up", () => {
    const clientOnly = nextSteps(EXPECTED_SHAPES["client-only, custom build"]).join("\n")
    assert.match(clientOnly, /no Docker/)
    assert.doesNotMatch(clientOnly, /dev:up/)
    const full = nextSteps(EXPECTED_SHAPES["derived full-stack, own brand"]).join("\n")
    assert.match(full, /npm run dev:up/)
    assert.match(full, /DB_MODE=embedded/)
})

// ---------------------------------------------------------------- the workflow's gating, evaluated

const KERNEL_REPOSITORY = "repobot-starter/repobot-tmp-base"

/**
 * Evaluates a workflow `if:` the way GitHub would for the expressions this
 * workflow uses: event, repository, the shape job's outputs, other jobs'
 * results, vars (unset here), and cancelled().
 */
function evaluateIf(expression, ctx) {
    if (expression === undefined) return true
    const js = String(expression)
        .replace(/\$\{\{|\}\}/g, "")
        .replace(/github\.event_name/g, "ctx.event")
        .replace(/github\.repository/g, "ctx.repository")
        .replace(/needs\.shape\.outputs\.(\w+)/g, "ctx.outputs.$1")
        .replace(/needs\.([\w-]+)\.result/g, 'ctx.result("$1")')
        .replace(/vars\.\w+/g, '""')
        .replace(/cancelled\(\)/g, "false")
        .replace(/!=/g, "!==")
        .replace(/([^!=])==([^=])/g, "$1===$2")
    // eslint-disable-next-line no-new-func
    return Boolean(new Function("ctx", `return (${js})`)(ctx))
}

const hasStatusFunction = (expression) => /\b(always|cancelled|failure|success)\(\)/.test(String(expression ?? ""))

/** Which jobs, and which steps of the web and backend jobs, run for a shape on a push to main. */
function simulate(workflow, shape) {
    const outputs = Object.fromEntries(
        githubOutputLines(shape).map((line) => line.split("=")).map(([key, value]) => [key, value]),
    )
    const results = {}
    const ctx = {
        event: "push",
        repository: shape.kernel ? KERNEL_REPOSITORY : "acme/product",
        outputs,
        result: (job) => results[job] ?? "skipped",
    }
    const pending = new Set(Object.keys(workflow.jobs))
    while (pending.size > 0) {
        const ready = [...pending].filter((name) =>
            [workflow.jobs[name].needs ?? []].flat().every((need) => need in results),
        )
        assert.ok(ready.length > 0, "the workflow's needs form a graph")
        for (const name of ready) {
            const job = workflow.jobs[name]
            const needs = [job.needs ?? []].flat()
            const ran =
                evaluateIf(job.if, ctx) &&
                (hasStatusFunction(job.if) || needs.every((need) => results[need] === "success"))
            results[name] = ran ? "success" : "skipped"
            pending.delete(name)
        }
    }
    const steps = (job) =>
        Object.fromEntries(
            (workflow.jobs[job].steps ?? [])
                .filter((step) => step.name)
                .map((step) => [step.name, results[job] === "success" && evaluateIf(step.if, ctx)]),
        )
    return { jobs: results, web: steps("web"), backend: steps("backend") }
}

const KERNEL_ONLY_JOBS = ["preview-parity", "publish-gates", "compose-matrix", "compose-gate", "bake", "templates"]
const DESIGN_STARTER = "The starter passes its own design checks"
const PERF_BUDGET = "Performance budget"
/** Checks that stay meaningful everywhere: they must run in every shape. */
const ALWAYS_WEB_STEPS = [
    "Codegen",
    "Design checks contract",
    "Kernel upgrade safety (v11 project -> this kernel)",
    "Typecheck core + design system",
    "Lint app",
    "Test app",
    "Build app",
    "Performance budget unit tests",
    "Pinned tests are theme-agnostic",
    "Project checks (npm run ci:project, when defined)",
    "System packages this project declares",
]

test("ci.yml gating per shape: what is meaningful runs, starter-only checks skip, skips never fail", (t) => {
    // The project owns its copy of the workflow (it may add or drop steps);
    // this judges the kernel's.
    if (isDerivedProject(repoRoot)) return t.skip(NOT_APPLICABLE)
    const require = createRequire(import.meta.url)
    const YAML = require("yaml")
    const workflow = YAML.parse(readFileSync(path.join(repoRoot, ".github/workflows/ci.yml"), "utf8"))
    for (const [name, shape] of Object.entries(EXPECTED_SHAPES)) {
        const { jobs, web, backend } = simulate(workflow, shape)
        const plan = checkPlan(shape)
        for (const always of ["shape", "web", "docs", "secrets"]) {
            assert.equal(jobs[always], "success", `${name}: ${always} runs`)
        }
        assert.equal(jobs.backend, plan.backend ? "success" : "skipped", `${name}: backend`)
        if (plan.backend) {
            assert.ok(backend["Blackbox tests"], `${name}: backend tests run`)
            assert.ok(backend["System packages this project declares"], `${name}: backend installs declared packages`)
        }
        for (const job of KERNEL_ONLY_JOBS) {
            assert.equal(jobs[job], shape.kernel ? "success" : "skipped", `${name}: ${job}`)
        }
        for (const step of ALWAYS_WEB_STEPS) {
            assert.ok(step in web, `the web job has a step named "${step}"`)
            assert.equal(web[step], true, `${name}: ${step} runs`)
        }
        assert.equal(web[DESIGN_STARTER], plan.kernelOnly, `${name}: ${DESIGN_STARTER}`)
        assert.equal(web[PERF_BUDGET], plan.starterWebApp, `${name}: ${PERF_BUDGET}`)
    }
})

test("ci.yml: the docs job reads full history; no gated step skips on anything but the shape", (t) => {
    if (isDerivedProject(repoRoot)) return t.skip(NOT_APPLICABLE)
    const require = createRequire(import.meta.url)
    const YAML = require("yaml")
    const workflow = YAML.parse(readFileSync(path.join(repoRoot, ".github/workflows/ci.yml"), "utf8"))
    assert.equal(workflow.jobs.docs.steps[0].with?.["fetch-depth"], 0)
    for (const job of ["web", "backend"]) {
        for (const step of workflow.jobs[job].steps) {
            if (step.if === undefined) continue
            assert.match(String(step.if), /^needs\.shape\.outputs\.run_\w+ == 'true'$/, `${job}: ${step.name}`)
        }
    }
    for (const job of ["secrets", "docs"]) {
        assert.doesNotMatch(String(workflow.jobs[job].if), /needs\.shape/, `${job} never depends on the shape`)
    }
})

// ---------------------------------------------------------------- the docs check in a derived project

function git(dir, ...args) {
    execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
        stdio: "ignore",
    })
}

test("docs path check: a starter file the project removed is a note in a project, a failure in the kernel", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "doc-paths-"))
    try {
        mkdirSync(path.join(dir, "docs"), { recursive: true })
        mkdirSync(path.join(dir, "web", "app", "public", "brand"), { recursive: true })
        writeFileSync(path.join(dir, "web", "app", "public", "brand", "icon.png"), "png")
        writeFileSync(path.join(dir, "docs", "seo.md"), "The card lives under `web/app/public/brand/`.\n")
        git(dir, "init", "-q")
        git(dir, "add", "-A")
        git(dir, "commit", "-q", "-m", "starter")
        rmSync(path.join(dir, "web", "app", "public", "brand"), { recursive: true })
        git(dir, "add", "-A")
        git(dir, "commit", "-q", "-m", "the game has no brand folder")
        const check = () =>
            spawnSync(process.execPath, [path.join(repoRoot, "scripts/check-doc-paths.mjs"), dir], {
                encoding: "utf8",
            })

        const kernel = check()
        assert.notEqual(kernel.status, 0, "in the kernel every cited path must exist")

        writeFileSync(path.join(dir, TEMPLATE_REF_FILE), "rt-fixture\n")
        const derived = check()
        assert.equal(derived.status, 0, derived.stdout + derived.stderr)
        assert.match(derived.stdout, /cites web\/app\/public\/brand, which this project removed/)

        writeFileSync(path.join(dir, "docs", "own.md"), "See `web/app/src/NeverWritten.tsx`.\n")
        const typo = check()
        assert.notEqual(typo.status, 0, "a path that never existed still fails in a project")
        assert.match(typo.stderr, /NeverWritten\.tsx/)
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

test("pre-commit hook: without prettier installed it commits with a note and downloads nothing", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "pre-commit-"))
    try {
        mkdirSync(path.join(dir, "scripts"), { recursive: true })
        copyFileSync(path.join(repoRoot, "scripts/install-git-hooks.sh"), path.join(dir, "scripts/install-git-hooks.sh"))
        git(dir, "init", "-q")
        execFileSync("bash", ["scripts/install-git-hooks.sh"], { cwd: dir })
        writeFileSync(path.join(dir, "notes.md"), "#   unformatted\n")
        git(dir, "add", "notes.md")
        const commit = spawnSync(
            "git",
            ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "notes"],
            { cwd: dir, encoding: "utf8", env: { ...process.env, PATH: `/usr/bin:/bin` } },
        )
        assert.equal(commit.status, 0, commit.stdout + commit.stderr)
        assert.match(commit.stdout + commit.stderr, /prettier is not installed here/)
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})
