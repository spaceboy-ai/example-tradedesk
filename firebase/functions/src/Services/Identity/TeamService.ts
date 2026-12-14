import { createHash, randomBytes } from "node:crypto"
import { and, asc, eq, gt, ne, sql, SQL } from "drizzle-orm"
import { z } from "zod"
import { accountsTable } from "../../Data/Identity/Account.js"
import { User, usersTable } from "../../Data/Identity/User.js"
import { identityDb } from "../../Data/IdentityDatabase.js"
import { AccountInvitation, accountInvitationsTable, AccountRole } from "./AccountInvitationTable.js"
import { DatabaseOrTransaction } from "../../Data/Utils/DrizzleUtils.js"
import { getRowByIdOrThrow } from "../../Data/Utils/index.js"
import { RpcError } from "../../Utils/RpcError.js"
import { appDisplayName } from "../Mail/EmailBrand.js"
import { liveService } from "../Live/LiveService.js"
import { mailService } from "../Mail/MailService.js"
import { accountService } from "./AccountService.js"
import { userService } from "./UserService.js"

/**
 * Accounts as teams (docs/authorization.md, "Shared data: the account is the
 * team"). Every user is in exactly one account (users.account_id); the
 * person who signs up is the OWNER of their own. The rules:
 *
 * - Only an OWNER invites, and an invitation always joins as MEMBER. An
 *   OWNER promotes a member afterwards (setMemberRole).
 * - An invitation is good only while the person who sent it is still an
 *   OWNER of that account: leaving, being removed or being demoted revokes
 *   their pending invitations, and accept checks it again.
 * - Accepting moves the person out of their current account (its data stays
 *   there and they can no longer open it), so the API requires
 *   `leaveCurrentAccount: true`. Someone already in the account keeps their
 *   role.
 * - An account with other people in it always keeps an OWNER. An account
 *   left empty keeps no pending invitations.
 * - Limits per day: 20 invitations per inviter, 40 per account, and 3 per
 *   mailbox across the app (plus-address variants of one mailbox count
 *   together). What the inviter typed (their name, the account name) reaches
 *   the email only as labelled plain text in the body (plainLabel), never
 *   in the subject.
 *
 * Every change runs in one transaction that locks the account rows involved
 * (withAccountsLocked), so concurrent leaves, removals, revokes and accepts
 * see each other. Roles are read by column name: a project refreshed onto
 * this kernel may keep an older Data/Identity/User.ts without accountRole.
 */

const DAY_MS = 24 * 60 * 60 * 1000
const INVITATION_LIFETIME_MS = 14 * DAY_MS
export const INVITATIONS_PER_INVITER_PER_DAY = 20
export const INVITATIONS_PER_ADDRESS_PER_DAY = 3
export const INVITATIONS_PER_ACCOUNT_PER_DAY = 40
export const NAME_MAX_LENGTH = 60
/** Where an invitation link lands: the starter's Team page (web/app/src/Team) accepts it. */
export const ACCOUNT_INVITATION_PATH = "/team"
export const ACCOUNT_INVITATION_PARAM = "invitation"
export const TEAMMATE_ROLE_PREFIX = "teammate-of:"

const accountRoleColumn = sql<AccountRole>`${usersTable}."account_role"`

export interface AccountMember {
    user: User
    role: AccountRole
}

/** A user's place in an account, read inside the locking transaction. */
interface Member {
    id: string
    accountId: string
    email: string
    displayName: string
    role: AccountRole
}

class TeamService {
    /** The people in the account, owners first, then by joining order. */
    async listMembers(accountId: string): Promise<AccountMember[]> {
        return await identityDb
            .select({ user: usersTable, role: accountRoleColumn })
            .from(usersTable)
            .where(eq(usersTable.accountId, accountId))
            .orderBy(
                sql`${accountRoleColumn} = 'OWNER' desc`,
                asc(usersTable.rowCreatedAt),
                asc(usersTable.id),
            )
    }

