import { createHmac, randomBytes } from "node:crypto"

/**
 * Tickets for the platform's live relay, in exactly the relay's format
 * (docs/live.md, "Tickets"):
 *
 *   v1.{base64url(JSON payload)}.{base64url(HMAC-SHA256(LIVE_TICKET_KEY, "live-ticket.v1." + payloadPart))}
 *
 * payload `{ s: deploySlug, u: userId or "", t: [topic, ...], o: page origin
 * or null, e: expiry in unix seconds, j: ticket id }`. The relay checks the
 * signature under the slug's key, the expiry (at most 60 s ahead), that the
 * request's Origin equals `o` (null: only a request with no Origin header,
 * so a native app) and that the id is used once.
 */
export const LIVE_TICKET_LIFETIME_SECONDS = 60
/** The relay's limits: topics per ticket, characters per topic, ticket length. */
export const LIVE_TICKET_MAX_TOPICS = 20
export const LIVE_TOPIC_NAME_MAX_LENGTH = 200
export const LIVE_TICKET_MAX_LENGTH = 8192

const SIGNING_PREFIX = "live-ticket.v1."
const RELAY_TOPIC_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:_.\-/]*$/
const RELAY_USER_PATTERN = /^[A-Za-z0-9_:.@-]{0,128}$/

export interface LiveTicketClaims {
    deploySlug: string
    /** "" when the caller has no application user (public topics only). */
    userId: string
    topics: string[]
    /** The page origin, or null for a native client. */
    origin: string | null
    expiresAtSeconds: number
    ticketId: string
}

/** A page origin as browsers send it: http(s)://host[:port], nothing more. */
export function isPageOrigin(value: string): boolean {
    if (value.length > 300) {
        return false
    }
    try {
        const url = new URL(value)
        return (url.protocol === "https:" || url.protocol === "http:") && url.origin === value
    } catch {
        return false
    }
}

/** A topic name the relay accepts. */
export function isRelayTopicName(topic: string): boolean {
    return topic.length > 0 && topic.length <= LIVE_TOPIC_NAME_MAX_LENGTH && RELAY_TOPIC_PATTERN.test(topic)
}

/** A user id the relay accepts in a ticket and a disconnect. */
export function isRelayUserId(userId: string): boolean {
    return RELAY_USER_PATTERN.test(userId)
}

/** A fresh ticket id (24 base64url characters). */
export function newLiveTicketId(): string {
    return randomBytes(18).toString("base64url")
}

export function signLiveTicket(ticketKey: string, claims: LiveTicketClaims): string {
    const payload = {
        s: claims.deploySlug,
        u: claims.userId,
        t: claims.topics,
        o: claims.origin,
        e: claims.expiresAtSeconds,
        j: claims.ticketId,
    }
    const payloadPart = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")
    const signature = createHmac("sha256", ticketKey)
        .update(`${SIGNING_PREFIX}${payloadPart}`)
        .digest("base64url")
    return `v1.${payloadPart}.${signature}`
}
