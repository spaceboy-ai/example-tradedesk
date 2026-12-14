// What kind of project is this tree? The one place every check, the CI
// workflow ("Project shape" job), check:all and the next-steps text ask.
// docs/project-checks.md tabulates what runs where.
//
// The facts, each read from a file the project owns or the platform stamps:
//
// - kernel / derived: a derived project carries .repobot-template-ref (every
//   publish path writes it: build-templates-artifact.sh,
//   build-kernel-snapshot.sh, the platform's repo adoption); the kernel
//   checkout never has it. verify-ds-pristine.mjs keys "composed repo" off
//   the same file. Kernel-only gates test the kernel's own machinery
//   (composing every pack, the neutral placeholder brand, the untouched
//   starter's design, the frozen seed bytes); they ship in every project, so
//   each asks this module first and, in a derived project, passes with
//   NOT_APPLICABLE instead of failing on someone else's problem.
// - clientOnly: repobot.deploy.json says `clientOnly: true` (a static web app,
//   no backend deploys). No manifest (the kernel) means full stack. The
//   backend build-and-test job and check:all's backend sections skip.
// - customWebApp: web/app builds something other than the starter's Vite app
//   (its `build` script runs no `vite build`, or web/app has no
//   package.json). Checks that measure the starter's Vite app (its
//   performance budget) have nothing to measure; the project's own build
//   still runs.
//
// Not the same question as scripts/lib/stack-class.mjs, which picks the LOCAL
// dev stack (Vite alone or the full harness) from the template's capabilities.
//
// CLI (npm run project:shape):
//   node scripts/lib/kernel-only.mjs [repoRoot]                  # facts and check plan
//   node scripts/lib/kernel-only.mjs [repoRoot] --json
//   node scripts/lib/kernel-only.mjs [repoRoot] --github-output  # key=value lines, appended to $GITHUB_OUTPUT when set
//   node scripts/lib/kernel-only.mjs [repoRoot] --next-steps     # what to run next in this checkout
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

export const TEMPLATE_REF_FILE = ".repobot-template-ref"
export const DEPLOY_MANIFEST_FILE = "repobot.deploy.json"
export const WEB_APP_PACKAGE_FILE = "web/app/package.json"

export const NOT_APPLICABLE =
    "not applicable outside the kernel: this is a project built from the starter (it has .repobot-template-ref), and this check tests the kernel's own tree (every pack, the kernel's capabilities); it runs in the kernel repo"

export const NOT_APPLICABLE_CUSTOM_WEB_APP =
    "not applicable: web/app builds this project's own app (its build script runs no `vite build`), and this check measures the starter's Vite app; the project's own build still runs"

function readJson(file) {
    try {
        return JSON.parse(readFileSync(file, "utf8"))
    } catch {
        return undefined
    }
}

/** True in a project built from the starter; false in the kernel repo itself. */
export function isDerivedProject(repoRoot) {
    return existsSync(path.join(repoRoot, TEMPLATE_REF_FILE))
}

/** True in the kernel repo itself (no .repobot-template-ref). */
export function isKernel(repoRoot) {
    return !isDerivedProject(repoRoot)
}

/** clientOnly from a parsed repobot.deploy.json (undefined: no manifest, i.e. full stack). */
export function clientOnlyFromManifest(manifest) {
    return Boolean(manifest && typeof manifest === "object" && manifest.clientOnly === true)
}

/** True when repobot.deploy.json says `clientOnly: true` (a static web app with no backend). */
export function isClientOnly(repoRoot) {
    return clientOnlyFromManifest(readJson(path.join(repoRoot, DEPLOY_MANIFEST_FILE)))
}

/** True when a web/app `build` script is the starter's kind: it runs `vite build`. */
export function isStarterBuildScript(buildScript) {
    return typeof buildScript === "string" && /(^|[\s&;|(])vite build(?=$|[\s&;|)])/.test(buildScript)
}

/**
 * True when web/app builds something other than the starter's Vite app: its
 * `build` script runs no `vite build` (a game's `node build-game.mjs`), or
 * web/app has no package.json at all.
 */
export function hasCustomWebApp(repoRoot) {
    const pkg = readJson(path.join(repoRoot, WEB_APP_PACKAGE_FILE))
    return !isStarterBuildScript(pkg?.scripts?.build)
}

/** Every fact at once. */
export function projectShape(repoRoot) {
    const derived = isDerivedProject(repoRoot)
    return {
        kernel: !derived,
        derived,
        clientOnly: isClientOnly(repoRoot),
        customWebApp: hasCustomWebApp(repoRoot),
    }
}