    /** The user's role in their account. */
    async getRole(userId: string): Promise<AccountRole> {
        return (await readMember(identityDb, userId)).role
    }

    /** Pending, unexpired invitations into the caller's account (owners only). */
    async listInvitations(request: { actingUserId: string }): Promise<AccountInvitation[]> {
        const owner = requireOwner(await readMember(identityDb, request.actingUserId))
        return await identityDb
            .select()
            .from(accountInvitationsTable)
            .where(
                and(
                    eq(accountInvitationsTable.accountId, owner.accountId),
                    eq(accountInvitationsTable.status, "PENDING"),
                    gt(accountInvitationsTable.expiresAt, new Date()),
                ),
            )
            .orderBy(asc(accountInvitationsTable.rowCreatedAt))
    }

    /**
     * Invites an email address into the caller's account as a MEMBER (owners
     * only) and emails the link (best effort: the returned link works either
     * way). Inviting the same address again replaces its pending invitation.
     */
    async invite(request: { actingUserId: string; email: string }): Promise<InvitationLink> {
        const email = parseInvitationAddress(request.email)
        const token = randomBytes(32).toString("base64url")
        const { invitation, inviter } = await this.withAccountsLocked(
            request.actingUserId,
            [],
            async (tx, me) => {
                requireOwner(me)
                const [alreadyIn] = await tx
                    .select({ id: usersTable.id })
                    .from(usersTable)
                    .where(and(eq(usersTable.accountId, me.accountId), eq(usersTable.email, email)))
                if (alreadyIn !== undefined) {
                    throw new RpcError("ALREADY_EXISTS", `${email} is already in this account.`)
                }
                // Other accounts may invite the same address at the same moment:
                // serialize on it so the per-address limit holds.
                await tx.execute(
                    sql`select pg_advisory_xact_lock(hashtext(${`account-invitation:${mailboxKey(email)}`}))`,
                )
                await assertUnderInvitationLimits(tx, me, email)
                await tx
                    .update(accountInvitationsTable)
                    .set({ status: "REVOKED", rowUpdatedAt: new Date() })
                    .where(
                        and(
                            eq(accountInvitationsTable.accountId, me.accountId),
                            eq(accountInvitationsTable.email, email),
                            eq(accountInvitationsTable.status, "PENDING"),
                        ),
                    )
                const [created] = await tx
                    .insert(accountInvitationsTable)
                    .values({
                        accountId: me.accountId,
                        email,
                        invitedByUserId: me.id,
                        tokenHash: hashToken(token),
                        expiresAt: new Date(Date.now() + INVITATION_LIFETIME_MS),
                        status: "PENDING",
                    })
                    .returning()
                return { invitation: created!, inviter: me }
            },
        )
        const account = await accountService.getAccountByIdOrThrow(inviter.accountId)
        const acceptUrl = invitationUrl(token)
        // A relative link (no APP_BASE_URL: local runs, tests) cannot go in an email.
        const emailSent =
            /^https?:\/\//.test(acceptUrl) &&
            (await mailService.sendTemplatedMail({
                toEmail: email,
                templateKey: "accountInvitation",
                variables: invitationMailVariables({ inviter, accountName: account.name, acceptUrl }),
            }))
        return { invitation, acceptUrl, emailSent }
    }

    /**
     * What accepting would do, for the signed-in invitee to read first: who
     * invited them, into which account, and whether they are already in it.
     */
    async previewInvitation(request: { actingUserId: string; token: string }): Promise<InvitationPreview> {
        const user = await userService.getUserByIdOrThrow(request.actingUserId)
        const invitation = await findInvitationFor(user, request.token)
        const inviter = await userService.getUserByIdOrThrow(invitation.invitedByUserId)
        const account = await accountService.getAccountByIdOrThrow(invitation.accountId)
        return {
            accountName: plainLabel(account.name) || "an unnamed account",
            invitedByName: plainLabel(inviter.displayName) || inviter.email,
            invitedByEmail: inviter.email,
            expiresAt: invitation.expiresAt,
            alreadyMember: user.accountId === invitation.accountId,
        }
    }

