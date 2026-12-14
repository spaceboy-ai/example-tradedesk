// Invariants of the platform build repository's workflows
// (.github/app-build-repo/): the platform controls every cost lever and
// every secret of a build it charges for. See .github/app-build-repo/README.md.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const load = (path) => ({
    text: readFileSync(join(root, path), "utf8"),
    doc: parse(readFileSync(join(root, path), "utf8")),
})

const cases = [
    {
        file: ".github/app-build-repo/workflows/ios-build.yml",
        mirror: ".github/workflows/ios-build.yml",
        runner: "macos-15",
        timeout: 60,
        secrets: ["CHECKOUT_TOKEN", "ASC_ISSUER_ID", "ASC_KEY_ID", "ASC_KEY_P8", "APPLE_TEAM_ID"],
    },
    {
        file: ".github/app-build-repo/workflows/android-build.yml",
        mirror: ".github/workflows/android-build.yml",
        runner: "ubuntu-latest",
        timeout: 30,
        secrets: ["CHECKOUT_TOKEN", "ANDROID_KEYSTORE_BASE64", "ANDROID_KEYSTORE_PASSWORD"],
    },
]

// The only actions the build repository may run, pinned to commits.
const ALLOWED_ACTIONS = new Set([
    "actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683",
    "actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02",
    "actions/setup-java@c5195efecf7bdfc987ee8bae7a71cb8b11521c00",
])

/** A step with the build repository's differences removed: action versions, and the ./app prefix of paths. */
const comparable = (step) => ({
    name: step.name ?? null,
    uses: step.uses ? step.uses.split("@")[0] : null,
    run: step.run ?? null,
    env: step.env ?? null,
    with: step.with
        ? Object.fromEntries(
              Object.entries(step.with).map(([key, value]) => [
                  key,
                  typeof value === "string" ? value.replace(/^app\//, "") : value,
              ]),
          )
        : null,
})

for (const c of cases) {
    test(`${c.file}: dispatch only, one job, fixed runner and timeout`, () => {
        const { doc } = load(c.file)
        assert.deepEqual(Object.keys(doc.on), ["workflow_dispatch"])
        const jobs = Object.values(doc.jobs)
        assert.equal(jobs.length, 1)
        const [job] = jobs
        assert.equal(job["runs-on"], c.runner)
        assert.equal(job["timeout-minutes"], c.timeout)
        assert.equal(job.strategy, undefined, "no matrix: one job per build")
        assert.ok(
            Object.keys(doc.on.workflow_dispatch.inputs).length <= 10,
            "workflow_dispatch accepts at most 10 inputs",
        )
    })

    test(`${c.file}: the run token can do nothing; secrets only from the per-build environment`, () => {
        const { doc, text } = load(c.file)
        assert.deepEqual(doc.permissions, {})
        const [job] = Object.values(doc.jobs)
        assert.equal(job.permissions, undefined)
        assert.equal(job.environment, "build-${{ inputs.build_id }}")
        const used = [...text.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1])
        assert.deepEqual([...new Set(used)].sort(), [...c.secrets].sort())
        assert.ok(!/secrets\.GITHUB_TOKEN|github\.token/.test(text))
    })

    test(`${c.file}: the project is checked out at the pinned commit without persisted credentials`, () => {
        const { doc } = load(c.file)
        const [job] = Object.values(doc.jobs)
        const checkout = job.steps[0]
        assert.match(checkout.uses, /^actions\/checkout@/)
        assert.equal(checkout.with.repository, "${{ inputs.repository }}")
        assert.equal(checkout.with.ref, "${{ inputs.commit }}")
        assert.equal(checkout.with.token, "${{ secrets.CHECKOUT_TOKEN }}")
        assert.equal(checkout.with["persist-credentials"], false)
        assert.equal(job.steps.filter((step) => step.uses?.startsWith("actions/checkout")).length, 1)
    })

    test(`${c.file}: customer-supplied inputs never reach a script except through env`, () => {
        const { doc } = load(c.file)
        const [job] = Object.values(doc.jobs)
        for (const step of job.steps) {
            if (typeof step.run === "string") {
                assert.ok(
                    !step.run.includes("${{"),
                    `expression spliced into a script in step "${step.name}"`,
                )
            }
        }
    })

    test(`${c.file}: only allow-listed actions pinned to a commit, and no caches`, () => {
        const { doc, text } = load(c.file)
        const [job] = Object.values(doc.jobs)
        for (const step of job.steps) {
            if (step.uses) {
                assert.ok(ALLOWED_ACTIONS.has(step.uses), `action not allowed or not pinned: ${step.uses}`)
                assert.equal(step.with?.cache, undefined, `cache input on ${step.uses}`)
            }
            assert.ok(!/cache/i.test(step.uses ?? ""), "no cache action")
        }
        assert.ok(
            !/actions\/cache|cache:/.test(text),
            "no cache anywhere: a cache would carry one build's files into another's",
        )
    })

    test(`${c.file}: one run per build at a time (concurrency group on build_id, never cancelling a running build)`, () => {
        const { doc } = load(c.file)
        assert.deepEqual(doc.concurrency, {
            group: "app-build-${{ inputs.build_id }}",
            "cancel-in-progress": false,
        })
        assert.match(
            doc["run-name"],
            /build \$\{\{ inputs\.build_id \}\}$/,
            "the run-name ends with the build id (the platform finds the run by it)",
        )
    })

    test(`${c.file}: nothing is pip-installed into the runner's system Python`, () => {
        // The runner images' Python is externally managed (PEP 668) and
        // refuses it: every iOS build failed this way on 2026-12-09. Install
        // into a virtual environment (see the "Stamp app icon" step).
        for (const path of [c.file, c.mirror]) {
            const [job] = Object.values(load(path).doc.jobs)
            for (const step of job.steps) {
                for (const line of (step.run ?? "").split("\n")) {
                    assert.ok(
                        !/^\s*(python3? -m pip|pip3?) install/.test(line),
                        `${path} step "${step.name}" pip-installs into the system Python: ${line.trim()}`,
                    )
                }
            }
        }
    })

    test(`${c.file}: each build step is the project's own step (same command, env and inputs)`, () => {
        const ours = Object.values(load(c.file).doc.jobs)[0].steps.slice(1).map(comparable)
        const theirs = Object.values(load(c.mirror).doc.jobs)[0].steps.slice(1).map(comparable)
        assert.deepEqual(ours, theirs)
    })
}
