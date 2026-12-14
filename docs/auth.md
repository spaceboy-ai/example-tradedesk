# Auth

Auth is a modular kernel component with three layers. Understanding the split
is what lets you restyle the login surface, add a sign-in method, or reuse
auth in a new template without touching the other layers.

| Layer   | Where                                                             | What it owns                                                                                                                                                                                                  |
| ------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface | `web/design-system/src/components/AuthCard.tsx` + `AuthShell.tsx` | The sign-in UI: the card's method rendering and view states (code entry, reset, sign-up), plus the split-layout screen (branded welcome panel + content pane). Purely presentational — handlers are injected. |
| Client  | `web/core/src/Auth/`                                              | The `AuthClient` interface and the two implementations: `BuiltinAuthClient` (deployed) and `LocalAuthClient` (sandbox dev JWT).                                                                               |
| Backend | `firebase/functions/src/Services/Identity/`                       | Token verification (`TokenVerifier`), the built-in auth service (`BuiltinAuth/`, exposed as `auth__request__api`), and user/account linking.                                                                  |

The iOS (`ios/App/Auth/`, `ios/App/View/SignIn/`) and Android
(`android/.../auth/`, `.../view/signin/`) apps mirror the client + surface
layers natively.

## Sign-in methods are config, not code

The method registry lives in `web/core/src/Auth/AuthMethods.ts`. Deployments
choose methods with the `VITE_AUTH_METHODS` env value (`AUTH_METHODS` on
native): a comma-separated, ordered list of:

