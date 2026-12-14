import { defineRoutes } from "@base/core"
import { projectManifest } from "./projectManifest"

export const routes = defineRoutes({
    home: { path: "/" },
    /** Checkout journey (payments kernel; see docs/payments.md); buyers are anonymous. */
    checkoutTest: { path: "/checkout/test" },
    checkoutSuccess: { path: "/checkout/success" },
    checkoutCancelled: { path: "/checkout/cancelled" },
    /**
     * Subscription journey (payments kernel; see docs/payments.md).
     * /subscribe starts an authenticated subscription checkout (signed-out
     * visitors are sent to sign-up first); /billing/test is the sandbox's
     * stand-in for Stripe's Billing Portal (PAYMENTS_MODE=local only).
     */
    subscribe: { path: "/subscribe" },
    billingTest: { path: "/billing/test" },
    login: { path: "/login" },
    /**
     * Dedicated auth entry points (marketing CTAs, email links) — all render
     * the same sign-in surface starting on the matching view (LoginPage).
     */
    signup: { path: "/signup" },
    forgotPassword: { path: "/forgot-password" },
    resetPassword: { path: "/reset-password" },
    magicLink: { path: "/magic-link" },
    users: { path: "/users" },
    projects: { path: "/projects" },
    /** Signed-in account settings: profile, auth identity, sign out. */
    settings: { path: "/settings" },
    /** The account's people and invitations; invitation emails link to /team?invitation=<token>. */
    team: { path: "/team" },
    /** Live design-system style guide driven by repobot.theme.json. */
    theme: { path: "/theme" },
    /**
     * Marketing preset gallery: every style preset x page blueprint through
     * the real LandingRenderer, with live override knobs. Nested under
     * /theme so the robots disallow prefix already covers it.
     */
    marketingGallery: { path: "/theme/marketing" },
    /**
     * Signed-in chrome gallery: the real AppShell in every layout and the
     * AuthShell/AuthCard views, light and dark, around fixture content.
     * Nested under /theme so the robots disallow prefix already covers it.
     */
    appChromeGallery: { path: "/theme/app" },
    /**
     * Orders exemplar: the full dashboard-and-form composition (toned stats,
     * tabs, expandable rows, reactive backend-driven form) from kernel
     * parts, over fixtures. Nested under /theme so the robots disallow
     * prefix already covers it.
     */
    ordersExemplar: { path: "/theme/orders" },
    /**
     * Console kit gallery: the console kit's screens (home, list, form
     * dialog, record, empty and failed states, keys, docs, site frame) over
     * invented data; `?screen=` picks one, `?folded=1` folds the rail,
     * `?mode=dark` shows the dark theme. Nested under /theme for robots.
     */
    consoleGallery: { path: "/theme/console" },
    /** Landing kernel exemplar: a full page composed from a LandingConfig. */
    landing: { path: "/landing" },
    // <ia:routes> managed by scripts/scaffold-ia.mjs — do not edit inside.
    desk: { path: "/desk" },
    // </ia:routes>
})

/** Where unknown paths land — the public first-impression page. */
export const defaultRoutePath = routes.home.path

const declaredDestinationPath = projectManifest.dashboard.destinations[0]?.path
const registeredRoutePaths = new Set(Object.values(routes).map((route) => route.path))
export const authReturnToParam = "returnTo"

/**
 * Where signed-in users go after login: the first dashboard destination the
 * project IA declares (docs/project-ia.md), else the kernel exemplar app.
 * The declared destination only counts once scaffold:ia has registered its
 * route — before then (raw kernel, demo builds) it would resolve to the
 * unknown-path handler and bounce signed-in users to the marketing page.
 */
export const postAuthRoutePath =
    declaredDestinationPath !== undefined && registeredRoutePaths.has(declaredDestinationPath)
        ? declaredDestinationPath
        : routes.projects.path

/** The label marketing chrome gives its link to postAuthRoutePath for a signed-in visitor. */
export const postAuthRouteLabel =
    postAuthRoutePath === declaredDestinationPath
        ? (projectManifest.dashboard.destinations[0]?.label ?? "Open app")
        : "Open app"

/** Build an auth entry URL that carries the destination to restore after sign-in. */
export function authRouteWithReturnTo(authPath: string, returnToPath: string): string {
    const search = new URLSearchParams({ [authReturnToParam]: returnToPath }).toString()
    return `${authPath}?${search}`
}

/** Resolve and sanitize a post-auth destination from the auth route's query string. */
export function postAuthRouteFromSearch(search: string): string {
    const candidate = new URLSearchParams(search).get(authReturnToParam)
    if (
        candidate !== null &&
        candidate.startsWith("/") &&
        !candidate.startsWith("//") &&
        !candidate.startsWith("/\\")
    ) {
        return candidate
    }
    return postAuthRoutePath
}
