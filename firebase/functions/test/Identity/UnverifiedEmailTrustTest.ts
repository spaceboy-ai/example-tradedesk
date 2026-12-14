import crypto from "node:crypto"
import { expect } from "chai"
import { eq } from "drizzle-orm"
import { authEmailCodesTable } from "../../src/Data/Identity/AuthEmailCode.js"
import { authIdentitiesTable } from "../../src/Data/Identity/AuthIdentity.js"
import { authRefreshTokensTable } from "../../src/Data/Identity/AuthRefreshToken.js"
import { identityDb } from "../../src/Data/IdentityDatabase.js"
import { FakeMailWrapper, setMailWrapperForTests } from "../../src/DependencyWrappers/MailWrapper/index.js"
import { builtinAuthService } from "../../src/Services/Identity/BuiltinAuth/BuiltinAuthService.js"
import { sha256Hex } from "../../src/Services/Identity/BuiltinAuth/PasswordHashing.js"
import { randomEmail } from "../Utils/Factories/RandomValues.js"

const SITE_URL = "https://app.example.test"

function codeFromEmail(mail: FakeMailWrapper, email: string): string {
    return mail.lastMessageTo(email)!.html.match(/>(\d{6})</)![1]
}

function linkTokenFromEmail(mail: FakeMailWrapper, email: string): string {
    return mail.lastMessageTo(email)!.html.match(/confirm\?token=([A-Za-z0-9_-]+)/)![1]
}

/**
 * Sessions bind to application users by email, so an address counts only
 * once its mailbox is proven: no session for an unverified identity, nothing
 * attached before the first proof survives it, and emailed codes cannot be
 * guessed or spent twice by racing requests.
 */
