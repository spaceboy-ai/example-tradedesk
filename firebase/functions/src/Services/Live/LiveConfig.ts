/**
 * Live updates configuration (docs/live.md), read from the three values the
 * platform stages for an environment whose repobot.deploy.json lists LIVE:
 *
 * - LIVE_URL: the platform's live relay.
 * - LIVE_PUBLISH_KEY: `lp1.{base64url(deploySlug)}.{secret}`, presented to
 *   the relay's /publish and /control. It names this environment's deploy
 *   slug, which tickets carry.
 * - LIVE_TICKET_KEY: the key tickets are signed with.
 *
 * Any of them empty or malformed means live updates are off: liveTicket
 * answers null, publishes and disconnects do nothing. That is the state of
 * the sandbox, tests by default, and every project without LIVE.
 */
export interface LiveConfig {
    /** The relay's base URL, no trailing slash. */
    url: string
    publishKey: string
    ticketKey: string
    deploySlug: string
}

/** Deploy slugs as the platform mints them. */
const DEPLOY_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/

/** The configuration, or undefined when live updates are off. Read on every call (no caching). */
export function liveConfig(env: NodeJS.ProcessEnv = process.env): LiveConfig | undefined {
    const url = (env.LIVE_URL ?? "").trim().replace(/\/+$/, "")
    const publishKey = (env.LIVE_PUBLISH_KEY ?? "").trim()
    const ticketKey = (env.LIVE_TICKET_KEY ?? "").trim()
    if (url === "" || publishKey === "" || ticketKey === "") {
        return undefined
    }
    const deploySlug = deploySlugOfPublishKey(publishKey)
    if (deploySlug === undefined || !isRelayUrl(url)) {
        return undefined
    }
    return { url, publishKey, ticketKey, deploySlug }
}

function deploySlugOfPublishKey(publishKey: string): string | undefined {
    const parts = publishKey.split(".")
    if (parts.length !== 3 || parts[0] !== "lp1" || parts[2] === "") {
        return undefined
    }
    const slug = Buffer.from(parts[1]!, "base64url").toString("utf8")
    return DEPLOY_SLUG_PATTERN.test(slug) ? slug : undefined
}

/** https, or http to this machine (a local relay). */
function isRelayUrl(value: string): boolean {
    try {
        const url = new URL(value)
        if (url.protocol === "https:") {
            return true
        }
        return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    } catch {
        return false
    }
}
