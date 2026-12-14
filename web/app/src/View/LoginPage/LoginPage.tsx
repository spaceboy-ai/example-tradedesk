import {
    AuthCard,
    AuthNotice,
    AuthScreen,
    AuthShell,
    useThemeContract,
    type AuthCardCopy,
    type AuthCardView,
    type UiAuthLayout,
} from "@ui"
import { resolveAuthMethods, type OAuthProvider } from "@base/core"
import React from "react"
import { Navigate, useLocation } from "react-router-dom"
import { useSnapshot } from "valtio"
import { projectManifest } from "../../Config/projectManifest"
import { authReturnToParam, postAuthRouteFromSearch, routes } from "../../Config/Router"
import { runtime } from "../../Config/Runtime"
import { appName, BrandMark } from "../Brand/BrandMark"
import { authPanelArt } from "./authPanelByPack"
import { methodSentence } from "./authPanelCopy"

/**
 * repobot.project.json `auth` (docs/auth.md "Sign-in copy"). Read through
 * this local type, not ProjectManifest, so a project upgraded from an older
 * kernel (whose Config/projectManifest.ts predates `auth`) still compiles.
 */
interface AuthCopySettings {
    copy?: AuthCardCopy & { panel?: { headline?: string; subheadline?: string; highlights?: string[] } }
}
const authSettings: AuthCopySettings = (projectManifest as { auth?: AuthCopySettings }).auth ?? {}

// Deploys without an auth backend ship "disabled": the login surface stays
// branded but renders an honest notice instead of forms that would silently
// simulate. Sandboxes keep "local" (simulated flows, pixel-parity with real
// deploys); provisioned auth ships "builtin".
const isDisabledMode = import.meta.env.VITE_AUTH_MODE === "disabled"
const isLocalMode = !isDisabledMode && import.meta.env.VITE_AUTH_MODE !== "builtin"

// Enabled sign-in methods come from config, not code: VITE_AUTH_METHODS is a
// comma-separated list (email-code, password, google, apple, anonymous). The
// legacy VITE_AUTH_GOOGLE_ENABLED flag still appends google for older envs.
const authMethods = resolveAuthMethods({
    methodsValue: import.meta.env.VITE_AUTH_METHODS,
    googleEnabled: import.meta.env.VITE_AUTH_GOOGLE_ENABLED === "true",
})

/**
 * Every auth route is an entry point into the same surface, starting on the
 * matching card view. In-card transitions keep the URL truthful via
 * history.replaceState (no remount, so form state and status messages
 * survive); router navigations between these paths remount the card on the
 * right view via the key below.
 */
const VIEW_BY_PATH: Record<string, AuthCardView> = {
    [routes.login.path]: "start",
    [routes.signup.path]: "signup",
    [routes.forgotPassword.path]: "reset",
    [routes.resetPassword.path]: "reset-verify",
    [routes.magicLink.path]: "code",
}

const PATH_BY_VIEW: Record<AuthCardView, string> = {
    start: routes.login.path,
    signup: routes.signup.path,
    reset: routes.forgotPassword.path,
    "reset-verify": routes.resetPassword.path,
    code: routes.magicLink.path,
    // The challenge view has no dedicated route: it is only ever reached
    // mid-flow (MfaRequiredError) or from a redirect's #mfa_challenge, so
    // the URL stays on the login path.
    challenge: routes.login.path,
}

/**
 * Per-register art direction for the sign-in surface: the split brand-panel
 * layout (AuthShell) or a single centered card on the themed backdrop
 * (AuthScreen). Follows the marketing preset so the front door reads as the
 * same product as the site — panel-led registers get the welcome panel,
 * typographic and raw registers read cleaner as one quiet card. This file
 * file is kernel-owned (see the note on LoginPage below): choose the
 * layout with repobot.theme.json `ui.auth.layout` instead of editing it.
 */
