# Agent Guide

**Start here.** This first screen is the whole path for building an app from
your own machine (Claude Code, Codex, Cursor). Everything after "Where
things go" is reference: read a section when the task needs it.

A full-stack app hosted on Spaceboy: Postgres and a GraphQL API on Cloud
Functions (`firebase/functions/`), a React web app (`web/app/`), optional
iOS/Android apps on the same API. Sign-in, accounts and users already work.
You add your own tables, API and pages next to them.

**The path.** (`npm ci` once if `node_modules` is missing.)

1. **Data and API.** Follow `docs/adding-a-domain.md` (a worked Notes
   example: the exact files to create and edit) for each thing the app
   stores. When several people must see the same data (a family's tasks,
   staff and the day's bookings), apply its "Shared data" section: the
   account is the team, the owner invites people by email (Team page),
   and every row is keyed by account. Never `workspaceShared` for this:
   that shares the rows with everyone on the internet who signs up.
2. **Page.** Add a `dashboard.destinations` entry in `repobot.project.json`,
   run `npm run scaffold:ia`, and fill in the page it creates (same doc,
   step 9).
3. **`npm run check`** (seconds: codegen plus backend and web typecheck)
   after edits and **before every commit and push**. A push of code that
   does not compile still merges, then fails in the deploy build minutes
   later.
4. **Once, when the work is done:** `npm run check:all` (a few minutes:
   lint, build, web tests, prettier, kernel contracts; it rewrites tracked
   generated files, so commit what it changed) and the backend tests
   (`npm test` against a scratch database you start: "Databases" below).
5. `git add -A && git commit -m "…"` (a pre-commit hook re-formats staged
   files), then `spaceboy push`: it merges into `main` and deploys to the
   development environment, which takes several minutes, so give it a long
   timeout or run it in the background. Then `spaceboy app verify` runs
   `spaceboy.verify.json` (add a step per feature; "Verifying behind
   sign-in" below), and `spaceboy logs` shows failures.
   `spaceboy deploy --target production` publishes.

**Only when asked or warranted.** The design process ("Design") is for a
request about how the app looks, a brand, or a public product; a small
tool uses the kernel's shell and components as they are. iOS/Android work
is for projects whose `repobot.deploy.json` lists them under `platforms`,
or when the user asks for a phone app ("Mobile parity"). The "Hosted
workspace only" rules do not apply on your own machine.

**Where things go.**

| You are adding…           | Put it in…                                                                                      |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| A table                   | `firebase/functions/migrations/*.sql` (SQL first), mirrored in `src/Data/<Domain>/`             |
| Business rules            | `firebase/functions/src/Services/<Domain>/` (ownership checks live here)                        |
| API types and operations  | `Graphql/Core/<Domain>/*.gql` (found by codegen); root fields in `Graphql/Core/Schema.gql`      |
| Resolvers                 | `firebase/functions/src/Graphql/Resolvers/<Domain>/`                                            |
| Backend tests             | `firebase/functions/test/<Domain>/` (through GraphQL)                                           |
| Client GraphQL operations | `web/app/src/Graphql/Operations/Gql/<Domain>.ts`                                                |
| A signed-in page          | a `dashboard.destinations` entry in `repobot.project.json`, then `web/app/src/View/<Page>/`     |
| The app's name and look   | `repobot.project.json` (`marketing.siteName`, `auth.copy`) · `repobot.theme.json` (`direction`) |

**Verifying behind sign-in.** Sign in to your own development app only as
a test persona: declare it in `spaceboy.verify.json` (`personas`: name,
`displayName`, `roles`), give its roles meaning in
`firebase/functions/src/Services/Identity/TestPersonaSeed.ts` (make it a
member of what it should see), and use `spaceboy app verify` or
`spaceboy app signin --persona <name>` / `spaceboy app request --persona
<name>`. Personas come from the committed file (push to change them);
`spaceboy app personas reset` starts them fresh. Test personas exist only
on development: production refuses them,
and `app verify` there runs only the steps that need no sign-in. **Never**
read sign-in codes or tokens from the database, set `AUTH_DEV_CODE` to get
in, or sign in as a real person's address; ask the owner to sign in
themselves when production needs a look behind sign-in (`docs/auth.md`,
"Test sessions").

**What not to touch.**

- Generated code: anything under a `generated/` directory, and the
  `<ia:…>` blocks in `App.tsx`, `Router.ts` and `shellNavSections.tsx`
  (`npm run scaffold:ia` owns them).
- Kernel code: a directory that contains a `.pristine-manifest.json` is
  shipped by the starter and updated by the platform. `check:all` fails if
  you edit `web/design-system/`, `web/app/src/View/Landing/` or
  `web/app/src/View/Site/`; restyle through `repobot.theme.json` instead.
  In the other such directories add your own files and domains; do not
  rewrite the shipped ones. `scripts/` and the tests listed in
  `web/app/tests/.pinned-tests.json` are kernel too.
- `packs/` (the `blank` and `auth` starters) and the unrelated example
  backend domains (Cfo, Credit, Songs, Pitch, Drive, Shop, …). They are not
  part of your app. Leave them alone, do not delete them (`check:all`
  fails), and do not read them to learn the patterns: Identity, Project and
  the worked example are the reference.
- After a kernel update that retires starter files (kernel contract v10
  removed the old template packs), run
  `node scripts/prune-retired-kernel-paths.mjs` to list the leftovers and
  `--apply` to delete them (`docs/kernel-changelog.md`).
- The files you are expected to edit when adding a domain (the seams):
  `Graphql/Core/Schema.gql`, `src/Graphql/GraphqlResolvers.ts`,
  `src/Graphql/Resolvers/PartiallyResolved.ts`,
  `firebase/functions/graphql-codegen.yaml`, `src/Data/TablePrefix.ts`,
  `repobot.project.json`.

**Good to know.**

- Names: Spaceboy used to be called Repobot. `repobot.*.json`,
  `.repobot-*` files, `repobot-base` in package names and a `repobot`
  command (the same program as `spaceboy`) are the old name for the same
  product. Do not rename them.
- Mobile: the iOS and Android apps are in the tree for every project, but
  they are part of your task only when `repobot.deploy.json` lists `IOS` or
  `ANDROID` under `platforms` (absent means web only). For a web-only
  request, ignore `ios/`, `android/` and every "mirror it on iOS/Android"
  instruction below.
- Rules below marked "hosted workspace" apply only inside Spaceboy's own
  browser workspace. From your own machine you run git, installs, builds and
  servers yourself.
- A signed-in caller always has an application user (`principal.userId`,
  `principal.accountId`) in a deployed app; it is created on first sign-in.
  Each sign-up gets its own account, and anyone can sign up: other users,
  accounts and their data are closed unless a declared rule opens them.
  People share data by joining one account (`docs/authorization.md`,
  "Shared data").
- Agent files: this file is the source of truth. `CLAUDE.md` imports it;
  `.claude/rules/` is generated from `.cursor/rules/`
  (`npm run sync:agent-rules`); `.claude/settings.json` pre-allows only
  commands that read or check (see "Agent instruction files" at the end).

<!-- prettier-ignore-start -->
<!-- AGENT_MAP:v1 -->
## Pack map

Active pack: **auth** (`packs/active.json`). Generated by
`scripts/generate-agent-map.mjs` from `packs/auth/catalog.json` and the
pack tree — regenerate with `node scripts/generate-agent-map.mjs auth`;
never hand-edit between the AGENT_MAP markers.

This checkout was composed with the auth pack (**AuthBot**, base family `app`, full-stack). The home
surface at `/login` is `web/app/src/View/LoginPage/` — recipe:
`packs/auth/PACK.md`. When the user asks to change, restyle, or redesign
"the page" or "the app", they mean that view. Do NOT edit
`web/app/src/View/Blank/` unless the blank pack is the active pack.

The paths below are this pack's whole surface — read them before exploring
anywhere else.

### View files (`web/app/src/View/LoginPage/`)

- `web/app/src/View/LoginPage/LoginPage.tsx`
- `web/app/src/View/LoginPage/authPanelByPack.tsx`
- `web/app/src/View/LoginPage/authPanelCopy.ts`

### User-editable surfaces

- Theme: `repobot.theme.json` — brand colors, radius, density, font, mode;
  edit it first for restyles (this pack ships mode light)
- Capability manifest: `repobot.deploy.json` — declared capabilities and the
  platform-facing template identity

### Building a site (landing pages + sections)

Landing-site asks are DECLARED, not hand-written into `web/app/src/View/*`.
On blank (or any pack), define pages in `repobot.project.json` and let
the runtime map them through kernel sections (`docs/project-ia.md`).

1. Add `marketing.pages[]` entries in `repobot.project.json`:
   `{ id, path, title, blueprint, description?, sections? }`.
2. For finished from-scratch pages, add `sections[]` entries with real
   copy/media: `{ id, type, variant?, headline?, body?, ctaLabel?,
   description?, image? }` (hero also supports `accent`, `badge`,
   `secondaryCtaLabel`). Use shipped `type`/`variant` names only.
3. Optional per-page layout edits live in `repobot.landing.json`
   (`pages.<pageId>.sections`: order + variants + copy/media overrides).
4. Verify with `npm run typecheck` — marketing pages are runtime-manifest
   surfaces, so no scaffold step is needed unless you also add dashboard
   destinations (`npm run scaffold:ia`).
5. Restyle via `repobot.theme.json`; manifests keep structure remixable
   because the section skeleton stays data, not bespoke JSX.

| Section type | Allowed variants |
| --- | --- |
| `nav` | inline, minimal |
| `hero` | centered-stack, split-media, statement, form-first, product-frame, full-bleed-media, panel-collage, masthead-overlay, front-page, invitation, pinboard |
| `social-proof` | text-logos, metrics-row, marquee, ticker |
| `feature-grid` | cards-3up, icon-list, bento, checklist |
| `steps` | numbered-cards, timeline, horizontal-rail, message-thread |
| `testimonials` | quote-grid, single-featured |
| `pricing` | tiers, price-list, tickets, price-tags, builder |
| `faq` | accordion |
| `showcase` | card-grid, filterable-grid, collections, media-rail, specimens, stories, swatches, directory |
| `highlights` | alternating, stacked, setlist |
| `content-split` | media-right, media-left, report, feature, annotated |
| `rich-prose` | narrow, two-column |
| `card-grid` | 3up, 2up, 4up |
| `carousel` | cards, spotlight |
| `gallery` | uniform, masonry, justified, sequence, filmstrip, scrapbook, before-after, contact-sheet, photo-strip, covers |
| `logos` | strip, grid |
| `stats` | row, cards, bars |
| `comparison` | table, cards |
| `schedule` | week-grid, day-rows |
| `team` | grid, list, portraits |
| `blog-list` | cards, list |
| `cta-banner` | card, full-bleed, ticket, classified, colophon |
| `lead-form` | inline-email, contact-block, detail-form, quote-list |
| `footer` | single-row |
| `catalog` | finder, index, spec-table, library |

`nav`/`footer` section types are legacy chrome; new pages should prefer
`marketing.shell` (`navVariant`, `footerVariant`) for page chrome.

### Building an app (dashboard + sidebar shell)

App-shaped asks (dashboard, admin panel, CRM, tracker…) are DECLARED, not
hand-written. Declare destinations in `repobot.project.json`, run
`npm run scaffold:ia`, and the scaffolder wires the routes, the sidebar nav
(AppShell), and one page per destination — composed from themed kernel
components, so the result is restylable and remixable (docs:
`docs/project-ia.md`).

1. Add `dashboard.destinations[]` to `repobot.project.json`:
   `{ id, path, label, blueprint: overview|table|settings|custom, sections: [...] }`.
2. Each section is `{ id, type, title?, span? }` plus the content fields in
   the table below. Fill the content with REAL demo values (numbers, series,
   rows) so the page arrives finished, not placeholder. `span: "half"` puts
   consecutive sections side by side on one row.
3. Run `npm run scaffold:ia` (idempotent — re-runs never overwrite pages you
   have edited), then restyle via `repobot.theme.json`. Only hand-write a
   page body when no section type fits.
4. Verify with `npm run typecheck` — it confirms all the wiring. Generated
   pages and routes are already covered by the kernel's scaffold contract
   tests, and the marketing nav CTA auto-links the first destination, so the
   app is reachable from the site home with no hand-wired links. Do NOT run
   test suites for scaffolded pages, manifest/theme edits, or content-module
   copy edits; suites are only worth their minutes when you changed shared
   kernel code (web/core, web/design-system).

| Section type | Renders on | Content fields |
| --- | --- | --- |
| `stat-cards` | StatCardRow + StatCard (built-in sparklines) | cards: [{ label, value, hint?, delta?: { value, direction: up\|down\|flat, upIsPositive? }, tone?: accent\|success\|danger\|warning\|info, trend?: [numbers → sparkline] }] |
| `chart` | ChartCard (line \| area \| bar \| donut, themed) | chart: { kind?: line\|area\|bar\|donut, unit?: "$"\|suffix, stacked?, legendValues?, height?, series: [{ label, points: [{ x, y }] }] } |
| `data-table` | DataTable (sortable columns) | table: { columns: [{ id, header }], rows: [{ <columnId>: value }] } |
| `activity-feed` | ActivityFeed | items: [{ title, meta?, timestamp?, badge?: { label, tone? } }] |
| `detail-form` | form primitives (Label/Input/Button) | — |
| `settings-groups` | SettingsGroups | — |
| `filters-toolbar` | FiltersToolbar | — |
| `list-detail` | ListDetailLayout | — |
<!-- /AGENT_MAP -->
<!-- prettier-ignore-end -->

This repository is a domain-oriented full-stack starter: Firebase Functions + Apollo GraphQL + Drizzle/Postgres backend, React + Vite web app, backend-driven forms, pubsub events, and a blackbox test harness. Two exemplar domains — **Identity** (Account, User) and **Project** — demonstrate every pattern. When in doubt, imitate them.

## Repo map

| Path                             | What it is                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------- |
| `Graphql/`                       | GraphQL SDL — the API source of truth                                         |
| `protobufs/`                     | Protobuf event schemas (pubsub topics = message type names)                   |
| `firebase/functions/`            | Backend: `src/Data` → `src/Services` → `src/Graphql` → `src/CloudFunctions`   |
| `firebase/functions/migrations/` | SQL-first migrations (ordered, forward-only)                                  |
| `firebase/functions/test/`       | Blackbox test harness (GraphQL in-process, transaction-per-test)              |
| `web/core/`                      | Client runtime: Apollo client, auth, store                                    |
| `web/design-system/`             | Tokens, Radix primitives, components, SchemaForm renderer, Storybook          |
| `web/app/`                       | The product app: routes, pages, GraphQL operations                            |
| `ios/`                           | Native iOS app (SwiftUI + Apollo) sharing the same GraphQL API                |
| `android/`                       | Native Android app (Compose + Apollo Kotlin) sharing the same GraphQL API     |
| `packs/`                         | The `blank` and `auth` starters; `packs/active.json` names the one owning `/` |
| `scripts/`                       | All operational scripts (invoke via root `npm run`)                           |
| `env.manifest.json`              | Source of truth for every environment variable                                |
| `repobot.brief.json`             | What the user asked for at setup: facts, seed content, promise ledger         |
| `docs/`                          | Per-layer recipe guides (start with `docs/adding-a-domain.md`)                |

## Theming and restyling

`repobot.theme.json` (repo root) is the project's theme contract: brand accent
colors, corner radius, density, font, and default light/dark mode. The design
system derives all its tokens from it, so **edit that file first** for any
"change the colors / make it feel more X" request — the whole app (and the
`/theme` style-guide page) re-skins from one edit. Escalate only when tokens
can't express the ask: component props/slots next, then eject the component —
copy it into `web/app/src/Theme/overrides/` and re-point its export in
`web/app/src/Theme/ui.ts` (the `@ui` registry every page imports from).
**Never edit `web/design-system/` itself** — it must stay pristine
(`scripts/verify-ds-pristine.mjs` enforces this) so platform design-system
updates can land without clobbering your work. Full recipes:
`docs/design-system.md`.

The chosen design direction reaches every surface the starter owns:
`design:choose` writes its tokens into `repobot.theme.json` `direction`
(ground, surface, ink, accent, accent ink, fonts, outline, shadow, radius;
per-surface overrides in `surfaces.auth|console|checkout|email`), and the
sign-in screens, console kit, checkout pages and emails read them
(`docs/design-system.md`, "Direction tokens"). Sign-in words are
`repobot.project.json` `auth.copy`; `LoginPage` is kernel-owned
(`docs/auth.md`). Do not restyle those surfaces by hand-overriding kernel
pages; set the tokens, then use the documented `data-*` hooks.

The project's logo is a contract too: `repobot.project.json`
`marketing.brand` names the committed marks under `web/app/public/brand/`,
and the kernel renders each on its own surfaces — `logo` (the full wordmark,
transparent background) replaces the text wordmark in every manifest-driven
marketing nav and the blog masthead; `logoMark` (the square mark alone)
covers icon-sized shell surfaces; `icon` is the app icon/favicon; `social`
(the 1200×630 share card) becomes every page's
default `og:image`. Set `logo` and `social` together: without a social card
the SEO kernel falls back to the raw logo, which makes a poor share image.
`BrandMark` handles the sign-in surface and app shell. Keep that wiring;
when you build a custom nav or header by hand, use those exact files (never
a redrawn approximation) and keep the logo a link home. Stamping
`marketing.brand` never breaks kernel tests — they pin their own manifest
fixtures — so never remove brand entries to get a gate green.

The kernel's widget components (`StatCard`, `ChartCard`, `ActivityFeed`,
`DataTable`, `SettingsGroups`, `FiltersToolbar`, `ListDetailLayout`, toasts
via `useToast`) are there when they fit; they are not required. Charts in app
code go through `ChartCard`: **never import recharts directly** (it ships as
a lazy chunk behind `ChartCard`, and raw usage breaks theming).

## Design

When the user asks for a look, a brand, a landing page or a public product,
or asks to change how the app looks, follow the design process in
`docs/design/process.md`. Do it in order, and do not ask the user anything:
decide, record, continue. A small tool built for its owner (a family list,
a staff rota) skips it and uses the kernel shell and components as they
are, unless the user asks for more.

**The bar.** A one-line prompt should end as a product a person would take
for a real one from a company with a designer: complete (every screen the
category needs, a landing page, empty, loading and error states, an original
name and mark), believable (one invented world whose names, prices and ids
agree on every screen), and readable on a phone.

**Layout, type, colour and composition are your call.** Nothing in this
starter sets a house look: no default palette, font or component styling is
expected of you. `docs/design/reference.md` collects patterns that have
worked; it is optional reference, not rules. The exemplars in
`docs/design/exemplars/` show the standard; learn their structure and
restraint, never copy their look, name or palette.

For a console or dashboard there is a ready kit: the shell, tables, forms,
states, code samples and docs layout from our own consoles, themed by
`repobot.theme.json` (`@ui/console`; see it at `/theme/console`). Start
from it, restyle it, or build your own; nothing checks that you use it.

1. **Brief.** Write `design/brief.md` (every screen, the flows, the tone, one
   invented world), then `npm run design:plan`.
2. **Directions.** Draw the directions as self-contained HTML mockups in
   `design/directions/<id>/` (`design/plan.json` suggests how many; more or
   fewer is your call, with a one-line `--reason` at the choice). Then
   `npm run design:shoot -- directions` and
   `npm run design:check -- --stage directions`.
3. **Choice.** A fresh-context reviewer (a subagent or new session given
   only `npm run design:review-pack -- choice`) scores them with prompt (a)
   in `docs/design/review-prompts.md`; then `npm run design:choose`. Tell the
   user the choice in your final message (`design/choice.md`); never ask.
4. **Build to match.** Mock the remaining screens in `design/spec/`, run
   `npm run brand:generate` (one spec: `repobot.theme.json` `brand.kit` plus
   the direction; content-hashed files), build each route to its spec and keep the spec's
   `data-region` names. Wire `?__state=empty|loading|error` in development.
5. **Review.** `npm run design:shoot`, `npm run design:check`, then the
   fresh-context reviewer on each screen `npm run design:review-pack -- --changed`
   packs (prompt (b)); mark things that move on their own (clocks, live lists)
   `data-design-volatile` so a reshoot keeps their review. Fix scripted failures,
   then `must` defects, then `should`; three rounds at most. If anything is
   left, write `design/review/report.md` and say so in your final message.
   `design:shoot` also renders every email the app sends (light, dark, plain
   text) and `design:check` runs E1-E8 on them.

Look at your own screenshots before calling the reviewer. Never edit a
check, a spec or a screenshot to get a pass. The objective checks (overflow,
contrast, placeholder text, missing screens, landing page or states, page
errors, starter branding, a stale review) block a production deploy; the
rest only advise (`docs/design/rubric.md`). Finish by reporting the chosen
direction (`design/choice.md`), the check result and anything left failing.

## Packs and the home page

The home route (`/`) is owned by whichever pack `packs/active.json` names:
`App.tsx` maps the active pack key to its view (see `homePageByPack`). Before
changing "the page" or "the app" the user is looking at, read
`packs/active.json` and `packs/<key>/PACK.md` to find the view that actually
renders — `web/app/src/View/Blank/` is only the home surface when the blank
pack is active.

## Hosted workspace only (Spaceboy's browser workspace)

Skip this whole section when you work from your own machine with your own
tools (the command-line flow in "Start here"): there you run git, installs,
builds and servers yourself. These rules apply only when this repo runs
inside a Spaceboy workspace (streamed browser next to chat):

- The dev stack is **already running** with hot reload; edits appear in the
  user's preview automatically — including edits to the root manifests
  (`repobot.project.json`, `repobot.theme.json`, `packs/active.json`), which
  trigger a **full page reload**, not an HMR patch. A screenshot taken during
  that reload catches a loading spinner or the previous page — wait for the
  page to finish loading before screenshotting or concluding the content is
  stale; the manifest reload is reliable. Do not start/stop servers, run
  builds, or `npm install` unless explicitly asked.
- Do not run `git` commands in the hosted workspace; the platform commits
  and pushes automatically after each request. (From your own machine you
  commit yourself, then `spaceboy push`.)
- Keep final summaries to one or two sentences.
- Write progress updates and summaries for the app's owner, not for an
  engineer — they are often non-technical (sometimes a kid building a game).
  Describe what is changing in their app in plain words ("Making the race
  track scroll", "Fixing the countdown"), never internal mechanics like
  tests, APIs, refactors, test hooks, or file names. If the user talks shop,
  you can match them.
- You can create images with your image generation tool (logos, icons,
  sprites, backgrounds, illustrations). When the user asks for an image —
  for the app or just for themselves — generate it and save it inside the
  project (e.g. `web/app/public/`) with a descriptive filename. The platform
  attaches images you create to your chat reply automatically, so don't
  apologize about not being able to show them.
- When the user attaches a screenshot or mockup of a page and asks you to
  match it, that image is a **design spec**, not an asset. Recreate the
  layout in HTML/CSS — never paste the attached file into the page as an
  `<img>` or background (`docs/landing.md`, Matching an uploaded screenshot).
- For image _processing_ (cropping a logo, removing a background, slicing
  artwork into cells, deriving favicons, sampling a design's exact hex
  palette with `palette`), use `npm run image -- <verb>` (run it bare for
  usage) instead of hand-writing pixel math — it computes crop geometry from
  the image content and refuses operations that would cut artwork badly.
- For _photographs and other large page imagery_ (galleries, full-bleed
  heroes, collection covers — anything a customer would upload at camera
  resolution), run the original through
  `npm run image -- responsive <file> --out-dir web/app/public/<dir>`:
  it emits sized WebP variants plus a paste-ready media entry with
  intrinsic `width`/`height` and a `srcSet`. Never commit a raw camera
  file into a media slot — without the dimensions the page loses its
  layout-shift-free loading, and phones download desktop-sized files
  (`docs/landing.md`, "The photography-grade set").
- For the _brand kit_, one command does the whole job:
  `npm run brand:generate` renders the mark, wordmark (in the direction's
  display font), app icon, favicons, social card and email mark from one
  spec (`repobot.theme.json` `brand.kit`: `name`, `mark` (an SVG file),
  optional `wordmark`, `font`, `ink`, `tile`, `social`; see
  `scripts/brand/brand-kit.mjs`) under `web/app/public/brand/` with
  content-hashed names, and stamps `marketing.brand` and `email.mark` into
  `repobot.project.json`. `--name`, `--color`, `--svg` still override. Then
  `npm run codegen:emails`. Never hand-write render scripts for this.
- To verify a page actually works — renders without crashes, console errors,
  or dead requests — run `npm run page:check -- /route` (multiple routes at
  once are fine). It drives the pod's own Chromium against the running dev
  stack, prints every page error and failed request, and drops a full-page
  screenshot under `.dev/page-check/`. When matching an attached design, add
  `--compare <spec image> --width <design viewport>` to get one labeled
  design-vs-build side-by-side PNG. Never hand-roll browser automation or
  install playwright/puppeteer for this; the browser and its driver are
  already on the machine.
- Platform work beyond this repo (sign-in methods, integrations, billing,
  scheduled platform tasks) is yours to propose, not refuse: when the
  `repobot` CLI is available (workspace sessions run logged in with a
  project-scoped key), run `repobot actions list` to discover what the
  platform can do right now (the catalog is the source of truth — never
  enumerate capabilities from memory or say a capability doesn't exist
  without checking), then `repobot actions propose` to put a confirmation
  card in this chat. Nothing executes until the user confirms the card;
  never redirect the user to another chat or dashboard for something the
  catalog covers.
- Some catalog actions do their own implementation work on confirm — the
  action's description says so. Sign-in methods (`SET_AUTH_METHODS`) are
  the canonical case: confirming that one card enables the AUTH capability
  and launches the platform's own wiring run. For those, propose the card
  and stop — do not also implement that capability in this repo yourself,
  even when the project lacks it entirely; session-side wiring duplicates
  the metered run the confirmation launches, on a different line than that
  run builds from. Frame your reply around the card as the step that does
  the job, never as a follow-up to work you already did.

## Invariants (never break these)

Shared code in this repo comes in four tiers — kernels (compose via config),
chassis (imitate the exemplar), utils (call), packs (edit content). Before
building anything that feels reusable, find its tier: `docs/kernels.md`.

- Resolvers never touch the database; they call services and dataloaders.
- Schema changes are SQL migrations first; Drizzle TS tables mirror the SQL, never drive it.
- Entity CRUD forms are backend-driven SchemaForms; never hand-build them in the web app. (A one-field inline input, such as a quick-add box, is not a form.)
- `gql` documents live only in `web/app/src/Graphql/Operations/Gql/`.
- Design system stays domain-agnostic; styling is vanilla-extract from theme tokens only.
- Secrets never enter git or `VITE_` variables; env vars go through `env.manifest.json`.
- Throw `RpcError`, not `Error`, in backend code.
- Authorization is two-layer and deny-by-default (`docs/authorization.md`). Sign-up is open, so "signed in" proves nothing: a user reads their own record, group data requires membership, and reading across users or accounts requires the operator role (`OPERATOR_EMAILS`, nobody by default). Every root Query/Mutation field declares who may call it next to its resolvers (`ownData()`, `memberOnly(...)`, `operatorOnly()`, …, registered in `GraphqlResolvers.ts`); the Apollo gate refuses a field with no rule and `test/Graphql/RootFieldAuthorizationTest.ts` fails for it. Per-resource membership and role checks live in services, never resolvers.
- Sign-in surfaces are never hand-built: gate routes with `ProtectedRoutes` and render the kernel auth component (`AuthCard`/`AuthScreen` on web, the `SignInView` twins on iOS/Android). Methods are config (`VITE_AUTH_METHODS` / `AUTH_METHODS`); branding goes through the card's props and theme tokens (`docs/auth.md`). `scripts/verify-auth-surface.mjs` enforces this. The same holds for the shell around protected routes: render the kernel shell (`AppShell` on web, the `NavigationShellView` twins on iOS/Android), choose a variant and configure its navigation (`shellNavSections.tsx`, `docs/shell.md`); design everything inside it. `scripts/verify-shell-containment.mjs` enforces this.
- AI surfaces are never hand-built either: features needing an assistant render the kernel chat component (`AiChatThread` on web, the `AiChatStore`/`AiChatComponent` twins on iOS) over the kernel's streaming client and Ai service. Voice follows the same rule: push-to-talk surfaces compose the kernel voice broker (`AiVoiceService` + the `AiVoiceStore`/`AiVoiceComponent` twins) — never bespoke Realtime wiring or client-side keys. Customization is the system prompt, the voice instructions, and domain tools in `AiChatTools.ts`, not new plumbing (`docs/ai.md`).
- Inactive packs are never deleted or gutted: every directory under `packs/` stays intact — catalog, home view, assets — whether or not it is the active pack; switching what a project ships is an edit to `packs/active.json` (`packs/README.md`), never a deletion. Mechanically enforced: `scripts/verify-pack-integrity.mjs` (in `check:all`/`check:web`) fails any pack missing its directory, catalog, or home view.
- `web/app/src/View/Site/blueprints.ts` holds the _shared defaults_ every manifest-driven page starts from; its test pins the seed contract (the user's own words surfacing on their pages). Page-specific needs — CTA labels and anchors, section overrides, extra sections — belong in that page's inline `landing` config in `repobot.project.json` (`LandingConfig` already expresses `{ label, anchor }` CTAs and per-section overrides), never in a reshaped shared builder that changes what every other page gets.
- Document meta is never hand-set either: public pages declare title/description/OG by rendering the SEO kernel's `PageMeta` component (never `document.title` writes — lint enforces it), and `sitemap.xml`/`robots.txt` are generated from `repobot.project.json` at build — never hand-edited (`docs/seo.md`).
- The IA comes from `repobot.project.json` — extend it, don't bypass it. New marketing pages are manifest entries (rendered at runtime, no per-page route wiring); new dashboard destinations are manifest entries plus `npm run scaffold:ia`, which owns the `<ia:*>` managed blocks in Router/App/shellNavSections. Never edit inside those markers or hand-wire what the scaffolder wires (`docs/project-ia.md`). A designed home page is declared, not smuggled in: give the manifest page at `/` `"render": "custom"` and `"view": "web/app/src/View/<Page>/<Page>.tsx"`, and have `HomePage` in `App.tsx` render that view (the home route itself stays). A home page served around the manifest without that declaration leaves `repobot.project.json` describing a page nobody renders, and `verify-manifest-routes` fails the check.
- Checkout flows are never hand-built either: anything that sells keeps a server-side catalog in its own domain and composes the payments kernel (`paymentsService` sessions, the webhook, the `purchases` ledger, the `subscriptions` state table, session-gated delivery) — never bespoke Stripe wiring, client-side prices, or trust in a success redirect (`docs/payments.md`). The backend `Services/Shop` domain (catalog in `Services/Shop/ShopCatalog.ts`) is the one-time-purchase exemplar: give your project its own catalog in its own domain on the same shape; the kernel's checkout journey pages (`/checkout/success`, `/checkout/cancelled`, and `/checkout/test` in the sandbox) already handle the redirects. To land the buyer on the app's own page, pass `returnPath` on the checkout session and re-read `checkoutSession(id)` there (the `?session=<id>` the success page appends) to show the confirmation; set `successMessage` on the catalog product for the confirmation copy. Never build Stripe success URLs yourself. Subscriptions follow the same rule with two extra invariants: subscription checkout is never anonymous (the mutations are authenticated, never in the public allowlist — recurring billing entitles an account), and entitlement checks always go through `paymentsService.hasActiveSubscription` (`Services/Saas` is the exemplar: plan catalog + `createSubscriptionCheckoutSession`, the `/subscribe` journey, the settings Billing card, the Billing Portal).
- File persistence is never hand-built either: anything that stores user files (avatars, images, attachments) composes the storage kernel — `createUpload`/`finalizeUpload`/`fileUrl`/`deleteUpload` over the `uploads` table, `putUploadBytes` from `@base/core` on the client — never bespoke bucket wiring, raw filesystem writes, or client-side storage credentials. Private files are never served without an owner check, and clients only ever see signed URLs (`docs/storage.md`).
- Recurring work is never hand-built either: anything that must happen on a schedule (cleanup, digests, rollups) registers a job in the jobs kernel's registry (`src/Jobs/JobsRegistry.ts`: name + cron expression + handler calling the owning domain's service) — never a hand-rolled `setInterval`/`setTimeout` or bespoke scheduler wiring. Handlers must be idempotent (the run ledger guarantees at-most-once per due time, not exactly-once across crashes), and a failing job never breaks the tick (`docs/jobs.md`).
- Pageview tracking is never hand-built either: visit counting goes through the analytics kernel — the `PageviewBeacon` mounted once in `App.tsx` over the `analytics__request__api` beacon, with rollups owned by the `analytics-rollup` job — never third-party analytics scripts, cookies, or client-side identifiers. Raw IPs and user agents are never stored; the visitor identity is a daily-salted hash computed server-side, and retention lives in `AnalyticsConfig.ts` (`docs/analytics.md`).
- Embeddings and retrieval are never hand-built either: anything that turns text into vectors goes through the embeddings client (`aiEmbeddingsService.embedTexts` — never raw embeddings API calls), and every similarity query goes through the retrieval helper (`aiRetrievalService.indexDocuments`/`searchTopK` over the `ai_embeddings` store — never hand-written vector SQL). Retrieval-backed answers are registered chat tools (`search_blog_posts` over `Services/BlogKnowledge/` is the exemplar), so they work in every `AI_MODE` — the workspace embeds with the deterministic local embedding, free and offline (`docs/ai.md`).
- Transactional email is never hand-built either: anything that emails someone adds a template to the mail kernel's registry and calls `mailService.sendTemplatedMail` (template key + variables over the shared `MailWrapper` transport) — never inline HTML, bespoke SMTP wiring, or sends that can fail the flow they ride on (`docs/mail.md`). A template is words, not markup: the kernel's one email layout renders it, sign-in mail included, in the project's brand (name, accent and mark from `repobot.project.json` and `repobot.theme.json` via `npm run codegen:emails`) with a plain-text part, and no email prints a postal address. Auth's code emails keep their own contract file (`repobot.emails.json`, generated by the same command).
- PDF generation is never hand-built either: features that produce documents go through the documents kernel — a template directory under `firebase/functions/documents/templates/<key>/` (html + css + schema + sample) and the `documents__request__api` endpoint. A new document type is new template files, not new rendering plumbing (`docs/documents.md`).
- The brief is the promise ledger (`repobot.brief.json`): a nontrivial feature request becomes an ask (with acceptance assertions) before it becomes code, and a request that changes an earlier promise amends its existing ask — never re-mint ids, never erase. Compiled asks are realized only through the manifests, and `npm run brief:check` — not self-report — is the source of truth for whether an ask is done (`docs/brief-spec.md`). Small conversational edits the user watches land in the preview stay ledger-free.
- Tests are blackbox through GraphQL, using the Mocha context helpers.
- iOS follows Store → Component → View (`ios/App/SWIFT_IOS_STORE_COMPONENT_PATTERN.md`); iOS GraphQL operations live only in `ios/ApolloGraphql/Operations/`, and `AppGraphqlApi` is regenerated (`npm run graphql:ios:prebuild`), never hand-edited.
- Android follows the same Store → Component → View pattern (`android/app/KOTLIN_ANDROID_STORE_COMPONENT_PATTERN.md`); Android GraphQL operations live only in `android/app/src/main/graphql/`, and the schema is recomposed (`npm run graphql:android:prebuild`), never hand-edited.

## Mobile parity

This section applies only when the project targets mobile: `repobot.deploy.json`
lists `IOS` or `ANDROID` under `platforms` (set at project setup; add it
yourself when the user asks for a mobile app). The `IOS`/`ANDROID` entries
under `capabilities` only mean the native code ships in the tree. A web-only
request never needs changes under `ios/` or `android/`.

If this project targets iOS, user-facing
features should land on both web and iOS. After backend schema changes, run
`npm run graphql:ios:prebuild` to regenerate the Swift API. Full recipes:
`docs/ios-app.md`.

If this project targets Android, the same applies to Android:
after backend schema changes, run `npm run graphql:android:prebuild` to
recompose the schema. Full recipes: `docs/android-app.md`.

You never decide which platform checks to run: `npm run check:all` reads
`repobot.deploy.json` and covers exactly what this project is built for —
including the iOS/Android builds where the machine has the toolchain, and
skipping them (explicitly, in its output) where it doesn't; the platform
builds native apps remotely.

Native device capabilities are rails, not suggestions — users install these
apps on real phones (TestFlight / APK), so features that need the hardware
should use it. In `ios/App/Capabilities/`: `Haptics` (fire at moments of
physical consequence — a scan landing, a save committing), `CameraPermission`
(check before showing any camera surface; route denial to
`openSystemSettings()`), `QrScannerCamera` + `ArCameraView` (QR scanning
with AR checkmarks anchored on the scanned codes), `PhotoCaptureCamera`
(square photo capture; upload through the storage kernel),
and `ObjectDetector` (generic CoreML detection — drop a `.mlpackage` into
the Xcode project and inject it). All of them compose the same
`ArCameraView` shell, so a camera surface is: create the camera component,
embed `ArCameraView(arFrameDelegate: camera)`, observe the component.
Push notifications are wired end to end (`PushComponent` + the Settings
"Notifications" card); notify through the backend push kernel rather than
inventing a channel.

## Calling the backend from a native app (Swift/Kotlin)

A native app of your own (not `ios/` or `android/` of this tree) talks to the
deployed backend over plain HTTPS. Nothing here needs the web bundle.

**Where.** `spaceboy envs --json` (and the end of `spaceboy push`) print each
environment's `siteUrl`, `graphqlUrl` and `authUrl`. They are one address with
two function names: `<prefix>__graphql__request__api` is the GraphQL API
(POST JSON, `{"query", "variables"}`) and `<prefix>__auth__request__api` the
sign-in service. Locally (`npm run dev:up`) they are
`http://127.0.0.1:<functions port>/demo-repobot-base/us-central1/` plus the
function name; the port is in `.dev/functions-port`.

**Sign in with an emailed code.** All calls are `POST` with a JSON body to
`<authUrl>/<path>`; no header is needed.

1. `/otp` with `{"email": "a@b.com"}` mails a 6-digit code. It answers `{}`.
   A second request for the same address within a minute is refused; wait.
2. `/verify` with `{"email", "code"}` answers
   `{"access_token", "token_type": "bearer", "expires_in": 3600, "refresh_token", "email"}`.
   If the user has two-step sign-in on, it answers `{"mfa_required": true, "challenge_token"}`
   instead; finish with `/mfa/verify` (`{"challenge_token", "code"}`).
3. Send every GraphQL request with `Authorization: Bearer <access_token>`.
   Without a valid token only the API's public operations run; the rest answer 401.
4. Before the hour is up, `/token` with
   `{"grant_type": "refresh_token", "refresh_token": "<refresh_token>"}`
   answers a new session in the same shape. Each refresh token works once
   (60 days): store the new one every time. Using an old one again signs the
   person out everywhere. `/signout` with `{"refresh_token"}` ends the session.

Guests: `/anonymous` (empty body) answers the same session shape for the
"continue as guest" user. Other paths (`/signup`, `/token` with
`grant_type: "password"`, `/apple/native`) are in
`firebase/functions/src/CloudFunctions/Auth.ts`. On a development environment
a reserved test address (`name@example.com`) mails nothing: the code is kept
in the development test inbox, `spaceboy mail test-inbox --email name@example.com --json`
(reading a code deletes it), and `spaceboy app signin --email name@example.com --send-code`
does the whole sign-in and prints the session (`accessToken` with `--json`).

```swift
import Foundation

enum Backend {
    // From `spaceboy envs --json`.
    static let authURL = URL(string: "https://REGION-PROJECT.cloudfunctions.net/PREFIX__auth__request__api")!
    static let graphqlURL = URL(string: "https://REGION-PROJECT.cloudfunctions.net/PREFIX__graphql__request__api")!
    static var accessToken: String?
    static var refreshToken: String?

    static func post(_ url: URL, _ body: [String: Any]) async throws -> [String: Any] {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if url == graphqlURL, let accessToken {
            request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")
        }
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
    }

    static func sendCode(email: String) async throws {
        _ = try await post(authURL.appending(path: "otp"), ["email": email])
    }

    static func verify(email: String, code: String) async throws {
        let session = try await post(authURL.appending(path: "verify"), ["email": email, "code": code])
        accessToken = session["access_token"] as? String
        refreshToken = session["refresh_token"] as? String   // persist both in the Keychain
    }

    static func refresh() async throws {
        let session = try await post(authURL.appending(path: "token"),
                                     ["grant_type": "refresh_token", "refresh_token": refreshToken ?? ""])
        accessToken = session["access_token"] as? String
        refreshToken = session["refresh_token"] as? String   // the old one is now spent
    }

    static func graphql(_ query: String, variables: [String: Any] = [:]) async throws -> [String: Any] {
        try await post(graphqlURL, ["query": query, "variables": variables])
    }
}
```

**On the local stack** the GraphQL function runs with `AUTH_MODE=local` and
accepts only a local-only token, not the sign-in service's. Get one with
`npm run dev:token` (prints one line; `-- --out <file>` writes it with mode
0600 instead; `-- --email a@b.test --sub some-user` picks another local user).
Send it as `Authorization: Bearer <token>` to the local GraphQL URL. You never
read `.env.local`. `/otp`, `/verify` and `/anonymous` do not work locally; to
exercise the real sign-in flow, deploy to development (`spaceboy push`).

## Databases: scripts refuse to guess

Scripts refuse to guess a database. `migrate`, `migrate:test`, `drift-check`, the tests and the dev
scripts print the host, port and database they will use (and where each value came from)
and stop if it would come from a built-in default. Never point them at a port you did not start:
on a shared machine 5432 and 5433 belong to someone else's long-lived containers.

Recipe: scratch Postgres on a free port, explicit variables, migrate, test.

```bash
PORT=55980   # any free port; check with: lsof -i :$PORT
docker run -d --name myscratch-pg -e POSTGRES_PASSWORD=scratch -p $PORT:5432 pgvector/pgvector:pg16
export DB_HOST=127.0.0.1 DB_PORT=$PORT DB_NAME=postgres DB_USER=postgres DB_PASSWORD=scratch
# or one variable: export DATABASE_URL=postgres://postgres:scratch@127.0.0.1:$PORT/postgres
npm --workspace firebase/functions run migrate     # --test (migrate:test) reads the same variables
npm test                                           # the same variables
docker rm -f myscratch-pg                          # when done
```

Without Docker: `DB_MODE=embedded DB_TEST_PORT=$PORT npm run dev:db:test` starts this checkout's own
embedded Postgres on that port (user and password `postgres`).

All of `DB_HOST DB_PORT DB_NAME DB_USER DB_PASSWORD`, or a full `DATABASE_URL`, runs without anything
else; a partial set is refused. `ALLOW_DEFAULT_DB=1` (or `--use-default-db`) opts in to the built-in
default; use it only for your own database. `npm run dev:db` creates your own local database on the
conventional ports and needs `DB_PORT` / `DB_TEST_PORT` (or the opt-in) when not run in a terminal.
The helper is `firebase/functions/src/Utils/DbTarget.ts`.

## Quality gates

Run before declaring any task done (`check:all` passes on the untouched
starter; a failure is about your change):

```bash
npm run check       # seconds: codegen + backend and web typecheck; before every commit and push
npm run check:all   # everything this project is built for: codegen + lint + build + web tests (+ native builds where shipped) + prettier
npm test            # backend blackbox tests (needs a migrated database in the DB_* / DATABASE_URL variables)
npm run test:file -- test/<Domain>/<Name>Test.ts   # one backend test file (`npx mocha <file>` would run the whole suite: it appends to .mocharc spec)
npm run test:web    # web component tests (vitest; no database needed)
npm run design:shoot && npm run design:check   # after a design change (see "Design"); check:all reads its result
```

`check:all` re-runs codegen and the SEO generator, so it can rewrite
tracked files (`generated/`, `web/app/public/robots.txt`): commit them.

**Cadence: `check` often, the rest once at the end.** The full gates verify the
FINAL state of a task; running them per-edit multiplies minutes-long
builds across every intermediate state and verifies nothing the final
run won't. Sequence all the edits for a work unit first, then run the
gates one time. While iterating on a specific failure, run only the
failing test file — not `check:all`, not the full suite. Skip gates a
change cannot have touched (a web-only edit doesn't need `npm test`; a
copy edit doesn't need a rebuild). Deploys are never a verification
step — `spaceboy push` (or a deploy script) runs when shipping is the task,
not to check that code compiles.

Backend tests are not optional: the promotion gate runs the full backend
suite (`scripts/verify-backend-tests.mjs` — starts the embedded test
database, migrates, runs mocha) before any task merges, so a suite you never
executed will fail you at the finish line. Run it yourself first. New domain
logic — anything with business rules a user described (pricing, state
transitions, permissions, money) — ships WITH blackbox tests for those
rules, written against the GraphQL API like `test/Identity/` and
`test/Project/` (note: the Mocha context field is `this.apolloServer`).
Test files are compiled by `tsc` like all other backend code — narrow
`unknown`-typed GraphQL results (e.g. `executeOperation` data) instead of
leaving strict-mode errors that pass mocha but fail the build.

Template-shipped test files under `web/app/tests/` are pinned (hash manifest
at `web/app/tests/.pinned-tests.json`, verified by every check run): they
encode the kernel's promises — the seed contract, SEO defaults, brand wiring.
When one fails after your change, fix the code so the promise still holds;
weakening or deleting the test (or editing the manifest) is never the fix.
New behavior gets new test files, which are welcome and not pinned.

CI (`.github/workflows/ci.yml`) runs only the checks that apply to this kind
of project. A client-only project skips the backend job. A project that
builds its own web app (its `web/app` build script runs no `vite build`)
skips the starter's performance budget. In any project made from the
starter, checks of the starter's own brand and untouched pages pass as "not
applicable". `npm run project:shape` shows which kind this checkout is, and
`docs/project-checks.md` has the full table. To add a project-specific check,
define a root `ci:project` script; for a system tool your tests need, list it
in `.github/ci-apt-packages.txt` (new). Do not edit the workflow to skip a
starter check: if one fails on code this project no longer has, the shape
predicate is wrong. Fix the predicate in `scripts/lib/kernel-only.mjs`.

## Operations (always via npm scripts)

`npm run dev:up` (full local stack; returns once it answers) · `dev:status` · `dev:down` (stops only what this checkout started) · `dev:db` / `dev:db:test` / `dev:db:reset` · `migrate` / `migrate:test` · `codegen` (after editing `.gql`/`.proto`) · `bootstrap:env` · `dev:token` (a local-only auth token for a native app or curl) · `storybook`.

Shipping a Spaceboy project is `spaceboy push` (development) and `spaceboy deploy --target production`. `npm run deploy:dev` / `deploy:prod` are a manual Firebase deploy for a self-hosted copy of this repo; do not use them for a Spaceboy project.

## Task routing

| If the task involves...                 | Read...                            |
| --------------------------------------- | ---------------------------------- |
| A new domain or entity                  | `docs/adding-a-domain.md`          |
| "Should this be a kernel?" / reuse      | `docs/kernels.md`                  |
| Tables, queries, ids                    | `docs/data-layer.md`               |
| Schema changes / migrations             | `docs/migrations-and-db.md`        |
| Business logic / services               | `docs/services.md`                 |
| GraphQL schema, resolvers, dataloaders  | `docs/graphql.md`                  |
| Auth checks, roles, permissions         | `docs/authorization.md`            |
| People sharing data, invitations, teams | `docs/authorization.md` (Shared)   |
| Sign-in surface, auth methods, reuse    | `docs/auth.md`                     |
| Customize sign-in / auth emails         | `docs/auth-emails.md`              |
| Checkout, Stripe, selling things        | `docs/payments.md`                 |
| Sending email, receipts, templates      | `docs/mail.md`                     |
| Scheduled jobs, cron, recurring work    | `docs/jobs.md`                     |
| AI assistant, chat, voice, model tools  | `docs/ai.md`                       |
| Embeddings, retrieval, chat w/your data | `docs/ai.md` (Retrieval)           |
| App shell, sidebar, navigation          | `docs/shell.md`                    |
| Landing page, marketing site, waitlist  | `docs/landing.md`                  |
| SEO, page titles, social cards, sitemap | `docs/seo.md`                      |
| Load speed, bundle size, fonts budget   | `docs/performance.md`              |
| Site pages, dashboard sections, routes  | `docs/project-ia.md`               |
| What the user asked for at setup        | `docs/brief-spec.md`               |
| Project setup runs (the playbook)       | `docs/setup-web.md`                |
| PDF generation, document templates      | `docs/documents.md`                |
| File uploads, avatars, attachments      | `docs/storage.md`                  |
| Pageviews, visitors, usage analytics    | `docs/analytics.md`                |
| Create/edit forms                       | `docs/forms.md`                    |
| Events, pubsub, dead-lettering          | `docs/pubsub-events.md`            |
| Writing or fixing tests                 | `docs/testing.md`                  |
| UI components / styling                 | `docs/design-system.md`            |
| Colors, branding, theme, dark mode      | `docs/design-system.md` (Theming)  |
| Pages, routing, data fetching           | `docs/web-app.md`                  |
| The iOS app (screens, Swift codegen)    | `docs/ios-app.md`                  |
| The Android app (screens, Kotlin)       | `docs/android-app.md`              |
| Env vars, secrets, auth modes           | `docs/environments-and-secrets.md` |
| Running things locally                  | `docs/local-development.md`        |

## Agent instruction files

One source of truth, read by every coding agent:

| Agent       | Loads                                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Claude Code | `CLAUDE.md` (imports this file), `.claude/rules/*.md` (always-on or by path), `.claude/settings.json` (permissions)            |
| Codex       | this file (`AGENTS.md`, from the repo root down to the folder it runs in; 32 KiB by default, so the essentials are at the top) |
| Cursor      | this file and `.cursor/rules/*.mdc`                                                                                            |

- `.cursor/rules/*.mdc` is the source for the coding rules.
  `.claude/rules/` is generated from it: edit the `.mdc`, then run
  `npm run sync:agent-rules`. `npm run check:agent-rules` (a kernel publish
  gate) fails when they drift.
- `.claude/settings.json` pre-approves only commands that read or check and
  change nothing outside this folder: the repo's typecheck, test and check
  scripts, and the read-only `spaceboy` commands (`whoami`, `projects
list|show`, `deploys`, `logs`, `cicd`, `db tables|migrations`,
  `secrets list`, `billing show`). Everything that ships, deletes, changes
  data or secrets, or can charge money always asks a person first:
  `spaceboy push`, `deploy`, `undeploy`, `projects delete`,
  `secrets set|delete`, `db query` (a permission rule cannot reliably
  exclude `--write`, so every query asks), `billing buy|publish|capacity`,
  `topup`, `build`, and `git push`. `npm run test:claude-permissions` checks
  these defaults. Change them in your own `.claude/settings.local.json`,
  not here.
- These files are yours to edit; a kernel refresh never overwrites them.
