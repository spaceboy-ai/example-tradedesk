import { createHmac, timingSafeEqual } from "node:crypto"
import type { IncomingHttpHeaders } from "node:http"

/**
 * Where a request came from, as far as the serving stack can vouch for it:
 * recorded on personal access token use (AccessTokenService) so a leaked
 * token's use can be traced. Audit data only; never an access decision.
 */
export interface RequestClient {
    /** The trusted client IP (trustedClientIp), or null when unknown. */
    ip: string | null
    /** The User-Agent header, cut to USER_AGENT_MAX_LENGTH, or null. */
    userAgent: string | null
}

/** Longest User-Agent kept; anything after is dropped. */
export const USER_AGENT_MAX_LENGTH = 256
/** An IPv6 address with a zone is at most ~50 characters; anything longer is not an address. */
const IP_MAX_LENGTH = 64
/** Unicode bidirectional controls (LRE..RLO, LRI..PDI, LRM/RLM/ALM). */
const BIDI_CONTROLS = /[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]/

/** The parts of an Express/Node request this module reads. */
export interface RequestLike {
    headers: IncomingHttpHeaders
    socket?: { remoteAddress?: string } | null
}

/**
 * Proxy hops between the client and this process that append to
 * X-Forwarded-For: TRUSTED_PROXY_HOPS, default 0. With 0, the rightmost
 * entry (the one Google's front end appends for the connecting peer) is the
 * client. Put a load balancer or another proxy in front and set it to the
 * number of such hops. Anything left of the trusted entry was sent by the
 * caller and is never believed.
 */
export function trustedProxyHops(env: NodeJS.ProcessEnv = process.env): number {
    const raw = (env.TRUSTED_PROXY_HOPS ?? "").trim()
    if (raw === "") return 0
    const hops = Number(raw)
    return Number.isInteger(hops) && hops >= 0 && hops <= 10 ? hops : 0
}

/** The client IP the Spaceboy site router vouches for, and its signature. */
export const ROUTER_CLIENT_IP_HEADER = "x-spaceboy-client-ip"
export const ROUTER_CLIENT_IP_SIGNATURE_HEADER = "x-spaceboy-client-ip-signature"

/**
 * The client IP the Spaceboy site router signed, or null. Requests that
 * reach the functions through the router (API domains, document routes,
 * sign-in links) arrive from the router's own address, so X-Forwarded-For
 * cannot name the visitor; the router sends the visitor's IP with an HMAC
 * under this environment's SERVING_CLIENT_IP_KEY (composed by the platform
 * at deploy). The router strips these headers from what visitors send, and
 * on the direct functions URL a caller cannot sign a new IP without the
 * key, so only a verified pair is believed. Without the key (local, or a
 * platform that does not sign) this always returns null.
 */
export function routerClientIp(request: RequestLike, env: NodeJS.ProcessEnv = process.env): string | null {
    const signature = request.headers[ROUTER_CLIENT_IP_SIGNATURE_HEADER]
    // No signature: not a routed request (direct URL, local, tests).
    if (signature === undefined) return null
    const key = (env.SERVING_CLIENT_IP_KEY ?? "").trim()
    if (key === "") {
        reportRouterClientIpOnce("client_ip.router_key_missing")
        return null
    }
    const ip = request.headers[ROUTER_CLIENT_IP_HEADER]
    if (typeof ip !== "string" || typeof signature !== "string") {
        reportRouterClientIpOnce("client_ip.router_signature_invalid")
        return null
    }
    const expected = Buffer.from(
        `v1=${createHmac("sha256", key).update(`spaceboy-client-ip:v1:${ip}`).digest("base64url")}`,
    )
    const presented = Buffer.from(signature)
    if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) {
        reportRouterClientIpOnce("client_ip.router_signature_invalid")
        return null
    }
    reportRouterClientIpOnce("client_ip.router_signature_verified")
    return cleanIp(ip)
}

/**
 * Router client IP outcomes, each logged once per instance and carrying no
 * IP, key or signature: whether this environment verifies the router's
 * signature (verified), holds a key that does not match the router's
 * (invalid: tokens differ, or a rotation this environment has not been
 * redeployed for), or holds no key while the router signs (key_missing:
 * deployed before the platform composed one). Without these, a mismatch
 * shows up only as flat analytics. Search the function logs for
 * jsonPayload.event starting with "client_ip.".
 */
export type RouterClientIpEvent =
    | "client_ip.router_signature_verified"
    | "client_ip.router_signature_invalid"
    | "client_ip.router_key_missing"
const reportedRouterClientIpEvents = new Set<RouterClientIpEvent>()

function reportRouterClientIpOnce(event: RouterClientIpEvent): void {
    if (reportedRouterClientIpEvents.has(event)) return
    reportedRouterClientIpEvents.add(event)
    const line = JSON.stringify({ event })
    if (event === "client_ip.router_signature_verified") console.info(line)
    else console.warn(line)
}

/** Tests only: forget which outcomes this process has logged. */
export function resetRouterClientIpReportsForTests(): void {
    reportedRouterClientIpEvents.clear()
}

/**
 * The client IP the trusted serving stack saw: the router-signed IP when
 * the request came through the Spaceboy site router (routerClientIp), else
 * parsed from the RIGHT of X-Forwarded-For, skipping one entry per trusted
 * proxy hop (trustedProxyHops). Taking the first entry would let any caller
 * write whatever address it likes into the audit trail. Without the header,
 * or when it is too short to contain a trusted entry, the socket peer is
 * the client.
 */
export function trustedClientIp(request: RequestLike, env: NodeJS.ProcessEnv = process.env): string | null {
    const signed = routerClientIp(request, env)
    if (signed !== null) return signed
    const header = request.headers["x-forwarded-for"]
    const entries = (Array.isArray(header) ? header.join(",") : (header ?? ""))
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0)
    const clientIndex = entries.length - 1 - trustedProxyHops(env)
    const ip = clientIndex >= 0 ? entries[clientIndex] : request.socket?.remoteAddress
    return cleanIp(ip)
}

/** The User-Agent header, trimmed and cut to USER_AGENT_MAX_LENGTH characters. */
export function clientUserAgent(request: RequestLike): string | null {
    const header = request.headers["user-agent"]
    const raw = Array.isArray(header) ? header.join(" ") : (header ?? "")
    // Control characters and Unicode bidi controls (which can disguise text) become spaces.
    const value = Array.from(raw, (char) =>
        char < " " || char === "\u007f" || BIDI_CONTROLS.test(char) ? " " : char,
    )
        .join("")
        .trim()
    return value === "" ? null : value.slice(0, USER_AGENT_MAX_LENGTH)
}

/** Both, for recording on a request. */
export function requestClientFor(request: RequestLike, env: NodeJS.ProcessEnv = process.env): RequestClient {
    return { ip: trustedClientIp(request, env), userAgent: clientUserAgent(request) }
}

function cleanIp(value: string | undefined): string | null {
    if (value === undefined) return null
    // Node reports IPv4 peers on a dual-stack socket as ::ffff:a.b.c.d.
    const ip = value.trim().replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, "$1")
    if (ip === "" || ip.length > IP_MAX_LENGTH || !/^[\w:.%-]+$/.test(ip)) return null
    return ip
}
