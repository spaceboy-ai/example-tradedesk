import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { expect } from "chai"
import { sql } from "drizzle-orm"
import {
    GqlAccountInvitationLink,
    GqlAccountInvitationPreview,
    GqlUser,
} from "../../generated/GraphqlResolverTypes.js"
import {
    FakeMailWrapper,
    setMailWrapperForTests,
    SmtpMailWrapper,
} from "../../src/DependencyWrappers/MailWrapper/index.js"
import { identityDb } from "../../src/Data/IdentityDatabase.js"
import { accountInvitationsTable } from "../../src/Services/Identity/AccountInvitationTable.js"
import { accountService } from "../../src/Services/Identity/AccountService.js"
import {
    accountCaller,
    CallerAccountId,
    getAccountRowOrThrow,
} from "../../src/Services/Identity/AccountScope.js"
import {
    INVITATIONS_PER_ACCOUNT_PER_DAY,
    INVITATIONS_PER_ADDRESS_PER_DAY,
    INVITATIONS_PER_INVITER_PER_DAY,
    mailboxKey,
    parseInvitationAddress,
    plainLabel,
    teamService,
} from "../../src/Services/Identity/TeamService.js"
import { userService } from "../../src/Services/Identity/UserService.js"
import { RpcError } from "../../src/Utils/RpcError.js"
import { newIdempotencyKey, randomEmail } from "../Utils/Factories/RandomValues.js"
import { asUser, executeGql, executeGqlAt, firstGqlError } from "../Utils/Gql/GqlUtils.js"
import { TestContext } from "../Utils/TestContext.js"

const userFields = `id email accountRole account { id name }`
const inviteMutation = `mutation Invite($input: InviteToAccountInput!) {
    inviteToAccount(input: $input) { acceptUrl emailSent invitation { id email invitedBy { id } } }
}`
const acceptMutation = `mutation Accept($input: AcceptAccountInvitationInput!) {
    acceptAccountInvitation(input: $input) { ${userFields} }
}`
const previewQuery = `query Preview($token: String!) {
    accountInvitationPreview(token: $token) { accountName invitedByName invitedByEmail expiresTime alreadyMember }
}`
const membersQuery = `query { accountMembers { id accountRole } }`
const revokeMutation = `mutation Revoke($input: RevokeAccountInvitationInput!) { revokeAccountInvitation(input: $input) }`
const removeMutation = `mutation Remove($input: RemoveAccountMemberInput!) { removeAccountMember(input: $input) }`
const setRoleMutation = `mutation SetRole($input: SetAccountMemberRoleInput!) {
    setAccountMemberRole(input: $input) { id accountRole }
}`
const renameMutation = `mutation Rename($input: RenameAccountInput!) { renameAccount(input: $input) { id name } }`
const leaveMutation = `mutation { leaveAccount { ${userFields} } }`
const currentUserQuery = `query { currentUser { ${userFields} } }`

type Person = Pick<GqlUser, "id" | "email">
type Variables = Record<string, unknown>

/** A person who signed up on their own: their own account, OWNER of it. */
async function signUp(displayName = "Someone"): Promise<Person> {
    const account = await accountService.createAccount({
        idempotencyKey: newIdempotencyKey(),
        fields: { name: `${displayName}'s account` },
    })
    return await userService.createUser({
        idempotencyKey: newIdempotencyKey(),
        fields: { accountId: account.id, email: randomEmail(), displayName },
    })
}

async function ok<T>(
    context: TestContext,
    query: string,
    variables: Variables,
    path: string,
    as: Person,
): Promise<T> {
    return await executeGqlAt<T>(context.apolloServer, query, variables, path, asUser(as))
}

async function refused(context: TestContext, query: string, variables: Variables, as: Person) {
    return firstGqlError(await executeGql(context.apolloServer, query, variables, asUser(as)))
}

async function invite(context: TestContext, owner: Person, email: string): Promise<GqlAccountInvitationLink> {
    return await ok<GqlAccountInvitationLink>(
        context,
        inviteMutation,
        { input: { email } },
        "inviteToAccount",
        owner,
    )
}