    /**
     * Accepts an invitation for the signed-in user, whose email must be the
     * invited address. Moving out of another account needs
     * `leaveCurrentAccount: true`. Accepting twice is harmless.
     */
    async accept(request: {
        actingUserId: string
        token: string
        leaveCurrentAccount?: boolean | null
    }): Promise<User> {
        const user = await userService.getUserByIdOrThrow(request.actingUserId)
        const invitation = await findInvitationFor(user, request.token)
        if (invitation.status === "ACCEPTED") {
            return user
        }
        await this.withAccountsLocked(user.id, [invitation.accountId], async (tx, me) => {
            const inviter = await readMember(tx, invitation.invitedByUserId).catch(() => undefined)
            if (inviter?.accountId !== invitation.accountId || inviter.role !== "OWNER") {
                throw new RpcError(
                    "FAILED_PRECONDITION",
                    "The person who invited you is no longer an owner of that account. Ask an owner for a new invitation.",
                )
            }
            const moving = me.accountId !== invitation.accountId
            if (moving) {
                if (request.leaveCurrentAccount !== true) {
                    throw new RpcError(
                        "FAILED_PRECONDITION",
                        "Accepting moves you out of your current account: what you made there stays behind and you will not be able to open it. Pass leaveCurrentAccount: true to accept.",
                    )
                }
                await assertCanLeave(tx, me)
            }
            const [claimed] = await tx
                .update(accountInvitationsTable)
                .set({ status: "ACCEPTED", acceptedByUserId: me.id, rowUpdatedAt: new Date() })
                .where(
                    and(
                        eq(accountInvitationsTable.id, invitation.id),
                        eq(accountInvitationsTable.status, "PENDING"),
                        gt(accountInvitationsTable.expiresAt, new Date()),
                    ),
                )
                .returning({ id: accountInvitationsTable.id })
            if (claimed === undefined) {
                throw new RpcError(
                    "FAILED_PRECONDITION",
                    "This invitation is no longer valid. Ask for a new one.",
                )
            }
            // Someone already in the account keeps their role.
            if (moving) {
                await beforeLeaving(tx, me)
                await setAccount(tx, me.id, invitation.accountId, "MEMBER")
            }
        })
        // Live updates: their streams follow the old account's topics; close
        // them so the pages ask again as a member of the new one.
        await liveService.disconnectUser(user.id)
        return await userService.getUserByIdOrThrow(user.id)
    }

    /** Revokes a pending invitation (an owner of its account). */
    async revokeInvitation(request: { actingUserId: string; invitationId: string }): Promise<void> {
        await this.withAccountsLocked(request.actingUserId, [], async (tx, me) => {
            requireOwner(me)
            const invitation = await getRowByIdOrThrow(tx, accountInvitationsTable, request.invitationId)
            if (invitation.accountId !== me.accountId) {
                throw new RpcError("PERMISSION_DENIED", "That invitation is not into your account.")
            }
            if (invitation.status === "ACCEPTED") {
                throw new RpcError(
                    "FAILED_PRECONDITION",
                    "That invitation has already been accepted. Remove the person instead.",
                )
            }
            await tx
                .update(accountInvitationsTable)
                .set({ status: "REVOKED", rowUpdatedAt: new Date() })
                .where(
                    and(
                        eq(accountInvitationsTable.id, invitation.id),
                        eq(accountInvitationsTable.status, "PENDING"),
                    ),
                )
        })
    }

