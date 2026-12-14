import crypto from "node:crypto"
import { expect } from "chai"
import { eq } from "drizzle-orm"
import { authEmailCodesTable } from "../../src/Data/Identity/AuthEmailCode.js"
import { authIdentitiesTable } from "../../src/Data/Identity/AuthIdentity.js"
import { identityDb } from "../../src/Data/IdentityDatabase.js"
import { FakeMailWrapper, setMailWrapperForTests } from "../../src/DependencyWrappers/MailWrapper/index.js"
import { builtinAuthService } from "../../src/Services/Identity/BuiltinAuth/BuiltinAuthService.js"
import { setLiveAuthConfigFetcherForTests } from "../../src/Services/Identity/BuiltinAuth/LiveAuthConfig.js"
import { randomEmail } from "../Utils/Factories/RandomValues.js"

const SITE_URL = "https://app.example.test"
const ATTACKER_PASSWORD = "attacker-chosen-password"

function codeFromEmail(mail: FakeMailWrapper, email: string): string {
    const match = mail.lastMessageTo(email)!.html.match(/>(\d{6})</)
    return match![1]
}

function linkTokenFromEmail(mail: FakeMailWrapper, email: string): string {
    const match = mail.lastMessageTo(email)!.html.match(/confirm\?token=([A-Za-z0-9_-]+)/)
    return match![1]
}

/** A hash in the format the service wrote before the fix. */
function legacyHash(password: string): string {
    const salt = crypto.randomBytes(16)
    const hash = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 })
    return ["scrypt", "16384", "8", "1", salt.toString("base64"), hash.toString("base64")].join("$")
}

/**
 * The account takeover: POST /signup with the address of an existing identity
 * used to write the caller's password onto it, and POST /token then signed
 * the caller in as that user. Nobody's password may become usable without
 * the mailbox owner confirming THAT sign-up, and a deploy that does not offer
 * passwords must refuse them outright.
 */
