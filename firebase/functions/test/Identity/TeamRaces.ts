/**
 * Runs the team changes that used to race (security review of PR #45, M3)
 * on real concurrent connections, and prints how often each rule broke.
 * TeamConcurrencyTest.ts runs it in a child process: the mocha harness runs
 * every test on one connection inside a rolled-back transaction, which
 * cannot show a race. It commits real rows, all in fresh accounts with
 * random addresses, and deletes them before it exits.
 *
 *   DATABASE_URL=... node --import tsx/esm test/Identity/TeamRaces.ts
 */
import { randomUUID } from "node:crypto"
import { and, eq, inArray } from "drizzle-orm"
import { commonPool } from "../../src/Data/CommonPool.js"
import { accountsTable } from "../../src/Data/Identity/Account.js"
import { usersTable } from "../../src/Data/Identity/User.js"
import { identityDb } from "../../src/Data/IdentityDatabase.js"
import { accountInvitationsTable } from "../../src/Services/Identity/AccountInvitationTable.js"
import { accountService } from "../../src/Services/Identity/AccountService.js"
import { teamService } from "../../src/Services/Identity/TeamService.js"
import { userService } from "../../src/Services/Identity/UserService.js"

const ROUNDS = 10
const userIds: string[] = []
const accountIds = new Set<string>()

async function person(name: string) {
    const account = await accountService.createAccount({ idempotencyKey: randomUUID(), fields: { name } })
    const user = await userService.createUser({
        idempotencyKey: randomUUID(),
        fields: { accountId: account.id, email: `race-${randomUUID()}@example.test`, displayName: name },
    })
    userIds.push(user.id)
    accountIds.add(account.id)
    return user
}

async function invite(owner: { id: string }, email: string) {
    const link = await teamService.invite({ actingUserId: owner.id, email })
    return new URL(link.acceptUrl, "https://app.example.test").searchParams.get("invitation")!
}

async function join(owner: { id: string }, user: { id: string; email: string }) {
    const token = await invite(owner, user.email)
    await teamService.accept({ actingUserId: user.id, token, leaveCurrentAccount: true })
}

async function owners(accountId: string): Promise<number> {
    const members = await teamService.listMembers(accountId)
    return members.filter((member) => member.role === "OWNER").length
}

async function accountOf(userId: string): Promise<string> {
    return (await userService.getUserByIdOrThrow(userId)).accountId
}

const scenarios: Record<string, () => Promise<boolean>> = {
    /** Two co-owners leave at once: the member left behind must still have an owner. */
    async twoOwnersLeave() {
        const [first, second, member] = [await person("A"), await person("B"), await person("M")]
        await join(first, second)
        await join(first, member)
        await teamService.setMemberRole({ actingUserId: first.id, userId: second.id, role: "OWNER" })
        const team = await accountOf(first.id)
        await Promise.allSettled([
            teamService.leave({ actingUserId: first.id }),
            teamService.leave({ actingUserId: second.id }),
        ])
        return (await owners(team)) >= 1
    },

    /** Two co-owners demote each other at once: one owner must remain. */
    async ownersDemoteEachOther() {
        const [first, second] = [await person("A"), await person("B")]
        await join(first, second)
        await teamService.setMemberRole({ actingUserId: first.id, userId: second.id, role: "OWNER" })
        const team = await accountOf(first.id)
        await Promise.allSettled([
            teamService.setMemberRole({ actingUserId: first.id, userId: second.id, role: "MEMBER" }),
            teamService.setMemberRole({ actingUserId: second.id, userId: first.id, role: "MEMBER" }),
        ])
        return (await owners(team)) === 1
    },

    /** Revoke races accept: never both reported as done with the invitee inside. */
    async revokeRacesAccept() {
        const [owner, invitee] = [await person("O"), await person("I")]
        const token = await invite(owner, invitee.email)
        const [invitation] = await identityDb
            .select()
            .from(accountInvitationsTable)
            .where(eq(accountInvitationsTable.email, invitee.email))
        const [revoked, accepted] = await Promise.allSettled([
            teamService.revokeInvitation({ actingUserId: owner.id, invitationId: invitation!.id }),
            teamService.accept({ actingUserId: invitee.id, token, leaveCurrentAccount: true }),
        ])
        const inside = (await accountOf(invitee.id)) === (await accountOf(owner.id))
        const bothDone = revoked.status === "fulfilled" && accepted.status === "fulfilled"
        return !bothDone && inside === (accepted.status === "fulfilled")
    },

    /** Two invitations to one address at once: one pending row. */
    async duplicateInvites() {
        const owner = await person("O")
        const email = `race-${randomUUID()}@example.test`
        await Promise.allSettled([invite(owner, email), invite(owner, email)])
        const pending = await identityDb
            .select()
            .from(accountInvitationsTable)
            .where(
                and(eq(accountInvitationsTable.email, email), eq(accountInvitationsTable.status, "PENDING")),
            )
        return pending.length === 1
    },
}

async function cleanUp() {
    if (userIds.length === 0) {
        return
    }
    // Leaving or being removed moves a person into a new account: those too.
    for (const user of await identityDb.select().from(usersTable).where(inArray(usersTable.id, userIds))) {
        accountIds.add(user.accountId)
    }
    const accounts = [...accountIds]
    await identityDb
        .delete(accountInvitationsTable)
        .where(inArray(accountInvitationsTable.accountId, accounts))
    await identityDb.delete(usersTable).where(inArray(usersTable.id, userIds))
    await identityDb.delete(accountsTable).where(inArray(accountsTable.id, accounts))
}

const broken: Record<string, number> = {}
try {
    for (const [name, scenario] of Object.entries(scenarios)) {
        broken[name] = 0
        for (let round = 0; round < ROUNDS; round += 1) {
            if (!(await scenario())) {
                broken[name] += 1
            }
        }
    }
} finally {
    await cleanUp()
    await commonPool().end()
}
console.log(JSON.stringify({ rounds: ROUNDS, broken }))
