/**
 * The single place that decides which database a script or test run talks to.
 *
 * Scripts must never guess a database: a built-in default port can belong to
 * somebody else's long-lived container. A target is explicit when the caller
 * gave a full connection URL (host, port and database all present) or every one
 * of DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASSWORD. Anything else
 * (nothing set, or only some of the variables) is refused, unless the caller
 * opts in to the built-in default with ALLOW_DEFAULT_DB=1 or --use-default-db.
 * Explicit and default values are never mixed.
 */

export type DbTargetSource = "explicit" | "default"

export interface DbTarget {
    host: string
    port: string
    database: string
    user: string
    /** Full connection URL, including the password. Never print it. */
    url: string
    source: DbTargetSource
    /** Where each value came from, e.g. { host: "DATABASE_URL" } or "built-in default". */
    origins: { host: string; port: string; database: string; user: string }
}

export interface ResolveOptions {
    env: Record<string, string | undefined>
    argv?: readonly string[]
    /** Full-URL variables, strongest first. Defaults to ["DATABASE_URL"]. */
    urlVars?: readonly string[]
    /** The built-in default, used only with the opt-in. */
    defaultUrl: string
}

export const DB_PARTS = ["DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD"] as const

export class DbTargetRefusal extends Error {}

function fromUrl(url: string, origin: string): DbTarget | undefined {
    let parsed: URL
    try {
        parsed = new URL(url)
    } catch {
        return undefined
    }
    const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""))
    if (parsed.hostname === "" || parsed.port === "" || database === "") return undefined
    const user = decodeURIComponent(parsed.username)
    return {
        host: parsed.hostname,
        port: parsed.port,
        database,
        user,
        url,
        source: "explicit",
        origins: { host: origin, port: origin, database: origin, user: origin },
    }
}

function fromParts(env: Record<string, string | undefined>): DbTarget {
    const [host, port, database, user, password] = DB_PARTS.map((name) => env[name] as string)
    const url = `postgres://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${encodeURIComponent(database)}`
    return {
        host,
        port,
        database,
        user,
        url,
        source: "explicit",
        origins: { host: "DB_HOST", port: "DB_PORT", database: "DB_NAME", user: "DB_USER" },
    }
}

function refusalMessage(problem: string, defaultTarget: DbTarget): string {
    return [
        `Refusing to run: ${problem}`,
        `Scripts refuse to guess a database. The built-in default would be ${defaultTarget.host}:${defaultTarget.port}/${defaultTarget.database},`,
        "which may belong to somebody else's long-lived container.",
        `Set DATABASE_URL to a full URL (postgres://user:password@host:port/database),`,
        `or set all of ${DB_PARTS.join(", ")}.`,
        "To use the built-in default on purpose, set ALLOW_DEFAULT_DB=1 or pass --use-default-db.",
    ].join("\n")
}

/** Resolves the target or throws DbTargetRefusal. Pure: reads only what it is given. */
export function resolveDbTarget(options: ResolveOptions): DbTarget {
    const { env, defaultUrl } = options
    const urlVars = options.urlVars ?? ["DATABASE_URL"]
    const defaultTarget = fromUrl(defaultUrl, "built-in default")
    if (defaultTarget === undefined) throw new Error("DbTarget: the default URL must be a full URL.")
    defaultTarget.source = "default"

    for (const name of urlVars) {
        const value = env[name]
        if (value === undefined || value === "") continue
        const target = fromUrl(value, name)
        if (target !== undefined) return target
        return refuseOrDefault(
            `${name} is set but is not a full URL with host, port and database.`,
            options,
            defaultTarget,
        )
    }

    // An empty password is a valid explicit value (trust auth); an empty host, port, name or user is not.
    const set = DB_PARTS.filter(
        (name) => env[name] !== undefined && (name === "DB_PASSWORD" || env[name] !== ""),
    )
    if (set.length === DB_PARTS.length) return fromParts(env)
    if (set.length > 0) {
        const missing = DB_PARTS.filter((name) => !set.includes(name))
        return refuseOrDefault(
            `only part of the database is configured (set: ${set.join(", ")}; missing: ${missing.join(", ")}).`,
            options,
            defaultTarget,
        )
    }

    return refuseOrDefault("no database is configured.", options, defaultTarget)
}

function refuseOrDefault(problem: string, options: ResolveOptions, defaultTarget: DbTarget): DbTarget {
    const allowed = options.env.ALLOW_DEFAULT_DB === "1" || (options.argv ?? []).includes("--use-default-db")
    if (!allowed) throw new DbTargetRefusal(refusalMessage(problem, defaultTarget))
    return defaultTarget
}

/** One line naming the target and where each value came from. Never includes the password. */
export function describeDbTarget(target: DbTarget, label = "db-target"): string {
    const part = (name: string, value: string, origin: string) => `${name}=${value} (${origin})`
    const o = target.origins
    const source = target.source === "default" ? " [BUILT-IN DEFAULT, opted in]" : ""
    return `${label}: ${[
        part("host", target.host, o.host),
        part("port", target.port, o.port),
        part("database", target.database, o.database),
        part("user", target.user, o.user),
    ].join(" ")}${source}`
}

/**
 * Resolve, print the target line, and return it. Throws DbTargetRefusal (with the
 * variables to set) before anything connects. Scripts call this first.
 */
export function guardDbTarget(
    options: ResolveOptions & { label?: string; log?: (line: string) => void },
): DbTarget {
    const target = resolveDbTarget(options)
    ;(options.log ?? console.log)(describeDbTarget(target, options.label))
    return target
}