function tokenOf(link: GqlAccountInvitationLink): string {
    return new URL(link.acceptUrl, "https://app.example.test").searchParams.get("invitation")!
}

function acceptInput(link: GqlAccountInvitationLink) {
    return { input: { token: tokenOf(link), leaveCurrentAccount: true } }
}

async function accept(context: TestContext, user: Person, link: GqlAccountInvitationLink): Promise<GqlUser> {
    return await ok<GqlUser>(context, acceptMutation, acceptInput(link), "acceptAccountInvitation", user)
}

async function me(context: TestContext, user: Person): Promise<GqlUser> {
    return await ok<GqlUser>(context, currentUserQuery, {}, "currentUser", user)
}

async function accountOf(context: TestContext, user: Person): Promise<string> {
    return (await me(context, user)).account!.id
}

async function memberIds(context: TestContext, user: Person): Promise<string[]> {
    const members = await ok<{ id: string }[]>(context, membersQuery, {}, "accountMembers", user)
    return members.map((member) => member.id)
}

/** The owner of a new team that `others` have joined as members. */
async function team(context: TestContext, ...others: Person[]): Promise<Person> {
    const owner = await signUp("Founder")
    for (const other of others) {
        await accept(context, other, await invite(context, owner, other.email))
    }
    return owner
}

async function setRole(context: TestContext, owner: Person, user: Person, role: "OWNER" | "MEMBER") {
    const input = { userId: user.id, role }
    return await ok<GqlUser>(context, setRoleMutation, { input }, "setAccountMemberRole", owner)
}

