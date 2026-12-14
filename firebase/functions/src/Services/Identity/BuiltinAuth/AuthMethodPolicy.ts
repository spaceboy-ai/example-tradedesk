import { RpcError } from "../../../Utils/RpcError.js"
import { resolveLiveAuthConfig } from "./LiveAuthConfig.js"

/**
 * Which sign-in methods this deploy offers, enforced on the server. The
 * login page only decides what to SHOW; before this policy every endpoint
 * answered regardless, so a deploy that showed email codes only still
 * accepted password sign-ups, password grants and guest sessions from anyone
 * who called the function directly.
 *
 * Source, in order: the live (dashboard) methods when the platform maintains
 * them, else the deploy-time AUTH_METHODS value (comma-separated, the same
 * names as the login surface's VITE_AUTH_METHODS, which is read too when the
 * functions environment carries it), else email codes only. Nothing
 * configured therefore means passwords and guests are refused.
 */
export type GatedAuthMethod = "password" | "anonymous"

const DEFAULT_METHODS = ["email-code"]

export async function enabledAuthMethods(): Promise<Set<string>> {
    const live = await resolveLiveAuthConfig()
    if (live?.methods !== undefined && live.methods.length > 0) {
        return new Set(live.methods)
    }
    const configured = (process.env.AUTH_METHODS || process.env.VITE_AUTH_METHODS || "")
        .split(",")
        .map((name) => name.trim().toLowerCase())
        .filter((name) => name !== "")
    return new Set(configured.length > 0 ? configured : DEFAULT_METHODS)
}

const refusals: Record<GatedAuthMethod, string> = {
    password: "Password sign-in is not enabled for this app.",
    anonymous: "Guest sign-in is not enabled for this app.",
}

/** Throws PERMISSION_DENIED unless the deploy offers the method. */
export async function assertAuthMethodEnabled(method: GatedAuthMethod): Promise<void> {
    if (!(await enabledAuthMethods()).has(method)) {
        throw new RpcError("PERMISSION_DENIED", refusals[method])
    }
}