const AUTH_LAYOUT_BY_PRESET: Record<string, "split" | "centered"> = {
    "dark-dev": "split",
    "soft-saas": "split",
    editorial: "centered",
    brutalist: "centered",
    "warm-boutique": "split",
    "mono-utility": "centered",
    "aurora-dark": "split",
    // Fintech-grade registers carry the panel: with pack panel art (real
    // product fragments via authPanelByPack) the split is the stronger read.
    "luxe-light": "split",
    atelier: "centered",
    heirloom: "centered",
    // The expedition register signs in like a field pass: one quiet card.
    tourbook: "centered",
    // The severe register carries the product panel: monumental type on
    // one side, the real dashboard fragments on the other.
    monolith: "split",
    // The celebration register's door is an invitation, not a lobby.
    lanternlight: "centered",
    // The trades register signs in like a clipboard hand-off: one card.
    sitework: "centered",
    // The residential register's door is a listing folder: one quiet card.
    brownstone: "centered",
    // The stage register signs in like a laminate check: one quiet card.
    marquee: "centered",
    // The event registers' doors are invitations, not lobbies: one card.
    ballroom: "centered",
    picnic: "centered",
    // The training-floor register checks in at the front desk: one card.
    chalk: "centered",
    // The congregational register signs in like a pew card: one quiet card.
    hymnal: "centered",
    // The poster register signs in like a will-call window: one flat card.
    broadside: "centered",
    // The terminal signs in at the prompt: one quiet card, no lobby.
    crt: "centered",
    // The handheld boots straight to the screen: one card.
    handheld: "centered",
    // The lounge carries the welcome panel — the glow is the greeting.
    lounge: "split",
    // The silver machine's door is a password dialog: one beveled card.
    retroware: "centered",
    // The coastal register's door is a site-walk sign-in sheet: one card.
    tideline: "centered",
    // The flyer's door is one sticker card on the confetti ground.
    memphis: "centered",
    // The sign-painted counter: one board card.
    jacaranda: "centered",
    // The tabloid signs in at the newsroom door: one ruled press card.
    tabloid: "centered",
    // The campaign signs in at the will-call window: one card.
    gameday: "centered",
    // The drive-in signs in at the box office: one lobby card.
    creature: "centered",
    // The print shop signs in on one trimmed print: one card on the paper.
    riso: "centered",
    // The color deck signs in beside a flat field: the split panel.
    paintchip: "split",
    // The electrician's door is one hairline card on the drafting film.
    schematic: "centered",
    // The desert motel's front desk: the welcome panel in the sun.
    sunbelt: "split",
    // The cover's inside flap: the sign-in beside the cover photograph.
    crown: "split",
    // The counter's one card: a single framed panel on the lacquer.
    vanity: "centered",
    // The catalog studio's door is the order card: one ruled card.
    midcentury: "centered",
    // The photo-booth zine signs in on one taped snapshot card.
    photobooth: "centered",
    // The supper club's coat check: the welcome panel under the mirror ball.
    disco: "split",
    // The station's ticket window: the green sign panel beside the form.
    wayfinding: "split",
    // The listening room's door: one card on the warm sleeve.
    groove: "centered",
    // The gallery's front desk: one label card on the bare wall.
    inkblot: "centered",
    // The candy counter: the glossy welcome panel beside the form.
    bubblegum: "split",
    // The fridge door signs in on one taped print: one card on the paper.
    snapshot: "centered",
    // The ranch gate signs in at the chuck-wagon window: one ticket card.
    rodeo: "centered",
    // The sitter's wall signs in on one plain card on the stone.
    vitrine: "centered",
    // The headshot studio: one card on the white wall.
    seamless: "centered",
    // The liner notes: one card on the sleeve stock.
    liner: "centered",
    // The wedding registers sign in on one reply card on their own stock.
    seafog: "centered",
    harvest: "centered",
    carton: "centered",
    // The plant room signs in at the service ledger: one hairline card.
    plantroom: "centered",
    // The dispatch desk: the sign-in beside the storm panel.
    stormline: "split",
    // The garden studio's gate: one ruled card on the plaster.
    plaster: "centered",
    // The garden walk's gate: one quiet card in the fog.
    basalt: "centered",
    // The house's front door: one white card.
    whiteglove: "centered",
    // The club's front desk: the welcome panel beside the form.
    palmbeach: "split",
    // The parlor's front hall: one engraved card on the blush wall.
    parlor: "centered",
    // The trailhead: the sign-in card on the page like a note in a journal.
    trailhead: "centered",
    // The lounge: the sign-in card on warm cream, the textile edge above.
    hearth: "centered",
    // The press: one ruled card on the paper, like a title page.
    colophon: "centered",
    // Winter indoors: one white card on winter white.
    boreal: "centered",
    // The picnic: one card on the blanket.
    buttercream: "centered",
    // The dinner: one card on the navy.
    vineyard: "centered",
    // The birth house: one card on the plaster.
    adobe: "centered",
    // The clinic: one card on white.
    fogline: "centered",
    // The plaster studio: one card on the bone ground.
    limewash: "centered",
    // The creator's diary: one card on the limestone ground.
    miradouro: "centered",
    // The film creator: the photograph beside the card.
    sprocket: "split",
    galley: "split",
    // The waterfront agent: one card on the fog-pale ground.
    baylight: "centered",
    // The architect's monograph: one card on the gallery white.
    schist: "centered",
    // The galley proof: one card on the bone paper.
    galleyproof: "centered",
    // The drawing set: the photograph beside the card.
    mullion: "split",
}