    /**
     * Removes someone from the caller's account (owners only; not yourself:
     * leave instead). The removed person gets a fresh account of their own,
     * and their pending invitations are revoked.
     */
    async removeMember(request: { actingUserId: string; userId: string }): Promise<void> {
        await this.withAccountsLocked(request.actingUserId, [], async (tx, me) => {
            requireOwner(me)
            if (request.userId === me.id) {
                throw new RpcError(
                    "FAILED_PRECONDITION",
                    "You cannot remove yourself; leave the account instead.",
                )
            }
            const member = await readMember(tx, request.userId)
            if (member.accountId !== me.accountId) {
                throw new RpcError("PERMISSION_DENIED", "That person is not in your account.")
            }
            await beforeLeaving(tx, member)
            await moveToOwnAccount(tx, member)
        })
        await liveService.disconnectUser(request.userId)
    }

    /** The caller leaves their account for a fresh one of their own. Alone in it: nothing happens. */
    async leave(request: { actingUserId: string }): Promise<User> {
        await this.withAccountsLocked(request.actingUserId, [], async (tx, me) => {
            if ((await countMembers(tx, me.accountId)) <= 1) {
                return
            }
            await assertCanLeave(tx, me)
            await beforeLeaving(tx, me)
            await moveToOwnAccount(tx, me)
        })
        await liveService.disconnectUser(request.actingUserId)
        return await userService.getUserByIdOrThrow(request.actingUserId)
    }

    /**
     * Makes someone in the caller's account an OWNER or a MEMBER (owners
     * only). The last owner cannot be made a member; losing ownership
     * revokes the person's pending invitations.
     */
    async setMemberRole(request: { actingUserId: string; userId: string; role: AccountRole }): Promise<User> {
        await this.withAccountsLocked(request.actingUserId, [], async (tx, me) => {
            requireOwner(me)
            const member = await readMember(tx, request.userId)
            if (member.accountId !== me.accountId) {
                throw new RpcError("PERMISSION_DENIED", "That person is not in your account.")
            }
            if (member.role === request.role) {
                return
            }
            if (request.role === "MEMBER") {
                if ((await countMembers(tx, me.accountId, "OWNER")) <= 1) {
                    throw new RpcError(
                        "FAILED_PRECONDITION",
                        "An account needs an owner. Make someone else an owner first.",
                    )
                }
                await revokeInvitationsFrom(tx, member)
            }
            await setAccount(tx, member.id, member.accountId, request.role)
        })
        await liveService.disconnectUser(request.userId)
        return await userService.getUserByIdOrThrow(request.userId)
    }

    /** Renames the caller's account (owners only). The name appears in invitation emails. */
    async renameAccount(request: { actingUserId: string; name: string }): Promise<void> {
        const name = plainLabel(request.name)
        if (name === "" || name !== request.name.normalize("NFKC").trim().replace(/\s+/gu, " ")) {
            throw new RpcError(
                "INVALID_ARGUMENT",
                `That name was not saved: use a plain name with no links, web or email addresses, control characters, and at most ${NAME_MAX_LENGTH} characters.` +
                    (name === "" ? "" : ` (Without those it would read "${name}".)`),
            )
        }
        await this.withAccountsLocked(request.actingUserId, [], async (tx, me) => {
            requireOwner(me)
            await tx
                .update(accountsTable)
                .set({ name, rowUpdatedAt: new Date() })
                .where(eq(accountsTable.id, me.accountId))
        })
    }

    /**
     * Test personas only (docs/auth.md, "Test sessions"): a persona whose
     * roles include `teammate-of:<persona>` joins that persona's account as a
     * MEMBER, so `spaceboy app verify` can check shared data. The other
     * persona must have signed in first (put its step earlier).
     */
    async joinTestPersonaTeam(request: { user: User; roles: string[] }): Promise<void> {
        const role = request.roles.find((entry) => entry.startsWith(TEAMMATE_ROLE_PREFIX))
        if (role === undefined) {
            return
        }
        const otherPersona = role.slice(TEAMMATE_ROLE_PREFIX.length)
        const domain = request.user.email.split("@")[1]
        const other = await userService.getUserByEmail(`${otherPersona}@${domain}`)
        if (other === undefined || (other as { isTestPersona?: boolean }).isTestPersona !== true) {
            throw new RpcError(
                "FAILED_PRECONDITION",
                `Test persona ${otherPersona} has not signed in yet; run a step as ${otherPersona} first.`,
            )
        }
        await this.withAccountsLocked(request.user.id, [other.accountId], async (tx, me) => {
            if (me.accountId === other.accountId) {
                return
            }
            await assertCanLeave(tx, me)
            await beforeLeaving(tx, me)
            await setAccount(tx, me.id, other.accountId, "MEMBER")
        })
    }

