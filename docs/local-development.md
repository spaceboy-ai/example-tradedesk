# Local Development

## Fresh clone to running app

```bash
npm install                    # one install, all workspaces
DB_PORT=55432 npm run dev:up   # env bootstrap -> db -> migrate -> codegen -> emulator -> web
```

`dev:up` returns as soon as the web app, the database and the functions all
answer, and prints their URLs, pid files and logs; the services keep running
in the background. It is safe in an agent's command loop. Then open the web
URL it printed and click "Skip as local dev user". `dev:up` is idempotent:
rerun it any time; running components are left alone.

## The pieces (all via root npm scripts — never run docker/emulators by hand)

| Command                                           | What it does                                                                                         |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `npm run dev:up`                                  | Everything, in order, with health waits; returns when up (`-- --follow` to tail)                     |
| `npm run dev:status`                              | Up/down per component with ports, pids and logs; exit 0 when up, 1 when not                          |
| `npm run dev:logs`                                | Tail all service logs                                                                                |
| `npm run dev:down`                                | Stop what this checkout started, and nothing else (data kept)                                        |
| `npm run dev:db` / `dev:db:test` / `dev:db:reset` | Postgres 16 (`DB_MODE=docker`, `embedded` or `external`, below)                                      |
| `npm run migrate` / `migrate:test`                | Apply SQL migrations (explicit DATABASE_URL or DB\_\* required)                                      |
| `npm run codegen`                                 | Regenerate after `.gql` / `.proto` changes                                                           |
| `npm run dev:token`                               | Print a local-only auth token for a native app or curl (`-- --out <file>`, `-- --email`, `-- --sub`) |
| `npm run check:all`                               | Full quality gate (CI-equivalent)                                                                    |
| `npm test`                                        | Backend blackbox tests (needs test db + migrate:test)                                                |
| `npm run storybook`                               | Design-system workbench on :6006                                                                     |

## Databases, and what dev:down stops

- `DB_MODE=docker` (default): this checkout's own container, named
  `spaceboy-<folder>-<id>-core` (or `-test`) and labelled
  `dev.spaceboy.checkout=<id>`, where `<id>` comes from the checkout's path.
  No script uses a fixed, machine-wide container name, so another project's
  database is never adopted, reused or stopped.
- `DB_MODE=embedded`: real Postgres binaries from npm, no Docker; data under
  `.devdata/`. The platform sandbox uses this.
- `DB_MODE=external DB_PORT=<port>`: a database you already run; dev scripts
  wait for it and never start or stop it.

`dev:db` records what it started in `.dev/started/`. `dev:down` stops the
web server and emulator by their pid files, the containers recorded there
that also carry this checkout's label, and this checkout's embedded clusters
(whatever `DB_MODE` says now). Anything else on the machine is left alone.

## Switching packs

- `npm run dev:pack -- <key>` switches which starter (`blank` or `auth`) owns `/` (`scripts/lib/pack-switch.mjs`); `npm run dev:pack` lists them.
- Switching packs (or resetting to `blank`) restores every overlaid file byte-for-byte — no git diff to clean up.
- `auth` needs the backend: `npm run dev:up`.

## Where things run

- Web dev server: http://127.0.0.1:5173 (or the next free port; `dev:up` prints it)
- GraphQL (functions emulator): http://127.0.0.1:5001/demo-repobot-base/us-central1/graphql__request__api
- Postgres core/test: `DB_PORT` / `DB_TEST_PORT`
- Logs: `.dev/logs/`, pids: `.dev/pids/`, what was started: `.dev/started/`

## Running alongside the platform stack

The repobot platform's local stack (`dev:local:up` in that repo) owns the
functions emulator port 5001. To run this kernel's stack on the same machine,
move its emulator:

```bash
FUNCTIONS_PORT=5601 npm run dev:up
```

`dev-up.sh` generates `firebase.local.json` (gitignored) with the port
override and points the web server's `VITE_GRAPHQL_URL` at it — nothing to
hand-edit, and the web port already auto-bumps past the platform's (5173 →
5174). Set `FUNCTIONS_PORT` before the first `dev:up` (or `dev:down` first);
an already-running web server keeps the URL it started with.

## Troubleshooting

- `npm run dev:status` first. Each script fails with an actionable message (e.g. Docker not running → start it or `DB_MODE=embedded`).
- Blown-away generated types → `npm run codegen`.
- Weird db state → `npm run dev:db:reset` then `npm run migrate`.
- An older checkout's `base-local-core` / `base-local-test` container is no
  longer used or stopped by these scripts. To keep using its data, run with
  `DB_MODE=external DB_PORT=<its port>`.

## Calling the local stack from a native app or a script

The local GraphQL function runs with `AUTH_MODE=local`: it accepts one kind of
token, signed with this checkout's `LOCAL_AUTH_SECRET`, and the sign-in service
(`/otp`, `/verify`, `/anonymous`) is not available, because it needs
`AUTH_MODE=builtin` and a secret that only deployed environments receive.
`npm run dev:token` prints a fresh local-only token without anyone opening
`.env.local` (the secret never leaves the script); send it as
`Authorization: Bearer <token>` to
`http://127.0.0.1:<functions port>/demo-repobot-base/us-central1/graphql__request__api`
(the port is in `.dev/functions-port`). `-- --out <file>` writes the token to a
file (mode 0600) instead of printing it. The token is refused by any deployed
environment. To exercise the real email-code or guest sign-in, push to the
development environment (`AGENTS.md`, "Calling the backend from a native app").
