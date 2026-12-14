import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import Mocha from "mocha"

/**
 * Which kernel capabilities this project declares, so starter tests that
 * exercise a capability the project does not deploy are skipped instead of
 * failing.
 *
 * The source is the repo-root repobot.deploy.json (compose writes it into
 * every project; the platform provisions from it). The kernel repo itself has
 * no root manifest: there every capability applies and nothing is skipped.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")

/** undefined = no manifest (the kernel itself): every capability applies. */
export function readDeclaredCapabilities(manifestPath: string): ReadonlySet<string> | undefined {
    if (!existsSync(manifestPath)) return undefined
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { capabilities?: unknown }
    const list = Array.isArray(manifest.capabilities) ? manifest.capabilities : []
    return new Set(list.filter((value): value is string => typeof value === "string"))
}

const declared = readDeclaredCapabilities(path.join(repoRoot, "repobot.deploy.json"))

export function capabilityDeclared(
    capability: string,
    capabilities: ReadonlySet<string> | undefined,
): boolean {
    return capabilities === undefined || capabilities.has(capability)
}

/** Whether this checkout's project declares the capability (always true in the kernel). */
export function projectDeclares(capability: string): boolean {
    return capabilityDeclared(capability, declared)
}

// The runnable (test or hook) mocha is executing right now, so a helper deep
// inside a GraphQL call can mark it skipped. Mocha's own `this.skip()` needs
// the test's context, which helpers do not have; it does exactly this: mark
// the runnable pending and abort it (the runner then reports it as pending,
// whatever error the abort surfaces as).
let currentRunnable: Mocha.Runnable | undefined
function remember(runnable: Mocha.Runnable): void {
    currentRunnable = runnable
}
const originalRun = Mocha.Runnable.prototype.run
Mocha.Runnable.prototype.run = function (this: Mocha.Runnable, fn: Mocha.Done) {
    remember(this)
    return originalRun.call(this, fn)
}

const announced = new Set<string>()

/** Marks the running test (or its beforeEach hook) skipped, says why once, and aborts it. */
export function skipNotApplicable(reason: string): never {
    if (!announced.has(reason)) {
        announced.add(reason)
        console.log(`[tests] skipped, not applicable to this project: ${reason}`)
    }
    if (currentRunnable !== undefined) currentRunnable.pending = true
    throw new Error(`skipped, not applicable to this project: ${reason}`)
}