    /**
     * Runs `work` in one transaction that holds the row locks of the acting
     * user's account and `otherAccountIds` (taken in id order, so two calls
     * never deadlock). `me` is read after locking; if the acting user moved
     * in between, the call fails with ABORTED and can be retried.
     */
    private async withAccountsLocked<T>(
        actingUserId: string,
        otherAccountIds: string[],
        work: (tx: DatabaseOrTransaction, me: Member) => Promise<T>,
    ): Promise<T> {
        const before = await readMember(identityDb, actingUserId)
        return await identityDb.transaction(async (tx) => {
            for (const accountId of [...new Set([before.accountId, ...otherAccountIds])].sort()) {
                await tx.execute(sql`select id from ${accountsTable} where id = ${accountId} for update`)
            }
            const me = await readMember(tx, actingUserId)
            if (me.accountId !== before.accountId) {
                throw new RpcError("ABORTED", "Your account changed while this ran. Try again.")
            }
            return await work(tx, me)
        })
    }
}

async function readMember(db: DatabaseOrTransaction, userId: string): Promise<Member> {
    const [row] = await db
        .select({
            id: usersTable.id,
            accountId: usersTable.accountId,
            email: usersTable.email,
            displayName: usersTable.displayName,
            role: accountRoleColumn,
        })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
    if (row === undefined) {
        throw new RpcError("NOT_FOUND", `There is no user ${userId}.`)
    }
    return row
}

function requireOwner(member: Member): Member {
    if (member.role !== "OWNER") {
        throw new RpcError("PERMISSION_DENIED", "Only an owner of this account can manage its people.")
    }
    return member
}

async function countMembers(
    db: DatabaseOrTransaction,
    accountId: string,
    role?: AccountRole,
): Promise<number> {
    const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(usersTable)
        .where(
            and(eq(usersTable.accountId, accountId), role ? sql`${accountRoleColumn} = ${role}` : undefined),
        )
    return row?.count ?? 0
}

/** The last owner of an account that still has other people in it cannot leave it. */
async function assertCanLeave(db: DatabaseOrTransaction, member: Member): Promise<void> {
    if (member.role !== "OWNER") {
        return
    }
    const people = await countMembers(db, member.accountId)
    const owners = await countMembers(db, member.accountId, "OWNER")
    if (people > 1 && owners <= 1) {
        throw new RpcError(
            "FAILED_PRECONDITION",
            "You are the only owner of an account other people are in. Make someone else an owner first.",
        )
    }
}

/** Before `member` leaves their account: revoke what they sent; an account left empty keeps no pending invitations. */
async function beforeLeaving(db: DatabaseOrTransaction, member: Member): Promise<void> {
    await revokeInvitationsFrom(db, member)
    const [stays] = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(and(eq(usersTable.accountId, member.accountId), ne(usersTable.id, member.id)))
        .limit(1)
    if (stays === undefined) {
        await revokePending(db, eq(accountInvitationsTable.accountId, member.accountId))
    }
}

async function revokeInvitationsFrom(db: DatabaseOrTransaction, member: Member): Promise<void> {
    await revokePending(
        db,
        and(
            eq(accountInvitationsTable.accountId, member.accountId),
            eq(accountInvitationsTable.invitedByUserId, member.id),
        )!,
    )
}