describe("BuiltinAuth password takeover", function () {
    let mail: FakeMailWrapper
    const originalJwtSecret = process.env.AUTH_JWT_SECRET
    const originalMethods = process.env.AUTH_METHODS

    beforeEach(function () {
        process.env.AUTH_JWT_SECRET = "aa".repeat(32)
        process.env.AUTH_METHODS = "email-code,password"
        mail = new FakeMailWrapper()
        setMailWrapperForTests(mail)
    })

    afterEach(function () {
        process.env.AUTH_JWT_SECRET = originalJwtSecret
        if (originalMethods === undefined) delete process.env.AUTH_METHODS
        else process.env.AUTH_METHODS = originalMethods
        setMailWrapperForTests(undefined)
        setLiveAuthConfigFetcherForTests(undefined)
        delete process.env.AUTH_EMAIL_CONFIG_SECRET
        delete process.env.GCP_PROJECT_ID
    })

    /** An identity created the way every user of an email-code deploy is. */
    async function codeUser(): Promise<{ email: string; authSubject: string }> {
        const email = randomEmail()
        await builtinAuthService.sendSignInCode(email, SITE_URL)
        await builtinAuthService.verifyEmailCode({
            email,
            code: codeFromEmail(mail, email),
            purposes: ["SIGN_IN"],
        })
        return { email, authSubject: (await identityByEmail(email)).id }
    }

    /** Backdates the address's code rows: one email per minute per address. */
    async function pastTheSendThrottle(email: string): Promise<void> {
        await identityDb
            .update(authEmailCodesTable)
            .set({ rowCreatedAt: new Date(Date.now() - 2 * 60 * 1000) })
            .where(eq(authEmailCodesTable.email, email))
    }

    async function identityByEmail(email: string) {
        const [identity] = await identityDb
            .select()
            .from(authIdentitiesTable)
            .where(eq(authIdentitiesTable.email, email))
        return identity
    }

    describe("sign-up against an existing identity", function () {
        it("writes nothing onto a code-created identity and yields no usable password", async function () {
            const victim = await codeUser()
            const mailsBefore = mail.sentMessages.length

            await expect(
                builtinAuthService.signUpWithPassword({
                    email: victim.email,
                    password: ATTACKER_PASSWORD,
                    siteUrl: SITE_URL,
                }),
            ).to.be.rejectedWith("already exists")

            expect((await identityByEmail(victim.email)).passwordHash).to.equal(null)
            expect(mail.sentMessages.length).to.equal(mailsBefore)
            await expect(
                builtinAuthService.signInWithPassword({ email: victim.email, password: ATTACKER_PASSWORD }),
            ).to.be.rejectedWith("Invalid email or password")
        })

        it("is the same for a differently-cased address", async function () {
            const victim = await codeUser()
            await expect(
                builtinAuthService.signUpWithPassword({
                    email: ` ${victim.email.toUpperCase()} `,
                    password: ATTACKER_PASSWORD,
                    siteUrl: SITE_URL,
                }),
            ).to.be.rejected
            expect((await identityByEmail(victim.email)).passwordHash).to.equal(null)
        })
    })

    describe("a password planted before its owner ever signed in", function () {
        it("is dropped when the owner first proves the mailbox by code", async function () {
            const email = randomEmail()
            await builtinAuthService.signUpWithPassword({
                email,
                password: ATTACKER_PASSWORD,
                siteUrl: SITE_URL,
            })
            await expect(
                builtinAuthService.signInWithPassword({ email, password: ATTACKER_PASSWORD }),
            ).to.be.rejectedWith("Email not confirmed")

            // The owner arrives later and signs in with an emailed code.
            await pastTheSendThrottle(email)
            await builtinAuthService.sendSignInCode(email, SITE_URL)
            await builtinAuthService.verifyEmailCode({
                email,
                code: codeFromEmail(mail, email),
                purposes: ["SIGN_IN"],
            })

            expect((await identityByEmail(email)).passwordHash).to.equal(null)
            await expect(
                builtinAuthService.signInWithPassword({ email, password: ATTACKER_PASSWORD }),
            ).to.be.rejectedWith("Invalid email or password")
        })

        it("is dropped when the owner first proves the mailbox by a sign-in link", async function () {
            const email = randomEmail()
            await builtinAuthService.signUpWithPassword({
                email,
                password: ATTACKER_PASSWORD,
                siteUrl: SITE_URL,
            })
            await pastTheSendThrottle(email)
            await builtinAuthService.sendSignInCode(email, SITE_URL)
            await builtinAuthService.consumeLinkToken(linkTokenFromEmail(mail, email))
            expect((await identityByEmail(email)).passwordHash).to.equal(null)
        })

        it("is dropped when a provider first proves the mailbox", async function () {
            const email = randomEmail()
            await builtinAuthService.signUpWithPassword({
                email,
                password: ATTACKER_PASSWORD,
                siteUrl: SITE_URL,
            })
            await builtinAuthService.signInWithOAuthProfile({
                provider: "google",
                subject: `google-${email}`,
                email,
                emailVerified: true,
                displayName: "Owner",
            })
            expect((await identityByEmail(email)).passwordHash).to.equal(null)
        })

        it("still becomes usable through its own sign-up confirmation", async function () {
            const email = randomEmail()
            await builtinAuthService.signUpWithPassword({
                email,
                password: "the-owners-password",
                siteUrl: SITE_URL,
            })
            await builtinAuthService.consumeLinkToken(linkTokenFromEmail(mail, email))
            const result = await builtinAuthService.signInWithPassword({
                email,
                password: "the-owners-password",
            })
            expect(result.kind).to.equal("session")
        })
    })

    describe("password hashes written before the fix", function () {
        it("are not honoured, whoever wrote them", async function () {
            const victim = await codeUser()
            await identityDb
                .update(authIdentitiesTable)
                .set({ passwordHash: legacyHash(ATTACKER_PASSWORD) })
                .where(eq(authIdentitiesTable.id, victim.authSubject))

            // Refused even when typed correctly; the owner is pointed at recovery.
            await expect(
                builtinAuthService.signInWithPassword({ email: victim.email, password: ATTACKER_PASSWORD }),
            ).to.be.rejectedWith("needs to be reset")
            await expect(
                builtinAuthService.signInWithPassword({ email: victim.email, password: "a-wrong-guess-1" }),
            ).to.be.rejectedWith("Invalid email or password")
        })

        it("are replaced by the password the signed-in owner sets", async function () {
            const owner = await codeUser()
            await identityDb
                .update(authIdentitiesTable)
                .set({ passwordHash: legacyHash(ATTACKER_PASSWORD) })
                .where(eq(authIdentitiesTable.id, owner.authSubject))

            await builtinAuthService.updatePassword(owner.authSubject, "the-owners-password")

            const result = await builtinAuthService.signInWithPassword({
                email: owner.email,
                password: "the-owners-password",
            })
            expect(result.kind).to.equal("session")
            await expect(
                builtinAuthService.signInWithPassword({ email: owner.email, password: ATTACKER_PASSWORD }),
            ).to.be.rejectedWith("Invalid email or password")
        })
    })

    describe("setting a password while signed in", function () {
        it("never marks an unverified email verified", async function () {
            const email = randomEmail()
            const [identity] = await identityDb.insert(authIdentitiesTable).values({ email }).returning()
            await expect(
                builtinAuthService.updatePassword(identity.id, "some-long-password"),
            ).to.be.rejectedWith("Confirm your email")
            expect((await identityByEmail(email)).emailVerifiedAt).to.equal(null)
        })
    })

    describe("a deploy that does not offer guest sign-in", function () {
        it("refuses to issue a guest session unless 'anonymous' is enabled", async function () {
            await expect(builtinAuthService.signInAnonymously()).to.be.rejectedWith(
                "Guest sign-in is not enabled",
            )
            delete process.env.AUTH_METHODS
            await expect(builtinAuthService.signInAnonymously()).to.be.rejectedWith(
                "Guest sign-in is not enabled",
            )
            const guestsBefore = await identityDb
                .select()
                .from(authIdentitiesTable)
                .where(eq(authIdentitiesTable.isAnonymous, true))
            expect(guestsBefore.length).to.equal(0)

            process.env.AUTH_METHODS = "email-code,anonymous"
            const session = await builtinAuthService.signInAnonymously()
            expect(session.accessToken).to.be.a("string")
        })
    })

    describe("a deploy that does not offer passwords", function () {
        async function expectPasswordsRefused(): Promise<void> {
            const victim = await codeUser()
            const mailsBefore = mail.sentMessages.length
            await expect(
                builtinAuthService.signUpWithPassword({
                    email: randomEmail(),
                    password: ATTACKER_PASSWORD,
                    siteUrl: SITE_URL,
                }),
            ).to.be.rejectedWith("Password sign-in is not enabled")
            await expect(
                builtinAuthService.signUpWithPassword({
                    email: victim.email,
                    password: ATTACKER_PASSWORD,
                    siteUrl: SITE_URL,
                }),
            ).to.be.rejectedWith("Password sign-in is not enabled")
            expect(mail.sentMessages.length).to.equal(mailsBefore)
            await expect(
                builtinAuthService.signInWithPassword({ email: victim.email, password: ATTACKER_PASSWORD }),
            ).to.be.rejectedWith("Password sign-in is not enabled")
            await expect(
                builtinAuthService.updatePassword(victim.authSubject, "some-long-password"),
            ).to.be.rejectedWith("Password sign-in is not enabled")
            expect((await identityByEmail(victim.email)).passwordHash).to.equal(null)
        }

        it("refuses sign-up, the password grant and setting a password (AUTH_METHODS=email-code)", async function () {
            process.env.AUTH_METHODS = "email-code"
            await expectPasswordsRefused()
        })

        it("refuses them when nothing is configured: the default is email codes only", async function () {
            delete process.env.AUTH_METHODS
            await expectPasswordsRefused()
        })

        it("refuses a password grant even for a hash the fixed code would honour", async function () {
            const email = randomEmail()
            await builtinAuthService.signUpWithPassword({
                email,
                password: "the-owners-password",
                siteUrl: SITE_URL,
            })
            await builtinAuthService.consumeLinkToken(linkTokenFromEmail(mail, email))
            process.env.AUTH_METHODS = "email-code"
            await expect(
                builtinAuthService.signInWithPassword({ email, password: "the-owners-password" }),
            ).to.be.rejectedWith("Password sign-in is not enabled")
        })

        it("follows the live (dashboard) methods over the deploy-time value", async function () {
            process.env.AUTH_METHODS = "email-code,password"
            process.env.AUTH_EMAIL_CONFIG_SECRET = "test-env--auth-email-config"
            process.env.GCP_PROJECT_ID = "test-project"
            setLiveAuthConfigFetcherForTests(async () => JSON.stringify({ methods: ["email-code"] }))
            await expect(
                builtinAuthService.signInWithPassword({
                    email: randomEmail(),
                    password: "whatever-password",
                }),
            ).to.be.rejectedWith("Password sign-in is not enabled")
        })
    })
})