| Method       | Notes                                                                                                                                                                                                     |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `email-code` | Default. Email OTP with a magic-link fallback. Works on every provisioned project with zero setup.                                                                                                        |
| `password`   | Email + password. Sign-up confirms the email via an emailed verify-link button (clicking it signs the user in); password reset is code-based.                                                             |
| `google`     | OAuth redirect flow. Requires a Google OAuth client (`GOOGLE_SIGNIN_CLIENT_ID`/`SECRET`, injected from the platform's Google Sign-In integration).                                                        |
| `apple`      | Sign in with Apple. Redirect flow on web/Android; native `ASAuthorizationController` sheet on iOS. Requires the Apple credentials in `APPLE_SIGNIN_*` (provisioned via the platform's provider settings). |
| `github`     | OAuth redirect flow. Requires a GitHub OAuth app (`GITHUB_SIGNIN_CLIENT_ID`/`SECRET`). The primary verified email is read from the emails endpoint.                                                       |
| `facebook`   | OAuth redirect flow. Requires a Facebook app (`FACEBOOK_SIGNIN_CLIENT_ID`/`SECRET`). Sign-in fails cleanly if the user withholds their email.                                                             |
| `discord`    | OAuth redirect flow. Requires a Discord application (`DISCORD_SIGNIN_CLIENT_ID`/`SECRET`).                                                                                                                |
| `x`          | OAuth redirect flow with PKCE. Requires an X app (`X_SIGNIN_CLIENT_ID`/`SECRET`) with "Request email from users" enabled so the confirmed email is readable.                                              |
| `linkedin`   | OIDC redirect flow. Requires a LinkedIn app (`LINKEDIN_SIGNIN_CLIENT_ID`/`SECRET`) with the "Sign In with LinkedIn using OpenID Connect" product.                                                         |
| `anonymous`  | "Continue as guest". Guests are keyed by a synthetic `guest-<sub>@anonymous.invalid` email (see `GuestIdentity.ts`).                                                                                      |

The list's order is the render order of the sign-in surface. All three
platforms parse the value with identical semantics — the parity contract is
pinned by `web/app/tests/Auth/AuthMethods.test.ts`,
`ios/AppTests/AuthMethodsTests.swift`, and
`android/app/src/test/.../AuthMethodsTest.kt`.

The env value is the deploy-time baseline; methods can also be live-toggled
without a redeploy. The platform writes the enabled list into the
per-environment auth-config secret (the same live secret that carries email
templates — `LiveAuthConfig.ts`, see `docs/auth-emails.md`), the auth API
serves it at `GET /config`, and every login surface fetches it on mount via
`authClient.fetchRuntimeAuthMethods()`, keeping the build-time list as the
render-immediately fallback. The sandbox is no exception: its auth API reads
the same payload from a platform-written file (`AUTH_CONFIG_FILE`, see
`LiveAuthConfig.ts`), and the local auth client fetches `GET /config` like
the builtin one — a dashboard toggle shows up in an open preview within the
same ~minute it reaches deploys. The endpoint returns `methods: null` until a
project first live-toggles, so untouched projects behave exactly as before.

## OAuth providers: one registry, one seam

OAuth providers live in a single backend registry,
`firebase/functions/src/Services/Identity/BuiltinAuth/OAuthProviders.ts`.
Each provider is a definition object — `isConfigured`, `buildAuthorizeUrl`,
`exchangeCode` returning a normalized `{ subject, email, emailVerified,
displayName }` profile — and everything downstream is generic:

- The auth API (`CloudFunctions/Auth.ts`) exposes `GET /:provider/start` and
  a callback per registered provider. `BuiltinAuthService.signInWithOAuthProfile`
  finds-or-creates the user and links the provider subject onto
  `auth_identities` (one nullable `<provider>_subject` column per provider,
  unique-indexed).
- The web client (`BuiltinAuthClient.signInWithOAuth`) just navigates to
  `/:provider/start` — adding a provider requires no web client change beyond
  the `AuthMethods.ts` registry entry.
- Existing accounts link automatically by verified email: signing in with
  Apple using the same address as a Google/email account attaches the new
  subject to the existing identity rather than creating a duplicate user.

Standard providers (GitHub, Facebook, Discord, X, LinkedIn) are built by the
`standardOAuth2Provider` factory in `OAuthProviders.ts`: a config object
(authorize/token URLs, scope, env prefix, and either an OIDC id_token or a
profile-endpoint fetch) produces the whole definition. X's mandatory PKCE is
absorbed there too — the code_verifier is derived from the signed state JWT,
so no server-side flow state is needed.

Apple has two extra wrinkles the registry absorbs: its client secret is a
short-lived ES256 JWT minted from the team's private key
(`mintAppleClientSecret`), and its authorize flow POSTs the callback
(`response_mode=form_post`), so the Apple callback is a POST route. On iOS
the native sheet skips the redirect entirely: the app posts the
`ASAuthorizationController` identity token to `POST /apple/native`, which
verifies it against Apple's JWKS and issues the same session tokens.

### The platform callback proxy (`AUTH_OAUTH_PROXY_URL`)

Providers require every redirect URI to be whitelisted in the OAuth app,
and an environment's own callback URL changes as environments come and go.
When `AUTH_OAUTH_PROXY_URL` is set (the platform injects it for deployed
environments), the redirect_uri handed to providers — at authorize time and
again at code exchange, where they must match — is the platform's stable
proxy (`{proxy}/{provider}/callback`) instead of this environment's
`AUTH_PUBLIC_URL`. The start route then adds an `origin` claim (this
environment's auth origin) to the state JWT; the proxy reads it without
verifying the signature — it can't, the secret is per-environment — and
forwards the callback here after checking the origin against its allowlist
of provisioned environments. The signature is verified here as always, so a
tampered origin either fails the proxy's allowlist or lands on an
environment whose secret rejects it. X's PKCE survives the hop because the
code_verifier is derived from the state string, which the proxy forwards
untouched. Without the env var, nothing changes: providers redirect
straight to `AUTH_PUBLIC_URL` and each environment's URL must be
whitelisted individually.

In the sandbox (`AUTH_MODE=local`) every provider button simulates —
clicking it signs in as the local dev user, no credentials needed — so the
surface is fully exercisable before any provider is configured.

To add another provider: add its key to `AuthMethods.ts` (web) and the
native `AuthMethod` enums, add a `standardOAuth2Provider` config to
`OAuthProviders.ts` (a bespoke definition only if its flow is irregular),
add a `<provider>_subject` column migration (mirrored in `AuthIdentity.ts`),
map it in `oauthSubjectFields`, declare its env vars in `env.manifest.json`,
and give the platform a provisioning path for its credentials. The label
maps in `AuthCard.tsx` and the native sign-in views grow one entry; no other
surface or client code changes.

## Iterating on the login surface (no deploy needed)

`AuthCard` is a design-system component with full Storybook coverage
(`AuthCard.stories.tsx`): every method combination, the code-entry / reset /
sign-up views, error states, sandbox mode, and a custom-brand example run
against mock handlers. To tune styling:

```
npm run storybook   # from the repo root
```

The app's `LoginPage` is a thin wrapper that binds the card to the
runtime's auth client, so Storybook is pixel-identical to the product.

### LoginPage is kernel-owned: change it through settings and hooks

`web/app/src/View/LoginPage/` and the design system's `AuthCard`/`AuthShell`
are kernel code (pristine manifests; a kernel refresh may replace them).
Do not edit them. Everything a product needs is a setting:

| What           | Where                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| Words per step | `repobot.project.json` `auth.copy.<view>.title` / `.subtitle` (views below; `{appName}` is filled in) |
| Welcome panel  | `repobot.project.json` `auth.copy.panel` (`headline`, `subheadline`, `highlights`)                    |
| Methods shown  | `VITE_AUTH_METHODS` (`repobot.deploy.json` `authMethods`), as above                                   |
| Layout         | `repobot.theme.json` `ui.auth.layout` (`centered`, `split`, `bare`)                                   |
| Look           | `repobot.theme.json` `direction` + `surfaces.auth` (docs/design-system.md "Direction tokens")         |

Views: `start`, `signup`, `code` (code entry), `reset`, `reset-verify`,
`challenge`.

```json
"auth": { "copy": {
    "start": { "title": "Back to {appName}", "subtitle": "We'll email you a 6-digit code." },
    "code": { "title": "Check your inbox" }
} }
```

With a direction in the theme the screen paints its ground, the card its
surface, outline, shadow and large radius, the title its display font, the
inputs and the submit button the control radius and outline, and the button
the accent with the accent ink. Without one it renders as before.

**Card hooks** for anything the settings do not cover (CSS in your own
stylesheet, keyed on these attributes): `data-auth-surface="screen|split"`
(the root, which also carries `data-direction="auth"` and the `--sb-*`
custom properties when the theme has a direction), `data-auth-card`,
`data-auth-view="<view>"`, `data-chrome="card|bare"`, and
`data-auth-part="brand|heading|title|subtitle|message|error|footnote"`. The
mark is the project's own (`marketing.brand`, rendered by `BrandMark`,
`data-brand-mark`); `design:check` D15 fails a sign-in card that shows any
other mark or ignores the direction.

The sandbox login page renders the _same_ configured methods as deploys —
every action simulates by signing in as the local dev user — so what you
build against locally is what ships.

## Dedicated auth routes

Every flow has its own URL, so marketing CTAs and transactional emails can
deep-link straight to the right step:

| Route              | Card view      | Typical entry point                          |
| ------------------ | -------------- | -------------------------------------------- |
| `/login`           | `start`        | "Sign in" CTA                                |
| `/signup`          | `signup`       | "Get started" / "Create account" CTA         |
| `/forgot-password` | `reset`        | "Forgot password?" links                     |
| `/reset-password`  | `reset-verify` | Password-recovery emails (`?email=` prefill) |
| `/magic-link`      | `code`         | Sign-in code emails (`?email=` prefill)      |

All five render the same `LoginPage` surface: the pathname picks the card's
starting view and `?email=` pre-fills the address. In-card transitions keep
the URL truthful with `history.replaceState` (via `AuthCard`'s
`onViewChange`) without remounting, so form state and status messages
survive the flow.

## The account settings destination

The signed-in exemplar ships a `/settings` destination inside the protected
shell (`web/app/src/View/Settings/SettingsPage.tsx`, mirrored natively by the
`SettingsView` twins in `ios/App/View/Settings/` and
`android/.../view/settings/`; the shell's profile menu links to it — see
`docs/shell.md`). It owns:

- **Profile editing** through the existing backend-driven user update
  SchemaForm (`userUpdateFormSchema` + `updateUser` — the same machinery the
  Users page uses; nothing is hand-built). Native settings edit the display
  name through the shared `updateUser` mutation via the platform
  `UserComponent`.
- **Auth identity, read-only** — the signed-in email and auth mode come from
  `currentUser` and the environment; the settings page never mutates them.
- **Password change** — web only, and only when the deployment runs builtin
  auth with the `password` method enabled. It calls the existing
  `auth__request__api` `POST /password` endpoint (the same
  `BuiltinAuthService.updatePassword` path the recovery flow uses) through
  `authClient.updatePassword(newPassword)`. In local (sandbox) auth mode
  there is no password to manage, so the section is hidden.
- **Sign out** via `runtime.authClient.signOut()` (`AuthComponent.signOut`
  natively).

## Reusing auth in a new template

A template that needs auth renders `AuthShell` + `AuthCard` (or the simpler
centered `AuthScreen` + `AuthCard`), passes the resolved methods, and wires
the handlers to `runtime.authClient`. The screen follows the app's theme out
of the box: it renders in the active theme mode (else the
`repobot.theme.json` default) with a token-derived backdrop, and the app's
`BrandMark` names it from `repobot.project.json` `marketing.siteName` (env
`VITE_APP_NAME` overrides). Brand it further via `AuthShell`'s `headline`,
`subheadline`, and `highlights` (the welcome panel) and the card's `brand`,
`title`, and `subtitle` props; restyle via the theme tokens. Nothing in the
card knows about the auth backend — a different backend only needs a new
`AuthClient` implementation in `web/core`.

### The layout follows the register

The kernel's `LoginPage.tsx` is not one fixed composition: it picks the
layout per marketing preset (`AUTH_LAYOUT_BY_PRESET`) — panel-led registers
(dark-dev, soft-saas, warm-boutique, aurora-dark) get the split `AuthShell`
with the branded welcome panel, while typographic and raw registers
(editorial, brutalist, mono-utility, luxe-light) render one centered card
on the themed `AuthScreen` backdrop. By default the panel says only what is
true for any project: "Sign in to <siteName>" and one sentence built from
the configured methods ("Sign in with a code sent to your email."), with no
list of highlights. Set `auth.copy.panel` for anything more.
Override the lean with `ui.auth.layout` and the words with `auth.copy`
(above), never by editing `LoginPage.tsx`. The theme contract's `character` supplies the panel wash
and card elevation (docs/design-system.md), so the surface treatments
follow the register with no extra wiring.

## Two-factor authentication (TOTP): session elevation

MFA is one inserted state, not a parallel login system: verifying the
primary factor (password, email code, or an OAuth callback) stops being
sufficient to mint a session when the identity has a confirmed second
factor. Everything else — token minting, refresh rotation, sign-out — is
untouched.

### The state machine

```
                     no confirmed factor
credentials OK ────────────────────────────► AuthSession (as today)
      │
      │ confirmed factor
      ▼
MFA_CHALLENGE  ── valid TOTP or recovery code ──► AuthSession
      │
      ├─ wrong code (rate-limited) ──► MFA_CHALLENGE (attempt counted)
      └─ 5 failures in 15 min ──► LOCKED (423) for 15 min
```

The challenge state is carried by a **challenge JWT**: signed with the same
`AUTH_JWT_SECRET`, subject = the identity id, `purpose: "mfa_challenge"`,
5-minute expiry. The data API and `GET /me` reject any token whose
`purpose` is not `access`, so a challenge token grants exactly one thing:
the right to call `/mfa/verify`. No server-side challenge table — expiry
and signature carry the state, matching the stateless access-token design.

Every primary flow funnels through the same seam (`issueSession` in
`BuiltinAuthService`): JSON flows return `{ mfaRequired: true,
challengeToken }` with no tokens; the OAuth redirect callback redirects to
the app with `#mfa_challenge=<jwt>` in place of the token fragment.

### Schema

- `auth_mfa_factors` — one row per identity for v1: `identity_id` (unique),
  `secret` (base32, encrypted at rest with the auth secret), `confirmed_at`
  (null until the first valid code — unconfirmed factors never gate login),
  timestamps.
- `auth_mfa_recovery_codes` — ten per enrollment: `identity_id`,
  `code_hash` (sha256, same discipline as refresh tokens), `used_at`
  (single-use).

### Endpoints (auth function)

| Route               | Auth            | Effect                                                                 |
| ------------------- | --------------- | ---------------------------------------------------------------------- |
| `POST /mfa/enroll`  | access token    | Creates the unconfirmed factor; returns the `otpauth://` URI + secret. |
| `POST /mfa/confirm` | access token    | First valid code confirms; returns the recovery codes exactly once.    |
| `POST /mfa/verify`  | challenge token | Valid TOTP or unused recovery code mints the full session.             |
| `POST /mfa/disable` | access token    | Requires a current code; deletes the factor and recovery codes.        |
| `GET /mfa/status`   | access token    | `{ enabled }` — what the Settings Security section renders from.       |

TOTP is RFC 6238 (SHA-1, 6 digits, 30 s step, ±1 step skew — see
`BuiltinAuth/Totp.ts`), verified with a constant-time compare. Failed verifies count per identity; the lockout
threshold and window live next to the code-request rate limits.

### Clients

- `AuthCard` gains a `challenge` view: 6-digit code input, a "use a
  recovery code instead" toggle, lockout messaging. `AuthClient` grows
  `verifyMfa(challengeToken, code)` and the sign-in methods return a
  discriminated result (`session | mfaChallenge`) instead of a bare session.
- Settings gains a **Security** section: enroll (QR + copyable secret on
  web; on iOS/Android the `otpauth://` URI opens the authenticator app
  directly, with the QR as fallback), confirm, recovery-code display,
  disable.
- The native twins mirror the web flows exactly; `AuthStatus` gains a
  challenge state so the shells can route to the challenge view.

## Related docs

- `docs/auth-emails.md` — customizing the OTP/confirmation/recovery emails.
- `docs/authorization.md` — what happens after sign-in (principals, scoping).
- `docs/environments-and-secrets.md` — how auth secrets and SMTP are wired.

## Sign-in methods are enforced on the server

The login page decides what to show; the auth function decides what to
accept (`firebase/functions/src/Services/Identity/BuiltinAuth/AuthMethodPolicy.ts`).
Password sign-up, the password grant, setting a password and guest sessions
(`POST /anonymous`) are refused with `PERMISSION_DENIED` unless the method is
enabled: in the platform's live auth config when it carries methods, else in
`AUTH_METHODS` (comma-separated, the same names as `VITE_AUTH_METHODS`), else
email codes only. An app that offers passwords or guest sessions must
therefore have them in its enabled methods on the server, not only on the
login page.

Passwords, where an app offers them:

- `POST /signup` only ever creates a new, unverified identity. It never
  writes to an identity that already exists, whatever created it (email code,
  a provider, an earlier sign-up).
- The password signs nobody in until that sign-up's own confirmation link is
  used. If the mailbox is first proven another way (an emailed code, a
  provider), the unconfirmed password is dropped.
- A signed-in user sets or changes their password at `POST /password`; this
  never marks an email verified.
- Without an email channel, password sign-up is refused; it auto-confirms
  only on the emulator and under tests.
- Hashes written before the fix (`scrypt$…`) are not honoured: `/signup`
  could write them onto someone else's identity, and nothing in the row says
  who chose the password. The fixed code writes `scrypt.v2$…`. A user with an
  old hash is told to use "Forgot password", which proves the mailbox and
  sets a new one. `firebase/functions/scripts/clear-legacy-password-hashes.ts`
  lists the old hashes (dry run by default) and clears them with `--execute`.

An email address counts only once its mailbox is proven:

- A session is issued (and renewed) only for a verified identity; guests
  carry a synthetic address.
- A provider profile whose email the provider did not verify is refused.
- The first proof of a mailbox (emailed code or link, a provider) removes
  what was attached to the identity before it: an unconfirmed password, other
  provider links, earlier sessions.
- Emailed codes spend their attempt budget and are consumed in single
  conditional statements, so racing requests cannot exceed five guesses or
  use one code twice.

## Test sessions: verifying a deployed app behind sign-in

The agent that deploys an app needs to check it works behind the sign-in
wall without an inbox. The sanctioned way is a **test session**, minted by
the Spaceboy platform for a **test persona** the project declares. Nothing
else is: never read sign-in codes or tokens from the database, set
`AUTH_DEV_CODE` to get in, or sign in with a real person's address.

1. Declare personas in `spaceboy.verify.json` at the repo root (the
   platform records them at each deploy and signs only those, with exactly
   their roles; a persona with `operator` needs an organisation owner or
   admin to sign in), with the
   smoke steps `spaceboy app verify` runs (the platform's CLI docs describe
   the step format):

    ```json
    {
        "personas": { "manager": { "displayName": "Test Manager", "roles": ["manager"] } },
        "steps": [
            {
                "name": "manager sees the dashboard data",
                "as": "manager",
                "graphql": { "query": "query { currentUser { id } }" },
                "expect": { "json": { "data.currentUser.id": { "exists": true } } }
            }
        ]
    }
    ```

2. Give the roles meaning in
   `firebase/functions/src/Services/Identity/TestPersonaSeed.ts` (app code):
   make the persona's user a member of whatever it should see. It runs once
   per process per persona, so keep it idempotent. The kernel understands
   one role itself: `operator` (docs/authorization.md).
3. After `spaceboy push`, run `spaceboy app verify`, or
   `spaceboy app request --persona manager --query '…'` for one-off checks.

What the kernel guarantees (`Services/Identity/TestSession.ts`, tested in
`test/Identity/TestSessionTest.ts`):

- A test identity's address is `<persona>@<deploy-slug>.dev.spaceboy.test`
  (`.test` is reserved and never routes mail). Every real sign-in path
  (codes, `AUTH_DEV_CODE`, passwords, recovery, providers) refuses
  `*.spaceboy.test` and `*.repobot.test`, so no real identity can hold one.
  One function decides (`Services/Identity/TestIdentityEmail.ts`): it lower-cases,
  drops a trailing dot and refuses an address with more than one `@`.
- The token carries `test_session: true`, the persona and its roles, issuer
  `spaceboy-test-session`, and audience equal to this deployment's
  `DEPLOY_SLUG`; the address must be the persona's own in this deployment's
  domain. Anything else is refused, as is a reserved address without the
  marker.
- Test sessions are accepted only on development (`DEPLOY_POSTURE=dev`, the
  emulator, tests). A production deploy refuses them even with a valid
  signature.
- They are short-lived (the platform mints 15 minutes; the kernel refuses
  more than an hour or a token without an expiry) and have no refresh
  token. They cannot set a password or a second factor. The `jti` is
  logged, not tracked: a session reaches only a development app, as a
  persona the repository declares, for 15 minutes, and an organisation
  owner can stop further mints (`spaceboy app test-sessions disable`).
- Persona users are marked (`users.is_test_persona`) and left out of the
  `users` list unless `includeTestPersonas` is set. `resetTestPersona`
  (called by `spaceboy app personas reset`) lets a persona delete its own
  user, after `TestPersonaSeed.resetTestPersona` removes its app data.
- Mail is never sent to a test identity: `MailService` and every mail
  wrapper drop the recipient and log `mail.test_session_suppressed`.
- The principal carries `testSession` (persona and roles), and every
  test-session request writes an `auth.test_session` log line.
