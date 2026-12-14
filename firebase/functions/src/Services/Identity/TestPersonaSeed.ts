import type { User } from "../../Data/Identity/User.js"

/**
 * YOUR APP'S test-persona seed: what a test persona is allowed to be in this
 * app. This file is app code; edit it.
 *
 * A test persona is a platform-minted TEST session on a DEVELOPMENT app
 * (`spaceboy app signin --persona <name>`, `spaceboy app verify`), declared
 * with its roles in the project's `spaceboy.verify.json`:
 *
 *     { "personas": { "manager": { "displayName": "Test Manager", "roles": ["manager"] } } }
 *
 * The kernel gives each persona its own app user (email
 * `<persona>@<deploy-slug>.dev.spaceboy.test`) and its own account, then
 * calls this hook once per process with the persona's roles. Make the user a
 * member of whatever those roles mean in your domain, idempotently (it runs
 * again after each deploy), for example:
 *
 *     if (signIn.roles.includes("manager")) {
 *         await teamService.ensureMember({ teamId: DEMO_TEAM_ID, userId: signIn.user.id, role: "MANAGER" })
 *     }
 *
 * Never run here: anything that sends email, charges money or touches a
 * real person's rows. The hook only ever runs on development (production
 * refuses test sessions before this point).
 *
 * The kernel itself understands one role: "operator" makes the persona an
 * operator (docs/authorization.md) for its test sessions, with no
 * OPERATOR_EMAILS change.
 */
export async function seedTestPersona(_signIn: {
    persona: string
    roles: string[]
    user: User
}): Promise<void> {
    // Nothing to seed in the starter: personas start as ordinary signed-in
    // users with their own account.
}

/**
 * YOUR APP'S persona reset, for `spaceboy app personas reset`: delete what
 * the persona created or was given in your domain (memberships the seed
 * added, rows it owns). The kernel then deletes the persona's user and its
 * personal account. Development test sessions only.
 */
export async function resetTestPersona(_signIn: {
    persona: string
    roles: string[]
    user: User
}): Promise<void> {
    // Nothing to remove in the starter.
}