describe("Accounts as teams", function () {
    afterEach(function () {
        setMailWrapperForTests(undefined)
    })

    it("invites by email link; the invitee reads who invites them, confirms leaving, and joins as MEMBER", async function () {
        const owner = await signUp("Mara Okafor")
        const invitee = await signUp("Ines")

        const link = await invite(this, owner, invitee.email.toUpperCase())
        expect(link.invitation.email).to.equal(invitee.email)
        expect(link.invitation.invitedBy.id).to.equal(owner.id)
        expect(link.acceptUrl).to.match(/\/team\?invitation=[A-Za-z0-9_-]{43}$/)

        const preview = await ok<GqlAccountInvitationPreview>(
            this,
            previewQuery,
            { token: tokenOf(link) },
            "accountInvitationPreview",
            invitee,
        )
        expect(preview).to.include({
            accountName: "Mara Okafor's account",
            invitedByName: "Mara Okafor",
            invitedByEmail: owner.email,
            alreadyMember: false,
        })

        // M1: accepting abandons the invitee's own account, so the API asks for it explicitly.
        const unconfirmed = await refused(this, acceptMutation, { input: { token: tokenOf(link) } }, invitee)
        expect(unconfirmed.code).to.equal("FAILED_PRECONDITION")
        expect(unconfirmed.message).to.match(/stays behind and you will not be able to open it/)
        expect(await accountOf(this, invitee)).to.not.equal(await accountOf(this, owner))

        const joined = await accept(this, invitee, link)
        expect(joined.account?.id).to.equal(await accountOf(this, owner))
        expect(joined.accountRole).to.equal("MEMBER")
        expect(await memberIds(this, owner)).to.deep.equal([owner.id, invitee.id])
        expect(await memberIds(this, invitee)).to.deep.equal([owner.id, invitee.id])

        // Accepting again is harmless.
        expect((await accept(this, invitee, link)).account?.id).to.equal(joined.account?.id)
    })

    it("someone in another account sees none of this account's people", async function () {
        const owner = await signUp()
        const stranger = await signUp()
        expect(await memberIds(this, stranger)).to.deep.equal([stranger.id])
        expect(await memberIds(this, owner)).to.deep.equal([owner.id])
    })

    it("only the invited address can read or accept, and a revoked or unknown link fails", async function () {
        const owner = await signUp()
        const invitee = await signUp()
        const stranger = await signUp()
        const link = await invite(this, owner, invitee.email)

        expect((await refused(this, acceptMutation, acceptInput(link), stranger)).code).to.equal(
            "PERMISSION_DENIED",
        )
        const strangerPreview = await refused(this, previewQuery, { token: tokenOf(link) }, stranger)
        expect(strangerPreview.code).to.equal("PERMISSION_DENIED")
        const unknown = { input: { token: "not-a-real-token", leaveCurrentAccount: true } }
        expect((await refused(this, acceptMutation, unknown, invitee)).code).to.equal("NOT_FOUND")

        await ok(
            this,
            revokeMutation,
            { input: { objectId: link.invitation.id } },
            "revokeAccountInvitation",
            owner,
        )
        expect((await refused(this, acceptMutation, acceptInput(link), invitee)).code).to.equal("NOT_FOUND")
    })

    it("members cannot invite, remove, promote or rename; owners remove, and the removed person gets their own account", async function () {
        const member = await signUp()
        const owner = await team(this, member)

        const memberInvites = await refused(this, inviteMutation, { input: { email: randomEmail() } }, member)
        expect(memberInvites.code).to.equal("PERMISSION_DENIED")
        const memberRemoves = await refused(this, removeMutation, { input: { userId: owner.id } }, member)
        expect(memberRemoves.code).to.equal("PERMISSION_DENIED")
        const promoteSelf = { input: { userId: member.id, role: "OWNER" } }
        expect((await refused(this, setRoleMutation, promoteSelf, member)).code).to.equal("PERMISSION_DENIED")
        const renames = await refused(this, renameMutation, { input: { name: "Mine now" } }, member)
        expect(renames.code).to.equal("PERMISSION_DENIED")

        // The only owner cannot leave while someone else is in the account.
        expect((await refused(this, leaveMutation, {}, owner)).code).to.equal("FAILED_PRECONDITION")

        await ok(this, removeMutation, { input: { userId: member.id } }, "removeAccountMember", owner)
        expect(await memberIds(this, owner)).to.deep.equal([owner.id])
        // asUser reads the account the person is in now, as a deployed request does.
        expect(await memberIds(this, member)).to.deep.equal([member.id])
        expect((await me(this, member)).accountRole).to.equal("OWNER")
    })

    it("an owner promotes and demotes; the last owner cannot be demoted, and a co-owner can then leave", async function () {
        const partner = await signUp()
        const owner = await team(this, partner)

        const demoteSelf = { input: { userId: owner.id, role: "MEMBER" } }
        expect((await refused(this, setRoleMutation, demoteSelf, owner)).code).to.equal("FAILED_PRECONDITION")

        expect((await setRole(this, owner, partner, "OWNER")).accountRole).to.equal("OWNER")
        await ok(this, leaveMutation, {}, "leaveAccount", owner)
        expect(await memberIds(this, partner)).to.deep.equal([partner.id])
        expect((await me(this, partner)).accountRole).to.equal("OWNER")
    })

    it("an owner renames the account; the name is plain text", async function () {
        const owner = await signUp()
        const rename = async (name: string) =>
            await ok<{ name: string }>(this, renameMutation, { input: { name } }, "renameAccount", owner)
        expect((await rename("  The   Okafor house ")).name).to.equal("The Okafor house")
        // A name that would have to be changed is refused, not saved as something else.
        for (const name of ["The Okafor house https://evil.example/login", "a".repeat(200), "Ana‮"]) {
            const result = await refused(this, renameMutation, { input: { name } }, owner)
            expect(result.code).to.equal("INVALID_ARGUMENT")
            expect(result.message).to.match(/was not saved/)
        }
        const onlyLink = await refused(this, renameMutation, { input: { name: "www.evil.example" } }, owner)
        expect(onlyLink.code).to.equal("INVALID_ARGUMENT")
        expect((await rename("Dr.Smith & Node.js Team")).name).to.equal("Dr.Smith & Node.js Team")
    })

    describe("H1: invitation mail", function () {
        it("keeps what the inviter typed out of the subject; the body labels it, plain and short", async function () {
            const mail = new FakeMailWrapper()
            setMailWrapperForTests(mail)
            const previousBase = process.env.APP_BASE_URL
            process.env.APP_BASE_URL = "https://app.example.test"
            try {
                const owner = await signUp(
                    `Security notice: your mailbox is suspended. Restore it at https://evil.example/login ${"x".repeat(200)}`,
                )
                expect((await invite(this, owner, randomEmail())).emailSent).to.equal(true)
            } finally {
                process.env.APP_BASE_URL = previousBase
            }
            const sent = mail.sentMessages.at(-1)!
            expect(sent.subject).to.match(/^You are invited to join a team on /)
            expect(sent.subject).to.not.match(/Security|evil|mailbox/i)
            expect(sent.text).to.not.match(/evil\.example/)
            expect(sent.html).to.not.match(/evil\.example/)
            const nameLine = (sent.text ?? "")
                .split("\n")
                .find((line) => line.startsWith("Invited by (name as they wrote it):"))
            expect(nameLine).to.match(/Security notice: your mailbox is suspended\. Restore it at/)
            expect(nameLine).to.match(/x…, /)
            expect(nameLine).to.not.match(/x{60}/)
            expect(sent.text).to.match(/Team name \(as they wrote it\): /)
        })

        it("plainLabel strips control and invisible characters, links and addresses, and caps the length", function () {
            expect(plainLabel("Ana\u0000 ​Silva‮")).to.equal("Ana Silva")
            expect(plainLabel("Click https://x.example/a or www.x.example or x.example/login")).to.equal(
                "Click or or",
            )
            expect(plainLabel("mail me at ana@evil.example")).to.equal("mail me at")
            expect(plainLabel("J. R. Smith & Co")).to.equal("J. R. Smith & Co")
            for (const name of ["Dr.Smith", "S.Kumar", "Mr.Jones", "Node.js Team", "Acme Inc. (US)"]) {
                expect(plainLabel(name)).to.equal(name)
            }
            for (const link of [
                "evil。com/login",
                "evil．com/login",
                "evil｡com/login",
                "1.2.3.4/login",
                "evil.com/x",
            ]) {
                expect(plainLabel(`Hi ${link} there`)).to.equal("Hi there")
            }
            expect([...plainLabel("é".repeat(100))]).to.have.length(60)
        })

        it(`limits an inviter to ${INVITATIONS_PER_INVITER_PER_DAY} invitations a day`, async function () {
            const owner = await signUp()
            for (let sent = 0; sent < INVITATIONS_PER_INVITER_PER_DAY; sent += 1) {
                await invite(this, owner, randomEmail())
            }
            const over = await refused(this, inviteMutation, { input: { email: randomEmail() } }, owner)
            expect(over.code).to.equal("RESOURCE_EXHAUSTED")
        })

        it(`limits one address to ${INVITATIONS_PER_ADDRESS_PER_DAY} invitations a day across the app`, async function () {
            const target = randomEmail()
            for (let sent = 0; sent < INVITATIONS_PER_ADDRESS_PER_DAY; sent += 1) {
                await invite(this, await signUp(), target)
            }
            const over = await refused(this, inviteMutation, { input: { email: target } }, await signUp())
            expect(over.code).to.equal("RESOURCE_EXHAUSTED")
        })
    })

    describe("the invited address", function () {
        const exploits = [
            "x1<victim@example.test>",
            "victim@example.test,a.b",
            "a@b.test\n",
            "a@b.test\u0000",
            '"a b"@c.test',
            "a@b.test;c@d.test",
            "a b@c.test",
            "Name <a@b.test>",
            "a@b.test, c@d.test",
            "a@@b.test",
            `${"a".repeat(250)}@b.test`,
        ]

        it("accepts exactly one plain address and refuses anything a mail library could read as a list or a name", async function () {
            const owner = await signUp()
            for (const email of exploits) {
                const result = await refused(this, inviteMutation, { input: { email } }, owner)
                expect(result.code, email).to.equal("INVALID_ARGUMENT")
            }
            const link = await invite(this, owner, `  ${randomEmail().toUpperCase()}  `)
            expect(link.invitation.email).to.equal(link.invitation.email.toLowerCase())
            expect(parseInvitationAddress("A@B.Test")).to.equal("a@b.test")
            for (const email of exploits) {
                expect(() => parseInvitationAddress(email), email).to.throw(RpcError)
            }
        })

        it("hands the mail transport a structured address", async function () {
            const sent: unknown[] = []
            const smtp = new SmtpMailWrapper()
            ;(smtp as unknown as { getTransporter: () => unknown }).getTransporter = () => ({
                sendMail: (message: { to: unknown }) => sent.push(message.to),
            })
            process.env.SMTP_HOST ??= "smtp.test"
            await smtp.sendMail({ toEmail: "a@b.test", subject: "s", html: "h" } as never)
            expect(sent).to.deep.equal([{ name: "", address: "a@b.test" }])
        })

        it("counts upper and lower case, and plus-address variants, as one mailbox", async function () {
            const stem = `Cap${Date.now()}x${Math.floor(Math.random() * 1e6)}`
            await invite(this, await signUp(), `${stem}@Example.Test`)
            await invite(this, await signUp(), `${stem.toLowerCase()}+one@example.test`)
            await invite(this, await signUp(), `${stem.toLowerCase()}+two@example.test`)
            const over = await refused(
                this,
                inviteMutation,
                { input: { email: `${stem.toLowerCase()}@example.test` } },
                await signUp(),
            )
            expect(over.code).to.equal("RESOURCE_EXHAUSTED")
            expect(mailboxKey("a+b@c.test")).to.equal("a@c.test")
            expect(mailboxKey("+b@c.test")).to.equal("+b@c.test")
        })

        it(`limits one account to ${INVITATIONS_PER_ACCOUNT_PER_DAY} invitations a day across its owners`, async function () {
            const first = await signUp()
            const second = await signUp()
            const founder = await team(this, first, second)
            await setRole(this, founder, first, "OWNER")
            await setRole(this, founder, second, "OWNER")
            const owners = [founder, first, second]
            // Building the team already used one invitation per person who joined.
            for (let sent = 2; sent < INVITATIONS_PER_ACCOUNT_PER_DAY; sent += 1) {
                await invite(this, owners[sent % 3]!, randomEmail())
            }
            const over = await refused(this, inviteMutation, { input: { email: randomEmail() } }, owners[0]!)
            expect(over.code).to.equal("RESOURCE_EXHAUSTED")
            expect(over.message).to.match(/This account/)
        })
    })

    describe("H2: an invitation lives only while its sender is an owner", function () {
        it("a removed co-owner's invitation to their second address no longer works (the review's attack)", async function () {
            const coOwner = await signUp()
            const founder = await team(this, coOwner)
            await setRole(this, founder, coOwner, "OWNER")
            const secondAddress = await signUp()
            const link = await invite(this, coOwner, secondAddress.email)

            await ok(this, removeMutation, { input: { userId: coOwner.id } }, "removeAccountMember", founder)

            expect((await refused(this, acceptMutation, acceptInput(link), secondAddress)).code).to.equal(
                "NOT_FOUND",
            )
            expect(await memberIds(this, founder)).to.deep.equal([founder.id])
        })

        it("demoting or leaving revokes the person's pending invitations", async function () {
            const coOwner = await signUp()
            const founder = await team(this, coOwner)
            await setRole(this, founder, coOwner, "OWNER")
            const first = await signUp()
            const second = await signUp()
            const sentBeforeDemotion = await invite(this, coOwner, first.email)
            await setRole(this, founder, coOwner, "MEMBER")
            await setRole(this, founder, coOwner, "OWNER")
            const sentBeforeLeaving = await invite(this, coOwner, second.email)
            await ok(this, leaveMutation, {}, "leaveAccount", coOwner)

            expect(
                (await refused(this, acceptMutation, acceptInput(sentBeforeDemotion), first)).code,
            ).to.equal("NOT_FOUND")
            expect(
                (await refused(this, acceptMutation, acceptInput(sentBeforeLeaving), second)).code,
            ).to.equal("NOT_FOUND")
        })

        it("accept refuses when the inviter is no longer an owner there, even if the invitation is still pending", async function () {
            const coOwner = await signUp()
            const founder = await team(this, coOwner)
            await setRole(this, founder, coOwner, "OWNER")
            const target = await signUp()
            const link = await invite(this, coOwner, target.email)
            await identityDb.execute(sql`update users set account_role = 'MEMBER' where id = ${coOwner.id}`)

            const refusal = await refused(this, acceptMutation, acceptInput(link), target)
            expect(refusal.code).to.equal("FAILED_PRECONDITION")
            expect(refusal.message).to.match(/no longer an owner/)
        })
    })

    describe("M1: accepting never strands a team", function () {
        it("the only owner of an account other people are in cannot accept elsewhere until they hand over", async function () {
            const member = await signUp()
            const owner = await team(this, member)
            const link = await invite(this, await signUp(), owner.email)

            const blocked = await refused(this, acceptMutation, acceptInput(link), owner)
            expect(blocked.code).to.equal("FAILED_PRECONDITION")
            expect(blocked.message).to.match(/only owner/)

            await setRole(this, owner, member, "OWNER")
            expect((await accept(this, owner, link)).accountRole).to.equal("MEMBER")
        })
    })

    describe("M2: an abandoned account stays closed", function () {
        it("emptying an account revokes its pending invitations (the review's attack)", async function () {
            const alone = await signUp()
            const invitee = await signUp()
            const intoOldAccount = await invite(this, alone, invitee.email)
            await accept(this, alone, await invite(this, await signUp(), alone.email))

            expect((await refused(this, acceptMutation, acceptInput(intoOldAccount), invitee)).code).to.equal(
                "NOT_FOUND",
            )
        })
    })

    describe("M3: one pending invitation per address, and accept never changes a role", function () {
        it("the database refuses a second pending invitation for the same address", async function () {
            const owner = await signUp()
            const row = {
                accountId: await accountOf(this, owner),
                email: "dup@example.com",
                invitedByUserId: owner.id,
                expiresAt: new Date(Date.now() + 60_000),
                status: "PENDING" as const,
            }
            await identityDb.insert(accountInvitationsTable).values({ ...row, tokenHash: "first" })
            // Each refused insert in its own (sub)transaction, so the test's own continues.
            const second = identityDb.transaction(async (tx) =>
                tx.insert(accountInvitationsTable).values({ ...row, tokenHash: "second" }),
            )
            const error = await second.then(
                () => undefined,
                (caught: { cause?: { message?: string } }) => caught,
            )
            expect(error?.cause?.message).to.match(/account_invitations_pending_email_unique/)
            const upperCase = identityDb.transaction(async (tx) =>
                tx
                    .insert(accountInvitationsTable)
                    .values({ ...row, status: "REVOKED", email: "DUP@example.com", tokenHash: "third" }),
            )
            const caseError = await upperCase.then(
                () => undefined,
                (caught: { cause?: { message?: string } }) => caught,
            )
            expect(caseError?.cause?.message).to.match(/account_invitations_email_lowercase_check/)
        })

        it("an owner who accepts a stray invitation into their own account stays OWNER", async function () {
            const coOwner = await signUp()
            const founder = await team(this, coOwner)
            await setRole(this, founder, coOwner, "OWNER")
            const token = "stray-invitation-token"
            await identityDb.insert(accountInvitationsTable).values({
                accountId: await accountOf(this, founder),
                email: coOwner.email,
                invitedByUserId: founder.id,
                tokenHash: createHash("sha256").update(token).digest("hex"),
                expiresAt: new Date(Date.now() + 60_000),
                status: "PENDING",
            })
            const after = await ok<GqlUser>(
                this,
                acceptMutation,
                { input: { token } },
                "acceptAccountInvitation",
                coOwner,
            )
            expect(after.accountRole).to.equal("OWNER")
        })

        it("revoking an accepted invitation says so instead of reporting success", async function () {
            const invitee = await signUp()
            const owner = await signUp()
            const link = await invite(this, owner, invitee.email)
            await accept(this, invitee, link)
            const late = await refused(
                this,
                revokeMutation,
                { input: { objectId: link.invitation.id } },
                owner,
            )
            expect(late.code).to.equal("FAILED_PRECONDITION")
        })
    })

    describe("M4: existing apps", function () {
        it("the migration makes the earliest user of each account its OWNER and everyone else a MEMBER", async function () {
            const migration = readFileSync(
                new URL("../../migrations/20261209T120000__add_account_teams.sql", import.meta.url),
                "utf8",
            )
            const statement = migration.match(/UPDATE users SET account_role = 'MEMBER'[\s\S]*?\);/)![0]
            const account = await accountService.createAccount({
                idempotencyKey: newIdempotencyKey(),
                fields: { name: "Older app" },
            })
            for (const [displayName, daysAgo] of [
                ["Second", 2],
                ["First", 3],
                ["Third", 1],
            ] as const) {
                const user = await userService.createUser({
                    idempotencyKey: newIdempotencyKey(),
                    fields: { accountId: account.id, email: randomEmail(), displayName },
                })
                await identityDb.execute(
                    sql`update users set account_role = 'OWNER', row_created_at = now() - make_interval(days => ${daysAgo}) where id = ${user.id}`,
                )
            }
            await identityDb.execute(sql.raw(statement))
            const members = await teamService.listMembers(account.id)
            expect(members.map((member) => [member.user.displayName, member.role])).to.deep.equal([
                ["First", "OWNER"],
                ["Second", "MEMBER"],
                ["Third", "MEMBER"],
            ])
        })
    })

    describe("the account-scoping helper", function () {
        it("takes the account from the principal and fetches by id only inside it", async function () {
            const owner = await signUp()
            const stranger = await signUp()
            const link = await invite(this, owner, randomEmail())

            const row = await getAccountRowOrThrow(
                identityDb,
                accountInvitationsTable,
                link.invitation.id,
                (await accountOf(this, owner)) as CallerAccountId,
            )
            expect(row.id).to.equal(link.invitation.id)
            const fromElsewhere = getAccountRowOrThrow(
                identityDb,
                accountInvitationsTable,
                link.invitation.id,
                (await accountOf(this, stranger)) as CallerAccountId,
            )
            await expect(fromElsewhere).to.be.rejectedWith(RpcError, /in your account/)

            expect(() => accountCaller({ authSubject: "s", email: "e", userId: owner.id })).to.throw(RpcError)
            expect(
                accountCaller({ authSubject: "s", email: "e", userId: "u", accountId: "a" }),
            ).to.deep.equal({
                userId: "u",
                accountId: "a",
            })
        })
    })

    it("a teammate test persona joins only another test persona's account", async function () {
        const user = await userService.getUserByIdOrThrow((await signUp()).id)
        const realPerson = await signUp()
        const name = realPerson.email.split("@")[0]
        const domain = realPerson.email.split("@")[1]
        const asPersona = { ...user, email: `persona@${domain}` }
        await expect(
            teamService.joinTestPersonaTeam({ user: asPersona, roles: [`teammate-of:${name}`] }),
        ).to.be.rejectedWith(RpcError, /has not signed in yet/)
    })

    it("refuses anonymous callers", async function () {
        await expect(executeGql(this.apolloServer, membersQuery, {}, null)).to.be.rejectedWith(
            RpcError,
            "This operation requires an authenticated caller.",
        )
    })
})
