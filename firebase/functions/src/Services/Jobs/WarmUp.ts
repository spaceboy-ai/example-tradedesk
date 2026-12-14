import { readFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { isEmulator, isTest } from "../../Utils/Environment.js"
import { WARMUP_PATH } from "./WarmUpPath.js"

/**
 * Optional warm-up on the jobs tick (docs/jobs.md, "Warm-up"). Every 5
 * minutes the platform's Cloud Scheduler POSTs /tick; when JOBS_WARMUP_HOURS
 * covers the current UTC hour, the tick also sends GET /__warmup to each of
 * the app's other HTTP functions. That path loads the function's handler and
 * answers 204 without touching the database (CloudFunctions/Lazy.ts), so an
 * idle instance never sits long enough to be reclaimed and the next real
 * request skips the cold start.
 *
 * Off by default: each ping is a billed request (rounded up to 100 ms of
 * instance time), and the Cloud Run free tier is shared by every app on the
 * billing account. See docs/jobs.md for the arithmetic.
 *
 * The warm-up never fails or delays the tick beyond WARMUP_TIMEOUT_MS: the
 * pings start with the tick and every error is swallowed.
 */

export { WARMUP_PATH }

/** Upper bound on how long a ping may hold the tick's response. */
export const WARMUP_TIMEOUT_MS = 10_000

/**
 * The functions' region, from configuration: GCP_REGION (the platform's
 * runtime env), else FUNCTION_REGION. Unset means the warm-up is skipped
 * rather than aimed at a guessed region.
 */
export function functionsRegion(env: NodeJS.ProcessEnv): string | undefined {
    const region = (env.GCP_REGION ?? env.FUNCTION_REGION)?.trim()
    return region !== undefined && /^[a-z]+-[a-z]+[0-9]+$/.test(region) ? region : undefined
}

export type WarmUpWindow = { startHour: number; endHour: number }

/**
 * Parses JOBS_WARMUP_HOURS: "H-H" in UTC, start inclusive, end exclusive
 * ("13-23" = 13:00 to 22:59 UTC; "22-6" wraps midnight; "0-24" = always).
 * Empty or unset = off. Anything else is ignored (off) with a warning, so a
 * typo can never break the tick.
 */
export function parseWarmUpHours(value: string | undefined): WarmUpWindow | undefined {
    const trimmed = (value ?? "").trim()
    if (trimmed === "") {
        return undefined
    }
    const match = /^(\d{1,2})\s*-\s*(\d{1,2})$/.exec(trimmed)
    const startHour = match === null ? NaN : Number(match[1])
    const endHour = match === null ? NaN : Number(match[2])
    if (!(startHour >= 0 && startHour <= 23 && endHour >= 0 && endHour <= 24 && startHour !== endHour)) {
        console.warn(`Ignoring JOBS_WARMUP_HOURS="${trimmed}": expected "H-H" in UTC, e.g. "13-23".`)
        return undefined
    }
    return { startHour, endHour }
}

export function isWithinWarmUpWindow(window: WarmUpWindow, now: Date): boolean {
    const hour = now.getUTCHours()
    if (window.startHour < window.endHour) {
        return hour >= window.startHour && hour < window.endHour
    }
    return hour >= window.startHour || hour < window.endHour
}

/**
 * The warm-up URLs: every HTTP export of the deployed entry except the one
 * running the tick, on the cloudfunctions.net host (the URL the platform's
 * scheduler and clients already use).
 */
export function warmUpUrls(input: {
    httpFunctionNames: readonly string[]
    selfName: string | undefined
    projectId: string
    region: string
}): string[] {
    const host = `https://${input.region}-${input.projectId}.cloudfunctions.net`
    return input.httpFunctionNames
        .filter((name) => name !== input.selfName)
        .map((name) => `${host}/${name}${WARMUP_PATH}`)
}

export type WarmUpDependencies = {
    env: NodeJS.ProcessEnv
    now: Date
    fetch: typeof fetch
    httpFunctionNames: () => Promise<string[]>
}

/**
 * Starts the warm-up if it is configured and in its window. Resolves (never
 * rejects) with the number of functions pinged, within WARMUP_TIMEOUT_MS.
 */
export async function warmUpSiblingFunctions(dependencies?: Partial<WarmUpDependencies>): Promise<number> {
    try {
        const env = dependencies?.env ?? process.env
        if (dependencies?.env === undefined && (isEmulator() || isTest())) {
            return 0
        }
        const window = parseWarmUpHours(env.JOBS_WARMUP_HOURS)
        if (window === undefined || !isWithinWarmUpWindow(window, dependencies?.now ?? new Date())) {
            return 0
        }
        const projectId = deployedProjectId(env)
        if (projectId === undefined) {
            console.warn("Skipping the warm-up: GCLOUD_PROJECT is not set.")
            return 0
        }
        const region = functionsRegion(env)
        if (region === undefined) {
            console.warn("Skipping the warm-up: no GCP_REGION or FUNCTION_REGION is set.")
            return 0
        }
        const names = await (dependencies?.httpFunctionNames ?? deployedHttpFunctionNames)()
        const urls = warmUpUrls({
            httpFunctionNames: names,
            selfName: env.FUNCTION_TARGET,
            projectId,
            region,
        })
        const fetchImpl = dependencies?.fetch ?? fetch
        await Promise.allSettled(
            urls.map((url) =>
                fetchImpl(url, {
                    method: "GET",
                    headers: { "user-agent": "spaceboy-jobs-warmup" },
                    signal: AbortSignal.timeout(WARMUP_TIMEOUT_MS),
                }).then((response) => response.arrayBuffer()),
            ),
        )
        return urls.length
    } catch (error) {
        console.warn("The jobs warm-up failed; the tick is unaffected.", error)
        return 0
    }
}

function deployedProjectId(env: NodeJS.ProcessEnv): string | undefined {
    const direct = env.GCLOUD_PROJECT?.trim()
    if (direct !== undefined && direct !== "") {
        return direct
    }
    try {
        const config = JSON.parse(env.FIREBASE_CONFIG ?? "{}") as { projectId?: unknown }
        return typeof config.projectId === "string" && config.projectId !== "" ? config.projectId : undefined
    } catch {
        return undefined
    }
}

/**
 * The HTTP functions of the entry this instance is running — the package's
 * "main" (the platform's prefixed deploy entry when deployed), which the
 * runtime already loaded, so this import is a cache hit. The path is
 * computed on purpose: it is a runtime lookup, not a module dependency.
 */
async function deployedHttpFunctionNames(): Promise<string[]> {
    const packageJson = JSON.parse(readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")) as {
        main?: string
    }
    const entry = (await import(
        pathToFileURL(path.resolve(process.cwd(), packageJson.main ?? "index.js")).href
    )) as Record<string, unknown>
    return Object.entries(entry)
        .filter(([, value]) => {
            const endpoint = (value as { __endpoint?: { httpsTrigger?: unknown } } | undefined)?.__endpoint
            return endpoint?.httpsTrigger !== undefined
        })
        .map(([name]) => name)
}