describe("BuiltinAuth unverified email trust", function () {
    let mail: FakeMailWrapper
    const originalJwtSecret = process.env.AUTH_JWT_SECRET

    beforeEach(function () {
        process.env.AUTH_JWT_SECRET = "aa".repeat(32)
        mail = new FakeMailWrapper()
        setMailWrapperForTests(mail)
    })

    afterEach(function () {
        process.env.AUTH_JWT_SECRET = originalJwtSecret
        setMailWrapperForTests(undefined)
    })

    async function identityByEmail(email: string) {
        const [identity] = await identityDb
            .select()
            .from(authIdentitiesTable)
            .where(eq(authIdentitiesTable.email, email))
        return identity
    }

    describe("provider profiles", function () {
        it("refuses a profile whose email the provider did not verify", async function () {
            const email = randomEmail()
            await expect(
                builtinAuthService.signInWithOAuthProfile({
                    provider: "github",
                    subject: `github-${email}`,
                    email,
                    emailVerified: false,
                }),
            ).to.be.rejectedWith("could not verify your email address")
            expect(await identityByEmail(email)).to.equal(undefined)
        })

        it("refuses it for a subject already bound to a still-unverified identity", async function () {
            const email = randomEmail()
            await identityDb.insert(authIdentitiesTable).values({ email, githubSubject: `github-${email}` })
            await expect(
                builtinAuthService.signInWithOAuthProfile({
                    provider: "github",
                    subject: `github-${email}`,
                    email,
                    emailVerified: false,
                }),
            ).to.be.rejectedWith("could not verify your email address")
        })
    })

    describe("the first proof of a mailbox", function () {
        async function unverifiedIdentityWithAttachments(email: string) {
            const [identity] = await identityDb
                .insert(authIdentitiesTable)
                .values({ email, githubSubject: `github-${email}`, xSubject: `x-${email}` })
                .returning()
            const earlierRefreshToken = crypto.randomBytes(24).toString("base64url")
            await identityDb.insert(authRefreshTokensTable).values({
                authSubject: identity.id,
                tokenHash: sha256Hex(earlierRefreshToken),
                expiresAt: new Date(Date.now() + 60_000),
            })
            return { identity, earlierRefreshToken }
        }

        it("by code drops provider links and sessions attached before it", async function () {
            const email = randomEmail()
            const { earlierRefreshToken } = await unverifiedIdentityWithAttachments(email)

            await builtinAuthService.sendSignInCode(email, SITE_URL)
            const result = await builtinAuthService.verifyEmailCode({
                email,
                code: codeFromEmail(mail, email),
                purposes: ["SIGN_IN"],
            })
            expect(result.kind).to.equal("session")

            const after = await identityByEmail(email)
            expect(after.githubSubject).to.equal(null)
            expect(after.xSubject).to.equal(null)
            expect(after.emailVerifiedAt).to.not.equal(null)
            await expect(builtinAuthService.refreshSession(earlierRefreshToken)).to.be.rejectedWith(
                "Invalid or expired refresh token",
            )
        })

        it("by link does the same", async function () {
            const email = randomEmail()
            const { earlierRefreshToken } = await unverifiedIdentityWithAttachments(email)
            await builtinAuthService.sendSignInCode(email, SITE_URL)
            await builtinAuthService.consumeLinkToken(linkTokenFromEmail(mail, email))
            expect((await identityByEmail(email)).githubSubject).to.equal(null)
            await expect(builtinAuthService.refreshSession(earlierRefreshToken)).to.be.rejected
        })

        it("leaves a verified identity's provider links and sessions alone", async function () {
            const email = randomEmail()
            await identityDb
                .insert(authIdentitiesTable)
                .values({ email, githubSubject: `github-${email}`, emailVerifiedAt: new Date() })
            await builtinAuthService.sendSignInCode(email, SITE_URL)
            await builtinAuthService.verifyEmailCode({
                email,
                code: codeFromEmail(mail, email),
                purposes: ["SIGN_IN"],
            })
            expect((await identityByEmail(email)).githubSubject).to.equal(`github-${email}`)
        })
    })

    describe("sessions", function () {
        it("are not renewed for an identity whose email was never verified", async function () {
            const email = randomEmail()
            const [identity] = await identityDb.insert(authIdentitiesTable).values({ email }).returning()
            const refreshToken = crypto.randomBytes(24).toString("base64url")
            await identityDb.insert(authRefreshTokensTable).values({
                authSubject: identity.id,
                tokenHash: sha256Hex(refreshToken),
                expiresAt: new Date(Date.now() + 60_000),
            })
            await expect(builtinAuthService.refreshSession(refreshToken)).to.be.rejectedWith(
                "Confirm your email address",
            )
        })
    })

    describe("emailed codes", function () {
        it("spend one attempt per guess in the database, so racing guesses cannot share a count", async function () {
            const email = randomEmail()
            await builtinAuthService.sendSignInCode(email, SITE_URL)
            const code = codeFromEmail(mail, email)
            const wrong = code === "000000" ? "111111" : "000000"

            const guesses = await Promise.allSettled(
                Array.from({ length: 12 }, () =>
                    builtinAuthService.verifyEmailCode({ email, code: wrong, purposes: ["SIGN_IN"] }),
                ),
            )
            expect(guesses.every((guess) => guess.status === "rejected")).to.equal(true)

            const [row] = await identityDb
                .select()
                .from(authEmailCodesTable)
                .where(eq(authEmailCodesTable.email, email))
            expect(row.attemptCount).to.equal(5)
            await expect(
                builtinAuthService.verifyEmailCode({ email, code, purposes: ["SIGN_IN"] }),
            ).to.be.rejectedWith("Invalid or expired code")
        })

        it("are spent by exactly one of two simultaneous correct submissions", async function () {
            const email = randomEmail()
            await builtinAuthService.sendSignInCode(email, SITE_URL)
            const code = codeFromEmail(mail, email)
            const results = await Promise.allSettled([
                builtinAuthService.verifyEmailCode({ email, code, purposes: ["SIGN_IN"] }),
                builtinAuthService.verifyEmailCode({ email, code, purposes: ["SIGN_IN"] }),
            ])
            expect(results.filter((result) => result.status === "fulfilled").length).to.equal(1)
        })

        it("link tokens are spent by exactly one of two simultaneous uses", async function () {
            const email = randomEmail()
            await builtinAuthService.sendSignInCode(email, SITE_URL)
            const token = linkTokenFromEmail(mail, email)
            const results = await Promise.allSettled([
                builtinAuthService.consumeLinkToken(token),
                builtinAuthService.consumeLinkToken(token),
            ])
            expect(results.filter((result) => result.status === "fulfilled").length).to.equal(1)
        })
    })
})
