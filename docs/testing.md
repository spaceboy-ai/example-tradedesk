# Testing

Tests are blackbox and user-perspective: they execute real GraphQL operations against the in-process Apollo server and assert on API-visible results. Exemplars: `firebase/functions/test/Project/ProjectTest.ts`, `firebase/functions/test/Identity/UserTest.ts`.

## The harness (read once, then rely on it)

- `firebase/functions/test/MochaHooks.ts` — root hooks: patches `pg` for transaction-per-test (every test runs in a transaction rolled back afterward — never clean up manually), builds a fresh Apollo server, wires the inline test pubsub wrapper, stubs external boundaries, restores sinon.
- `firebase/functions/test/Utils/TestContext.ts` — types the Mocha context (`this.identityHelper`, `this.projectHelper`, `this.defaults`, `this.fakes`) and provides `addDefaults(this, ["account", "user", "project"])` for prerequisite provisioning.
- `firebase/functions/test/Utils/Gql/GqlUtils.ts` — `executeGql` / `executeGqlSuccess` run operations with a constructed principal; use the `asUser(...)` helper to act as a specific user.
- Domain helpers extend `BaseTestHelper` and speak GraphQL only (`firebase/functions/test/Project/ProjectTestHelper.ts`).
- Factories build inputs with unique values (`firebase/functions/test/Utils/Factories/`).

## Writing a test

```typescript
it("archives a project", async function () {
    await addDefaults(this, ["account", "user", "project"])
    const updated = await this.projectHelper.updateProject({
        objectId: this.defaults.project!.id,
        idempotencyKey: secureKey(),
        fields: { doArchive: true },
    })
    assert.equal(updated.status, "ARCHIVED")
})
```

Use `function () {}` (not arrows) whenever you touch `this`.

## Running

Scripts refuse to guess a database: the tests and `migrate:test` need an explicit `DATABASE_URL` (or all of `DB_HOST DB_PORT DB_NAME DB_USER DB_PASSWORD`) and print the target they use. Recipe: `AGENTS.md`, "Databases: scripts refuse to guess".

```bash
DB_MODE=embedded DB_TEST_PORT=56020 npm run dev:db:test           # your own test db on a free port (or docker, see AGENTS.md)
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:56020/postgres
npm run migrate:test   # once
npm test
npm run test:file -- test/Notes/NotesTest.ts   # one file (path relative to firebase/functions)
```

Do not run `npx mocha <file>` to run one file: the path is appended to the `spec` list in `.mocharc.yml`, so the whole suite still runs. `npm run test:file` uses `--no-config` with the same `require`, `node-option`, timeout and reporter flags, so only the files you name run.

A project that declares no `DATABASE` capability in `repobot.deploy.json` (for example a render-only service) skips, with a printed reason, the starter tests that need a kernel domain event handler its `src/index.ts` does not deploy. With `DATABASE` declared, a missing handler still fails.

## Web tests

The web app has a vitest + Testing Library harness (`web/app/vitest.config.ts`; happy-dom environment, vanilla-extract compiled). Tests live in `web/app/tests/` and render components directly, mocking the generated GraphQL hooks module (`src/generated/graphql/types`) with `vi.mock` — exemplar: `web/app/tests/View/Shop/TestCheckoutPage.test.tsx`. No database or emulator is needed.

```bash
npm run test:web
```

Template-shipped test files under `web/app/tests/` are pinned: a hash manifest
(`web/app/tests/.pinned-tests.json`, verified by every check run) fails the
gate if one is modified or deleted. Those tests encode the kernel's promises —
the seed contract in `blueprints.test.ts`, SEO defaults, brand wiring — so
when one fails after a change, fix the code so the promise still holds. New
test files are welcome and are not pinned. (Kernel developers refresh the
manifest with `node scripts/verify-pinned-tests.mjs --write` after intentional
template test changes.)

## Never

- Never call services or the database directly when a GraphQL path exists.
- Never weaken, rewrite, or delete a template-shipped test (or edit the pinned-tests manifest) to get a gate green — change the code so the pinned promise still holds, and add new tests for new behavior.
- Never add an external dependency without a default stub in `MochaHooks.ts` — the `assertAllMethodsStubbed` guard will fail the suite.
- Never write cleanup code; the rollback handles it.
- Never use timeouts in tests — no sleeps/delays (`setTimeout`, `sleep`) to wait for async work, no raising timeout budgets (Mocha `--timeout`, `this.timeout(...)`) to make a failing test pass, and no wall-clock timing assertions. Await the actual promise, event, or condition; for time-dependent logic (debounce, polling, retries), use fake timers (`sinon.useFakeTimers`) or inject the interval so the test controls time deterministically. A timeout failure is a correctness signal (hanging async work, missing stub, leaked handle) — fix the root cause.
