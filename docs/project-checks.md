# Which checks apply to my project

The CI workflow (`.github/workflows/ci.yml`) ships in every project made
from the starter. Some of its checks test the starter itself: its neutral
placeholder brand, its untouched pages, its Vite app, its backend. A project
that replaced those parts would fail on code it no longer has, and the
platform refuses a production deploy while checks on main are red. So the
workflow first works out what kind of project it is running in, and skips
only the checks that test parts this project does not have.

`npm run project:shape` prints the answer for your checkout.

## The facts

All four come from `scripts/lib/kernel-only.mjs`. CI, `check:all` and the
individual checks all read them from there.

| Fact            | True when                                                                                                                           | Function           |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| kernel          | there is no `.repobot-template-ref` (the starter's own repo)                                                                        | `isKernel`         |
| derived project | `.repobot-template-ref` exists (every project made from the starter has it)                                                         | `isDerivedProject` |
| client-only     | `repobot.deploy.json` has `"clientOnly": true` (a static web app; no backend is deployed)                                           | `isClientOnly`     |
| custom web app  | the `build` script in `web/app/package.json` does not run `vite build` (for example `node build-game.mjs`), or that file is missing | `hasCustomWebApp`  |

If `repobot.deploy.json` is missing or unreadable, the project counts as full
stack. `projectShape(root)` returns all four facts. `checkPlan(shape)` turns
them into the three gated groups in the table below.

`scripts/lib/stack-class.mjs` answers a different question: whether the
local dev stack runs Vite alone or the full harness. That depends on the
template's capabilities, not on these facts.

## What runs where

The **Project shape** job runs first and publishes the facts as outputs
(`run_backend`, `run_kernel_only`, `run_starter_web_app`). Jobs and steps
gate on those outputs. A skipped job or step does not make the run red.
The platform reads the conclusion of the whole `ci.yml` run, and only
`failure`, `timed_out` and `startup_failure` count as red.

| Check                                                                                      | Kernel | Full-stack project (own brand) | Client-only, starter web app | Client-only, own web build |
| ------------------------------------------------------------------------------------------ | :----: | :----------------------------: | :--------------------------: | :------------------------: |
| Secret scan (gitleaks)                                                                     |  runs  |              runs              |             runs             |            runs            |
| Docs path check (`check:docs`)                                                             |  runs  |       runs (see note 1)        |      runs (see note 1)       |     runs (see note 1)      |
| Backend build and test (codegen, lint, build, migrations, drift, blackbox tests, prettier) |  runs  |              runs              |           skipped            |          skipped           |
| Web: codegen, pack/auth/agent-map gates, script contracts, generated-code freshness        |  runs  |              runs              |             runs             |            runs            |
| Web: typecheck, lint, `web/app` tests, the project's own `web/app` build                   |  runs  |              runs              |             runs             |            runs            |
| Design process contract (`test:design`) and manifest routes                                |  runs  |       runs (see note 2)        |      runs (see note 2)       |     runs (see note 2)      |
| Kernel upgrade safety (`test:kernel-upgrade`)                                              |  runs  |       runs (see note 2)        |      runs (see note 2)       |     runs (see note 2)      |
| The untouched starter's own design checks (`test:design-starter`)                          |  runs  |            skipped             |           skipped            |          skipped           |
| Performance budget of the starter web app (`verify-perf-budget.mjs`)                       |  runs  |              runs              |             runs             |          skipped           |
| Performance budget unit tests, pinned tests theme-agnostic                                 |  runs  |              runs              |             runs             |            runs            |
| Project checks (`npm run ci:project`, if the project defines it)                           |  runs  |              runs              |             runs             |            runs            |
| Preview parity, publish gates, compose gate, kernel bake, templates, web bundles           |  runs  |            skipped             |           skipped            |          skipped           |

1. In a derived project, if a kernel guide cites a starter file that the
   project's git history shows it deleted, the check prints a note instead
   of failing. If a cited path never existed in the project, the check
   still fails. In the kernel, every cited path must exist. The docs job
   checks out full history so it can tell these two cases apart.
2. Some tests inside these suites check only the kernel's own files: that
   the favicons are the neutral placeholder (`neutral-defaults.test.mjs`),
   that `starter-defaults.json` is fresh, and that seed files keep their
   frozen bytes. In a derived project those tests pass as "not applicable".
   The rest of each suite still runs. The D8 fixture test compares against
   a freshly rendered neutral placeholder, not this checkout's favicon. The
   same tests skip the same way when you run them locally (`check:all`,
   `npm run test:design`).

`check:all` uses the same facts: it skips the backend sections in a
client-only project, and the performance budget passes as "not applicable"
when the project has its own web build.

## Adding your own checks

- **A project-specific check** (for example a smoke test of a game's built
  site): add a `ci:project` script to the root `package.json`. The web job
  runs it after the build, so you never need to edit the workflow.
- **System tools your tests need** (for example `ffprobe`): list one apt
  package per line in `.github/ci-apt-packages.txt` (new) (`#` starts a comment).
  Both the backend and web jobs install them, so CI does not depend on what
  the runner image happens to include.
- **Your own `robots.txt` / `sitemap.xml`**: delete the "Generated by" line
  from the file. `web/app/prebuild.sh` then leaves it alone (`docs/seo.md`).

## Local next steps per shape

Run `node scripts/lib/kernel-only.mjs --next-steps` to see what to run next.

- **Client-only:** run `npm install`, then `npm --workspace web/app run dev`.
  No database or Docker is needed.
- **Full stack:** run `npm install`, then `npm run dev:up`. That uses
  Postgres in Docker. Without Docker, run `DB_MODE=embedded npm run dev:up`.

The pre-commit hook formats staged files with the prettier already
installed in the project. If prettier is not installed, the hook commits
without formatting and prints a note. It never downloads anything.