async function revokePending(db: DatabaseOrTransaction, condition: SQL): Promise<void> {
    await db
        .update(accountInvitationsTable)
        .set({ status: "REVOKED", rowUpdatedAt: new Date() })
        .where(and(condition, eq(accountInvitationsTable.status, "PENDING")))
}

async function setAccount(db: DatabaseOrTransaction, userId: string, accountId: string, role: AccountRole) {
    await db.execute(
        sql`update ${usersTable} set "account_id" = ${accountId}, "account_role" = ${role}, "row_updated_at" = now() where ${usersTable.id} = ${userId}`,
    )
}

async function moveToOwnAccount(db: DatabaseOrTransaction, member: Member): Promise<void> {
    const [account] = await db.insert(accountsTable).values({ name: member.displayName }).returning()
    await setAccount(db, member.id, account!.id, "OWNER")
}

async function assertUnderInvitationLimits(db: DatabaseOrTransaction, inviter: Member, email: string) {
    const since = new Date(Date.now() - DAY_MS)
    const countSince = async (condition: SQL) => {
        const [row] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(accountInvitationsTable)
            .where(and(condition, gt(accountInvitationsTable.rowCreatedAt, since)))
        return row?.count ?? 0
    }
    if (
        (await countSince(eq(accountInvitationsTable.invitedByUserId, inviter.id))) >=
        INVITATIONS_PER_INVITER_PER_DAY
    ) {
        throw new RpcError(
            "RESOURCE_EXHAUSTED",
            `You can send ${INVITATIONS_PER_INVITER_PER_DAY} invitations a day. Try again tomorrow.`,
        )
    }
    if (
        (await countSince(eq(accountInvitationsTable.accountId, inviter.accountId))) >=
        INVITATIONS_PER_ACCOUNT_PER_DAY
    ) {
        throw new RpcError(
            "RESOURCE_EXHAUSTED",
            `This account can send ${INVITATIONS_PER_ACCOUNT_PER_DAY} invitations a day. Try again tomorrow.`,
        )
    }
    const mailbox = sql`regexp_replace(${accountInvitationsTable.email}, '^([^+@]+)\\+[^@]*@', '\\1@')`
    if ((await countSince(sql`${mailbox} = ${mailboxKey(email)}`)) >= INVITATIONS_PER_ADDRESS_PER_DAY) {
        throw new RpcError(
            "RESOURCE_EXHAUSTED",
            `${email} has had ${INVITATIONS_PER_ADDRESS_PER_DAY} invitations today. Try again tomorrow.`,
        )
    }
}

const MAX_ADDRESS_LENGTH = 254
/** The kernel's sign-in address check (CloudFunctions/Auth.ts, User.ts), unchanged. */
const signInAddressSchema = z.string().email()

/**
 * The one address an invitation goes to: a plain addr-spec only, checked
 * with the same validator as sign-in. Anything a mail library could read as
 * a list or a named address (display name, angle brackets, commas,
 * semicolons, quotes, whitespace or control characters) is refused, not
 * cleaned. Returned lowercase, as stored and counted.
 */
