/**
 * Where the checkout journey hands the buyer back. The server validates a
 * session's `returnPath` before storing it (PaymentsService.parseReturnPath);
 * this re-checks the same rules so the pages never follow anything but a
 * same-origin path, even from a stale or hand-edited response.
 */

const MAX_RETURN_PATH_LENGTH = 512

/** The path when it is a safe same-origin path ("/orders"), else null. */
export function safeReturnPath(raw: string | null | undefined): string | null {
    if (raw === undefined || raw === null || raw === "") return null
    if (raw.length > MAX_RETURN_PATH_LENGTH) return null
    if (!raw.startsWith("/") || raw.startsWith("//")) return null
    // eslint-disable-next-line no-control-regex
    if (/[\\\s\u0000-\u001f\u007f]/.test(raw)) return null
    return raw
}

/** `returnPath` with `session=<id>` added to its query (before any #fragment). */
export function withSessionParam(returnPath: string, sessionId: string): string {
    const hashIndex = returnPath.indexOf("#")
    const beforeHash = hashIndex === -1 ? returnPath : returnPath.slice(0, hashIndex)
    const hash = hashIndex === -1 ? "" : returnPath.slice(hashIndex)
    const separator = beforeHash.includes("?") ? "&" : "?"
    return `${beforeHash}${separator}session=${encodeURIComponent(sessionId)}${hash}`
}

/**
 * The session fields v12 added (returnPath, successMessage, mode,
 * recurringInterval), read tolerantly: a project upgraded from an older
 * kernel keeps its own GraphQL fragment (Graphql/Operations/Gql/Shop.ts is
 * app code a kernel refresh does not touch) until it adds them, so these
 * pages must compile and work without them (no redirect, one-off wording).
 */
export interface CheckoutSessionExtras {
    returnPath?: string | null
    successMessage?: string | null
    mode?: string | null
    recurringInterval?: string | null
}

export function sessionExtras(session: object | null | undefined): CheckoutSessionExtras {
    return (session ?? {}) as CheckoutSessionExtras
}