/**
 * Which gated check groups run for a shape. The CI workflow gates on these
 * (the "Project shape" job's run_* outputs); everything else runs in every
 * project.
 */
export function checkPlan(shape) {
    return {
        // Backend build and test (codegen, lint, build, migrations, drift,
        // blackbox tests, prettier): only where a backend is deployed.
        backend: !shape.clientOnly,
        // Starter brand and untouched-starter checks (neutral favicons,
        // starter-defaults freshness, frozen seed bytes, the untouched
        // starter's design checks): the kernel only.
        kernelOnly: shape.kernel,
        // Checks that measure the starter's Vite app (the signed-out pages'
        // performance budget): wherever web/app is still that kind of app.
        starterWebApp: !shape.customWebApp,
    }
}

/** key=value lines for $GITHUB_OUTPUT: the facts, then the plan. */
export function githubOutputLines(shape) {
    const plan = checkPlan(shape)
    return [
        `kernel=${shape.kernel}`,
        `derived=${shape.derived}`,
        `client_only=${shape.clientOnly}`,
        `custom_web_app=${shape.customWebApp}`,
        `run_backend=${plan.backend}`,
        `run_kernel_only=${plan.kernelOnly}`,
        `run_starter_web_app=${plan.starterWebApp}`,
    ]
}

/** A short name for the shape, as docs/project-checks.md names them. */
export function shapeLabel(shape) {
    if (shape.kernel) return "the kernel itself"
    if (shape.clientOnly && shape.customWebApp) return "client-only project with its own web build"
    if (shape.clientOnly) return "client-only project (starter web app)"
    if (shape.customWebApp) return "full-stack project with its own web build"
    return "full-stack project"
}

/** What to run next in this checkout (spaceboy init can print this). */
export function nextSteps(shape) {
    const steps = ["Read AGENTS.md; docs/project-checks.md lists the checks CI runs on this project."]
    if (shape.clientOnly) {
        steps.push(
            "npm install                         # no database and no Docker: this project deploys no backend",
            "npm --workspace web/app run dev     # run the web app locally",
            "npm --workspace web/app run build   # the build CI and the deploy run",
        )
    } else {
        steps.push(
            "npm install",
            "npm run dev:up                      # Postgres in Docker; without Docker: DB_MODE=embedded npm run dev:up",
        )
    }
    steps.push(
        'git add -A && git commit -m "..."   # push sends committed files only',
        "spaceboy push                       # check, merge into main, deploy to development",
    )
    return steps
}

function stepSummary(shape) {
    const plan = checkPlan(shape)
    const row = (name, runs) => `| ${name} | ${runs ? "runs" : "skipped: not applicable"} |`
    return [
        `### Project shape: ${shapeLabel(shape)}`,
        "",
        "| Check group | This project |",
        "| --- | --- |",
        row("Backend build and test", plan.backend),
        row("Starter brand and untouched-starter checks", plan.kernelOnly),
        row("Starter web app performance budget", plan.starterWebApp),
        "| Secret scan, docs paths, typecheck, lint, tests, the project's own build | runs |",
        "",
        "Which checks apply and why: docs/project-checks.md",
        "",
    ].join("\n")
}

function main(argv) {
    const flags = new Set(argv.filter((arg) => arg.startsWith("--")))
    const positional = argv.filter((arg) => !arg.startsWith("--"))
    const repoRoot = path.resolve(
        positional[0] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."),
    )
    const shape = projectShape(repoRoot)
    const plan = checkPlan(shape)
    if (flags.has("--json")) {
        process.stdout.write(JSON.stringify({ label: shapeLabel(shape), shape, plan }, null, 4) + "\n")
    } else if (flags.has("--github-output")) {
        const lines = githubOutputLines(shape)
        process.stdout.write(`Project shape: ${shapeLabel(shape)}\n${lines.join("\n")}\n`)
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join("\n") + "\n")
        if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, stepSummary(shape))
    } else if (flags.has("--next-steps")) {
        process.stdout.write(nextSteps(shape).join("\n") + "\n")
    } else {
        process.stdout.write(
            [
                `Project shape: ${shapeLabel(shape)}`,
                `  derived project: ${shape.derived}`,
                `  clientOnly:      ${shape.clientOnly}`,
                `  custom web app:  ${shape.customWebApp}`,
                `Backend checks ${plan.backend ? "run" : "skip"}; kernel-only checks ${plan.kernelOnly ? "run" : "skip"}; starter web app budget ${plan.starterWebApp ? "runs" : "skips"}.`,
                "Details: docs/project-checks.md",
                "",
            ].join("\n"),
        )
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    main(process.argv.slice(2))
}