const presetAuthLayout: UiAuthLayout = AUTH_LAYOUT_BY_PRESET[projectManifest.marketing.preset] ?? "split"

/**
 * What each auth layout does with the screen and the card — the same
 * small-spec discipline as the app shell's SIDEBAR_VARIANT_SPECS:
 * - `centered` — one floating card on the themed AuthScreen backdrop.
 * - `split` — the AuthShell brand panel beside the card.
 * - `bare` — full-bleed minimal: the AuthScreen backdrop with the card
 *   chrome dissolved (no surface/border/shadow).
 */
const AUTH_LAYOUT_SPECS: Record<UiAuthLayout, { shell: "screen" | "split"; cardChrome: "card" | "bare" }> = {
    centered: { shell: "screen", cardChrome: "card" },
    split: { shell: "split", cardChrome: "card" },
    bare: { shell: "screen", cardChrome: "bare" },
}

/**
 * The brand panel's words. Defaults must be true for any project, so they
 * say only the product's name and how sign-in works with the methods this
 * deploy has; no value props, no "welcome back", no workspace or teammates
 * (an owner rightly objected to those on a consumer app). A project says
 * more in repobot.project.json `auth.copy.panel` (headline, subheadline,
 * highlights); without highlights the panel shows no list.
 */
function panelCopy(methods: readonly string[]): {
    headline: string
    subheadline: string
    highlights?: string[]
} {
    const siteName = projectManifest.marketing.siteName ?? appName
    const panel = authSettings.copy?.panel
    return {
        headline: panel?.headline ?? `Sign in to ${siteName}`,
        subheadline: panel?.subheadline ?? methodSentence(methods),
        highlights:
            panel?.highlights !== undefined && panel.highlights.length > 0 ? panel.highlights : undefined,
    }
}

/**
 * KERNEL-OWNED (this directory carries a .pristine-manifest.json; a kernel
 * refresh may replace it). Do not edit this file to change the sign-in
 * surface; everything an app needs is a setting or a hook (docs/auth.md):
 * - words: repobot.project.json `auth.copy` (title/subtitle per view:
 *   start, signup, code, reset, reset-verify, challenge; `{appName}` is
 *   filled in) and `auth.copy.panel` (the split layout's welcome panel);
 * - methods: VITE_AUTH_METHODS (repobot.deploy.json `authMethods`);
 * - layout: repobot.theme.json `ui.auth.layout`;
 * - look: repobot.theme.json `direction` / `surfaces.auth` (ground, card
 *   outline, shadow and radius, display font for the title, button colours);
 * - anything else: CSS on the documented hooks (data-auth-surface,
 *   data-auth-card, data-auth-view, data-auth-part, data-direction="auth").
 *
 * The sign-in surface: a thin wrapper that binds the design system's
 * AuthShell + AuthCard to this app's auth client. The layout and card live
 * in @base/design-system and are iterated on in Storybook — no deploy
 * needed.
 *
 * In builtin mode every handler talks to the real backend. In local
 * (sandbox) mode the flows are simulated — no email leaves the machine and
 * every method resolves by signing in as the dev user — so the surface users
 * build against is pixel-identical to what deploys ship.
 */
