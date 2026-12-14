# Authorization

Sign-up is open on every app, so anyone on the internet can become a
signed-in caller. "Signed in" therefore proves nothing about what a caller
may read. The rule:

- A user may read and change **their own** user record.
- Anything that belongs to a group (a project, an organisation, a workspace
  you add) requires **membership** of that group, and the role where it
  matters.
- Reading **across** users or accounts (listing all users, all accounts, the
  purchases ledger, job runs) requires the **operator** role, which nobody
  holds until the app sets `OPERATOR_EMAILS`.
- **Guests** (anonymous sessions) reach only fields that say so.

Two layers enforce it, in two different places. Both are mandatory; neither
substitutes for the other.

## Layer 1 — the execution gate (declared rules)

Every GraphQL operation is gated **outside resolvers** by an Apollo plugin in
`firebase/functions/src/Graphql/GraphqlServer.ts`. Before execution starts,
`authorizeExecution` looks up the rule each selected root field declares and
enforces it. **Every root Query and Mutation field must declare a rule**; a
field with none is refused for every caller, and
`firebase/functions/test/Graphql/RootFieldAuthorizationTest.ts` walks the
schema and fails the build for it. A new field cannot ship unprotected by
omission.

A domain declares its rules next to its resolvers and registers them in
`firebase/functions/src/Graphql/GraphqlResolvers.ts` (`domainAuthorizations`),
using the constructors in
`firebase/functions/src/Graphql/GraphqlAuthorization.ts`:

```ts
export const notesAuthorization: RootFieldAuthorization = {
    Query: {
        notes: ownData(), // the service lists only the caller's notes
        note: memberOnly("notesService.getNoteForUser: the note's owner"),
        noteCreateFormSchema: stateless(),
    },
    Mutation: {
        createNote: ownData(),
        updateNote: memberOnly("notesService.updateNote: the note's owner"),
    },
}
```