export function parseInvitationAddress(raw: string): string {
    const typed = raw.replace(/^ +| +$/g, "")
    const refuse = (): never => {
        throw new RpcError("INVALID_ARGUMENT", "Give one plain email address, like name@example.com.")
    }
    if (typed.length === 0 || typed.length > MAX_ADDRESS_LENGTH) {
        return refuse()
    }
    if (/[^\x21-\x7e]/.test(typed) || /[<>(),;:"\\[\]]/.test(typed)) {
        return refuse()
    }
    const email = typed.toLowerCase()
    const [local = ""] = email.split("@")
    if (!signInAddressSchema.safeParse(email).success || local.length > 64) {
        return refuse()
    }
    return email
}

/** One mailbox for the per-address cap: `+tag` removed from the local part (counting only; delivery keeps what was typed). */
export function mailboxKey(email: string): string {
    return email.replace(/^([^+@]+)\+[^@]*@/, "$1@")
}

/** The invitation the token names, if this signed-in user may see or accept it. */
async function findInvitationFor(user: User, token: string): Promise<AccountInvitation> {
    const [invitation] = await identityDb
        .select()
        .from(accountInvitationsTable)
        .where(eq(accountInvitationsTable.tokenHash, hashToken(token.trim())))
    if (invitation === undefined || invitation.status === "REVOKED") {
        throw new RpcError("NOT_FOUND", "This invitation link is not valid. Ask for a new one.")
    }
    if (invitation.email !== user.email.toLowerCase()) {
        throw new RpcError(
            "PERMISSION_DENIED",
            `This invitation is for ${invitation.email}. Sign in with that address to accept it.`,
        )
    }
    if (invitation.status === "ACCEPTED") {
        if (invitation.acceptedByUserId === user.id && user.accountId === invitation.accountId) {
            return invitation
        }
        throw new RpcError("FAILED_PRECONDITION", "This invitation has already been used.")
    }
    if (invitation.expiresAt.getTime() <= Date.now()) {
        throw new RpcError("FAILED_PRECONDITION", "This invitation has expired. Ask for a new one.")
    }
    return invitation
}

/**
 * Text a person typed (a display name, an account name) made safe to show
 * to someone else: no control or invisible characters, no links, web or
 * email addresses, at most `maxLength` characters. Empty when nothing plain
 * is left.
 */
export function plainLabel(text: string, maxLength = NAME_MAX_LENGTH): string {
    const plain = text
        .normalize("NFKC")
        // NFKC turns the fullwidth dot into ".", not the ideographic ones.
        .replace(/[\u3002\uff0e\uff61]/gu, ".")
        .replace(/[\p{Cf}\p{Co}\p{Cn}]/gu, "")
        .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
        .split(/\s+/u)
        .filter((token) => token !== "" && !looksLikeLinkOrHost(token))
        .join(" ")
        .trim()
    const characters = [...plain]
    return characters.length <= maxLength
        ? plain
        : `${characters
              .slice(0, maxLength - 1)
              .join("")
              .trimEnd()}…`
}

/**
 * A scheme, `www.`, an email address, a registrable-looking domain followed
 * by `/`, or an IP address with a path. Dots inside ordinary names
 * ("Dr.Smith", "Node.js Team") are not links.
 */
function looksLikeLinkOrHost(token: string): boolean {
    return (
        /[a-z][a-z0-9+.-]*:\/\//iu.test(token) ||
        /www\./iu.test(token) ||
        /@[^\s@]*[\p{L}\p{N}-]\.\p{L}{2,}/u.test(token) ||
        /[\p{L}\p{N}_-]\.\p{L}{2,}[:\d]*\//u.test(token) ||
        /\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\//u.test(token)
    )
}

export function invitationMailVariables(request: {
    inviter: { email: string; displayName: string }
    accountName: string
    acceptUrl: string
}): Record<string, string> {
    return {
        inviterName: plainLabel(request.inviter.displayName) || "(no name given)",
        inviterEmail: request.inviter.email,
        accountName: plainLabel(request.accountName) || "(no name given)",
        siteName: appDisplayName(),
        acceptUrl: request.acceptUrl,
    }
}

function hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex")
}

function invitationUrl(token: string): string {
    const base = (process.env.APP_BASE_URL ?? "").replace(/\/$/, "")
    return `${base}${ACCOUNT_INVITATION_PATH}?${ACCOUNT_INVITATION_PARAM}=${token}`
}

export const teamService = new TeamService()

export interface InvitationLink {
    invitation: AccountInvitation
    /** The link to send; absolute when APP_BASE_URL is set. Returned once: only its hash is stored. */
    acceptUrl: string
    /** False when mail is not configured (or the address is a test persona's): pass the link on yourself. */
    emailSent: boolean
}

export interface InvitationPreview {
    accountName: string
    invitedByName: string
    invitedByEmail: string
    expiresAt: Date
    alreadyMember: boolean
}