export default function LoginPage(): React.ReactElement {
    const auth = useSnapshot(runtime.store.auth)
    const location = useLocation()
    const searchParams = React.useMemo(() => new URLSearchParams(location.search), [location.search])
    const returnToParam = searchParams.get(authReturnToParam) ?? undefined
    // The theme contract's `ui.auth.layout` wins when declared (the design
    // panel and remix write it); otherwise the per-register lean above
    // stands — exactly the navigation axis's declared-beats-preset rule.
    // Read through useThemeContract so a live contract edit repaints the
    // front door without a reload.
    const { ui } = useThemeContract()
    const authLayout: UiAuthLayout = ui.auth.declared ? ui.auth.layout : presetAuthLayout
    const layoutSpec = AUTH_LAYOUT_SPECS[authLayout]
    // Runtime override for the method list: the dashboard can live-toggle
    // sign-in methods (auth API GET /config) without a redeploy. Build-time
    // methods render immediately; the runtime list replaces them when (and
    // only when) the project has live-toggled. Fail-safe: fetch errors keep
    // the build-time list. Local (sandbox) mode reads it too — previews
    // must render the same method list deploys do; the flows below already
    // simulate every method.
    const [runtimeMethods, setRuntimeMethods] = React.useState<typeof authMethods>()
    React.useEffect(() => {
        if (isDisabledMode) {
            return
        }
        let cancelled = false
        void runtime.authClient.fetchRuntimeAuthMethods().then((methods) => {
            if (!cancelled && methods !== undefined) {
                setRuntimeMethods(methods)
            }
        })
        return () => {
            cancelled = true
        }
    }, [])

    if (auth.status === "signedIn") {
        return <Navigate to={postAuthRouteFromSearch(location.search)} replace />
    }

    if (isDisabledMode) {
        const notice = (
            <AuthNotice
                brand={layoutSpec.shell === "screen" ? <BrandMark /> : null}
                title="Sign-in isn't set up for this site yet"
                body="This site doesn't have accounts. Site owner? Open this project in Spaceboy and ask the agent to add authentication — the next deploy turns sign-in on."
                linkLabel="Back to home"
                linkHref="/"
            />
        )
        return layoutSpec.shell === "screen" ? (
            <AuthScreen>{notice}</AuthScreen>
        ) : (
            <AuthShell brand={<BrandMark />}>{notice}</AuthShell>
        )
    }

    // A redirect flow (OAuth, magic link) that landed with an MFA challenge
    // starts straight on the challenge view: the auth client adopted the
    // #mfa_challenge fragment and holds the pending challenge.
    const initialView =
        auth.status === "mfaChallenge" || runtime.authClient.hasPendingMfaChallenge()
            ? "challenge"
            : (VIEW_BY_PATH[location.pathname] ?? "start")
    const initialEmail = searchParams.get("email") ?? undefined

    const syncUrlToView = (view: AuthCardView, email: string): void => {
        const path = PATH_BY_VIEW[view]
        if (!path) {
            return
        }
        const params = new URLSearchParams()
        if (email.length > 0) {
            params.set("email", email)
        }
        if (returnToParam !== undefined) {
            params.set(authReturnToParam, returnToParam)
        }
        const query = params.toString()
        window.history.replaceState(null, "", `${path}${query.length > 0 ? `?${query}` : ""}`)
    }

    const card = (
        <AuthCard
            key={location.pathname}
            appName={appName}
            copy={authSettings.copy}
            // The split layout's panel carries the brand; the screen
            // layouts (centered card, bare) carry it on the card itself.
            brand={layoutSpec.shell === "screen" ? <BrandMark /> : null}
            chrome={layoutSpec.cardChrome}
            methods={runtimeMethods ?? authMethods}
            sandbox={isLocalMode}
            initialError={readAuthErrorFromUrl()}
            initialView={initialView}
            initialEmail={initialEmail}
            onViewChange={syncUrlToView}
            onSendCode={async (email) => {
                if (isLocalMode) {
                    // Sandbox: the code step is real so the UX matches
                    // deploys, but any 6-digit code passes.
                    return "Sandbox mode — no email sent. Enter any 6-digit code."
                }
                await runtime.authClient.signInWithMagicLink(email)
            }}
            onVerifyCode={async (email, code) => {
                if (isLocalMode) {
                    await signInAsLocalDevUser()
                    return
                }
                // Success flips the auth store to signedIn, which redirects above.
                await runtime.authClient.verifyEmailOtp(email, code)
            }}
            onPasswordSignIn={async (email, password) => {
                if (isLocalMode) {
                    await signInAsLocalDevUser()
                    return
                }
                await runtime.authClient.signInWithPassword(email, password)
            }}
            onPasswordSignUp={async (email, password) => {
                if (isLocalMode) {
                    await signInAsLocalDevUser()
                    return
                }
                await runtime.authClient.signUpWithPassword(email, password)
            }}
            onPasswordReset={async (email) => {
                if (isLocalMode) {
                    // Sandbox: the completion step is real so the UX
                    // matches deploys, but any 6-digit code passes.
                    return "Sandbox mode — no email sent. Enter any 6-digit code."
                }
                await runtime.authClient.requestPasswordReset(email)
            }}
            onCompletePasswordReset={async (email, code, newPassword) => {
                if (isLocalMode) {
                    await signInAsLocalDevUser()
                    return
                }
                // Success flips the auth store to signedIn, which redirects above.
                await runtime.authClient.completePasswordReset(email, code, newPassword)
            }}
            onOAuth={async (provider) => {
                if (isLocalMode) {
                    await signInAsLocalDevUser()
                    return
                }
                await runtime.authClient.signInWithOAuth(provider as OAuthProvider)
            }}
            onContinueAsGuest={async () => {
                if (isLocalMode) {
                    await signInAsLocalDevUser()
                    return
                }
                await runtime.authClient.signInAnonymously()
            }}
            onVerifyMfa={async (code) => {
                if (isLocalMode) {
                    await signInAsLocalDevUser()
                    return
                }
                // Success flips the auth store to signedIn, which redirects above.
                await runtime.authClient.verifyMfaCode(code)
            }}
            onSandboxSkip={signInAsLocalDevUser}
        />
    )
    if (layoutSpec.shell === "screen") {
        return <AuthScreen>{card}</AuthScreen>
    }
    const panelArt = authPanelArt()
    const PANEL_COPY = panelCopy(runtimeMethods ?? authMethods)
    return (
        <AuthShell
            brand={<BrandMark />}
            headline={PANEL_COPY.headline}
            subheadline={PANEL_COPY.subheadline}
            // Panel art (when the pack provides it) replaces the checked
            // list — fragments show the product better than bullets tell it.
            highlights={panelArt.panelSlot ? undefined : PANEL_COPY.highlights}
            panelSlot={panelArt.panelSlot}
            panelFooter={panelArt.panelFooter}
        >
            {card}
        </AuthShell>
    )
}

/**
 * Failed magic-link verifications redirect back to the app with the error in
 * the URL fragment (e.g. #error=server_error&error_description=...).
 */
function readAuthErrorFromUrl(): string | undefined {
    if (typeof window === "undefined") {
        return undefined
    }
    for (const raw of [window.location.hash.slice(1), window.location.search.slice(1)]) {
        const params = new URLSearchParams(raw)
        const description = params.get("error_description") ?? params.get("error")
        if (description) {
            return `Sign-in link failed: ${description.replace(/\+/g, " ")}`
        }
    }
    return undefined
}

async function signInAsLocalDevUser(): Promise<void> {
    const token = import.meta.env.VITE_LOCAL_AUTH_TOKEN
    if (!token) {
        throw new Error("VITE_LOCAL_AUTH_TOKEN is not set. Run `npm run bootstrap:env` at the repo root.")
    }
    await runtime.authClient.signInLocal(token)
}