| Rule                      | Who passes the gate             | What the resolver and service must do                                                                                       |
| ------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `ownData()`               | Signed-in callers               | Take the user from `context.principal`, never from arguments; return or change only that user's rows.                       |
| `accountData()`           | Signed-in callers               | Take the account from `context.principal.accountId`; return or change only that account's rows (shared by its people).      |
| `memberOnly("check")`     | Signed-in callers               | The field names a resource by id; the service method named in the note refuses non-members (layer 2).                       |
| `stateless()`             | Signed-in callers               | Return no stored data (a create form's schema).                                                                             |
| `operatorOnly()`          | Operators (`OPERATOR_EMAILS`)   | Nothing more. The only rule for a field that reads or writes across users or accounts.                                      |
| `workspaceShared(reason)` | Signed-in callers (see tenancy) | APP-WIDE: every signed-in user of the app sees the same rows. Never for a person's or team's data; app-wide examples only.  |
| `publicField(reason)`     | Anyone, no sign-in              | Be safe for the whole internet (server-side prices, no stored personal data). See `docs/payments.md` for the shop exemplar. |

- Guests are refused unless the rule says `{ guests: true }`
  (`ownData({ guests: true })`). Give a guest only their own rows.
- The lists of `publicField` and `workspaceShared` fields are pinned in
  `RootFieldAuthorizationTest.ts`: opening a field to the internet, or
  sharing a table between all signed-in callers, changes that test too, on
  purpose. A new domain uses `ownData`, `accountData`, `memberOnly` or
  `operatorOnly`.
- An operation with no principal runs only when _every_ root field it
  selects is `publicField` (or introspection), so a public field can never
  smuggle a protected one through in the same document.
- The gate throws `RpcError("UNAUTHENTICATED", ...)` (HTTP 401) for a missing
  principal and `RpcError("PERMISSION_DENIED", ...)` (HTTP 403) for a refused
  one. To change who reaches a field, change its declared rule; never weaken
  the gate itself.
- The gate decides _whether the caller may call the field_. It never
  inspects arguments or rows: "is this caller a member of **that** project"
  is layer 2.

### Operators

`OPERATOR_EMAILS` (comma-separated, in `env.manifest.json`) names the app's
operators. It is empty on deploys, so on a fresh app nobody can list users or
accounts; the local default is the sandbox's own dev user (`dev@local.test`).
With built-in auth the email must be verified on the identity that signed in
(`firebase/functions/src/Services/Identity/OperatorService.ts`), and a guest
is never an operator. On development only, a platform test persona whose
roles include `operator` (`spaceboy.verify.json`, docs/auth.md "Test
sessions") is an operator for its test sessions. `context.actor()` gives resolvers
`{ userId, isOperator }` to pass to services.

### Shared data: the account is the team

"Staff see today's bookings", "the family sees the family's tasks": a few
people sharing one set of data is the account. Every user is in exactly one
account (`principal.accountId`); the person who signs up is its `OWNER`.

- Key the rows by `account_id` and scope with the three calls in
  `firebase/functions/src/Services/Identity/AccountScope.ts`:
  `accountCaller(context.principal)` (the account from the server-side
  principal, never from arguments; the id is a `CallerAccountId`, the only type
  the other two calls accept), `inAccount(table, accountId)` for lists,
  and `getAccountRowOrThrow(db, table, id, accountId)` for every by-id read,
  update and delete. Declare the fields `accountData()` / `memberOnly(...)`.
  Worked example: `docs/adding-a-domain.md`, "Shared data".
- The rules (`firebase/functions/src/Services/Identity/TeamService.ts`,
  tested in `test/Identity/TeamTest.ts` and `TeamConcurrencyTest.ts`):
    - Only an `OWNER` invites (the Team page `/team`, linked from Settings, or `inviteToAccount`), and
      the invited person always joins as `MEMBER`. An owner promotes or demotes
      with `setAccountMemberRole` and names the account with `renameAccount`.
    - An invitation works only while the person who sent it is still an owner
      of that account. Leaving, being removed or being demoted revokes their
      pending invitations.
    - The invited address, signed in, reads `accountInvitationPreview` (who
      invites, into which account) and accepts with
      `acceptAccountInvitation(leaveCurrentAccount: true)`: they move into the
      account, and what they made in their old account stays there,
      unreachable. Without the flag the move is refused. Someone already in
      the account keeps their role.
    - An account with other people in it always keeps an owner: its only
      owner cannot leave, accept elsewhere or be demoted. An account left
      empty keeps no pending invitations.
    - Limits: 20 invitations per inviter and 3 per address (across the app)
      per day. The email's subject is fixed; the inviter's name and the
      account name appear only in the body, labelled, as plain text of at most
      60 characters with links removed.
    - Owners revoke invitations and remove people (`removeAccountMember`);
      anyone can `leaveAccount`. Someone who leaves or is removed gets a fresh
      account of their own.
- Test personas share an account when one's roles include
  `teammate-of:<persona>` (`spaceboy.verify.json`); that persona's step must
  run first.
- Do not invent a parallel "workspace", "family" or "organisation" table
  for this. Use a membership table of your own (the `project_memberships`
  shape) only when one person must belong to several groups at once.

### Single-workspace or multi-tenant

Every sign-up gets its own account (`principal.accountId`), and nobody else
is in it until its owner invites them (above). The shipped Identity and Project
domains are closed across users: `users`, `accounts`, `createUser`,
`createAccount`, `purchases` and `jobRuns` are `operatorOnly()`; `projects`
lists the caller's own memberships; `project(id)` requires membership.

The example domains Entry, Songs, Cfo (one advisory practice, whose first
caller becomes the advisor) and the workspace QuickBooks connection are
single-workspace: one table everybody who is signed in shares
(`workspaceShared`). If your app is multi-tenant, or you do not use them, set
`WORKSPACE_SHARED_ACCESS=operators` and they are closed to everyone but
operators.

Building a multi-tenant app: each account is a tenant (above). Never take
an organisation, account or user id from arguments as proof of anything, and
never declare a tenant's data `workspaceShared`: that shares it with
everyone on the internet who signs up.

## Layer 2 — per-resource checks (authorization)

Checks that a caller may touch a specific row live **in the service layer**,
never in resolvers. The exemplar is `ProjectService.updateProject`
(`firebase/functions/src/Services/Project/ProjectService.ts`): it requires the
acting user to hold a writer role on the project before applying the update.

```ts
async updateProject(request: UpdateProjectRequest): Promise<Project> {
    await this.requireProjectRole(request.objectId, request.actingUserId, ["OWNER", "EDITOR"])
    // ... validate + write
}
```

Conventions:

- Services take the acting user explicitly (`actingUserId`, or
  `actor: Actor` from `context.actor()` when operators are let through, on
  the request object). Resolvers extract it from `context.principal` and
  throw `UNAUTHENTICATED` when the caller has no application user.
- Reads are checked like writes: `ProjectService.getProjectForActor` refuses
  a non-member, `listProjects` returns only the caller's memberships, and
  `UserService.getUserForActor` / `updateUser` allow only the user
  themselves (an operator may act on any row). Unchecked `get…ByIdOrThrow`
  methods are for callers that already hold an authorized id.
- Missing or insufficient membership throws
  `RpcError("PERMISSION_DENIED", ...)` with the roles that would have been
  accepted. Use `UNAUTHENTICATED` for "we don't know who you are",
  `PERMISSION_DENIED` for "we know who you are and the answer is no".
- Membership lookups go through the owning domain service
  (`projectMembershipService.getMembershipForProjectAndUser`), not ad-hoc
  queries at the call site.
- Because the check lives in the service, every entry point (GraphQL,
  pubsub subscribers, future HTTP endpoints) inherits it.

## Testing

`firebase/functions/test/Graphql/RootFieldAuthorizationTest.ts` requires a
declared rule for every root field, and
`firebase/functions/test/Graphql/CrossUserAccessTest.ts` acts as an ordinary
signed-up user, a guest and an operator against every field that reads
users, accounts, projects or ledgers. Blackbox tests cover both layers in
`firebase/functions/test/Project/AuthorizationTest.ts`:

- anonymous operations are rejected with `UNAUTHENTICATED` before any
  resolver runs, while introspection stays public;
- non-members and read-only members receive `PERMISSION_DENIED`;
  writer roles succeed.

The test harness executes operations with an authenticated-but-userless
principal by default (`testHarnessPrincipal` in `test/Utils/Gql/GqlUtils.ts`),
which the test environment names as an operator so helpers can seed accounts
and users. Act as an ordinary user with `asUser(user)` — always do so when
testing what a caller may reach; pass `null` to execute anonymously when
testing the gate itself.

## Adding authorization to a new domain

1. Decide the resource's membership/ownership model in the Data layer
   (see `project_memberships` for the shape).
2. Add a `requireXyzRole`-style private helper to the domain service and call
   it at the top of every mutating method (and any read that exposes
   restricted data), taking `actingUserId` on the request object.
3. Resolvers only translate `context.principal` into `actingUserId`.
4. Declare a rule for every root field next to the resolvers
   (`export const xyzAuthorization`) and register it in
   `GraphqlResolvers.ts`; `RootFieldAuthorizationTest.ts` fails until you do.
5. Add blackbox tests with `asUser(...)`: anonymous, non-member, insufficient
   role, allowed role, and a second user who must not see the first's rows.
