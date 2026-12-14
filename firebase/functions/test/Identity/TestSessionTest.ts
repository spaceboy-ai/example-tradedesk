import { randomUUID } from "node:crypto"
import type { AddressInfo } from "node:net"
import { expect } from "chai"
import { SignJWT } from "jose"
import { buildAuthExpressApp } from "../../src/CloudFunctions/Auth.js"
import { builtinAuthService } from "../../src/Services/Identity/BuiltinAuth/BuiltinAuthService.js"
import { operatorService } from "../../src/Services/Identity/OperatorService.js"
import { principalService } from "../../src/Services/Identity/PrincipalService.js"
import {
    FakeMailWrapper,
    getMailWrapper,
    setMailWrapperForTests,
    SmtpMailWrapper,
} from "../../src/DependencyWrappers/MailWrapper/index.js"
import type { MailWrapper, SendMailRequest } from "../../src/DependencyWrappers/MailWrapper/index.js"
import { mailService } from "../../src/Services/Mail/MailService.js"
import { isTestIdentityEmail, resetTestPersonaSession } from "../../src/Services/Identity/TestSession.js"
import { normalizeEmailAddress } from "../../src/Services/Identity/TestIdentityEmail.js"
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import {
    BuiltinTokenVerifier,
    resetTokenVerifierForTests,
} from "../../src/Services/Identity/TokenVerifier.js"
import { userService } from "../../src/Services/Identity/UserService.js"
import { resetValidatedEnvForTests } from "../../src/Utils/Env.js"

const TEST_JWT_SECRET_HEX = "cd".repeat(32)
const SITE_URL = "https://app.example.test"

interface TestTokenOptions {
    persona?: string
    roles?: unknown
    email?: string
    sub?: string
    testSession?: unknown
    lifetimeSeconds?: number
    issuedSecondsAgo?: number
    omitExpiry?: boolean
    extra?: Record<string, unknown>
    slug?: string
    audience?: string | null
    issuer?: string
}

/** A token shaped like the platform's mint (Spaceboy DevAppSessionService). */
async function signTestToken(options: TestTokenOptions = {}): Promise<string> {
    const persona = options.persona ?? "member"
    const slug = options.slug ?? process.env.DEPLOY_SLUG ?? `probe-${randomUUID().slice(0, 8)}`
    const now = Math.floor(Date.now() / 1000) - (options.issuedSecondsAgo ?? 0)
    const claims: Record<string, unknown> = {
        role: "authenticated",
        email: options.email ?? `${persona}@${slug}.dev.spaceboy.test`,
        persona,
        persona_roles: options.roles ?? [],
        name: `Test ${persona}`,
        ...options.extra,
    }
    if (options.testSession !== null) {
        claims.test_session = options.testSession ?? true
    }
    const jwt = new SignJWT(claims)
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(options.sub ?? `test-${randomUUID().replaceAll("-", "").slice(0, 24)}`)
        .setIssuer(options.issuer ?? "spaceboy-test-session")
        .setJti(randomUUID())
        .setIssuedAt(now)
    if (options.audience !== null) {
        jwt.setAudience(options.audience ?? slug)
    }
    if (options.omitExpiry !== true) {
        jwt.setExpirationTime(now + (options.lifetimeSeconds ?? 15 * 60))
    }
    return await jwt.sign(Buffer.from(TEST_JWT_SECRET_HEX, "hex"))
}

async function withEnv(
    overrides: Record<string, string | undefined>,
    block: () => Promise<void>,
): Promise<void> {
    const originals = new Map<string, string | undefined>()
    for (const [name, value] of Object.entries(overrides)) {
        originals.set(name, process.env[name])
        if (value === undefined) {
            delete process.env[name]
        } else {
            process.env[name] = value
        }
    }
    resetValidatedEnvForTests()
    try {
        await block()
    } finally {
        for (const [name, value] of originals) {
            if (value === undefined) {
                delete process.env[name]
            } else {
                process.env[name] = value
            }
        }
        resetValidatedEnvForTests()
    }
}

/**
 * Test sessions: the sanctioned way for the deploying agent to sign in to its
 * own development app (docs/auth.md, "Test sessions"). These tests pin the
 * refusals as much as the happy path.
 */
describe("Test sessions", function () {
    let originalJwtSecret: string | undefined

    before(function () {
        originalJwtSecret = process.env.AUTH_JWT_SECRET
        process.env.AUTH_JWT_SECRET = TEST_JWT_SECRET_HEX
    })

    after(function () {
        if (originalJwtSecret === undefined) {
            delete process.env.AUTH_JWT_SECRET
        } else {
            process.env.AUTH_JWT_SECRET = originalJwtSecret
        }
    })

    it("accepts a marked test token on development and gives the persona its own app user", async function () {
        await withEnv({ DEPLOY_POSTURE: "dev" }, async () => {
            const token = await signTestToken({ persona: "manager", roles: ["manager"] })
            const verified = await new BuiltinTokenVerifier().verify(token)
            expect(verified.testSession).to.include({ persona: "manager", displayName: "Test manager" })
            expect(verified.testSession?.roles).to.deep.equal(["manager"])
            expect(verified.testSession?.sessionId).to.be.a("string")

            const principal = await principalService.hydratePrincipal(verified)
            expect(principal.testSession).to.deep.equal({ persona: "manager", roles: ["manager"] })
            expect(principal.isGuest).to.equal(false)
            expect(principal.userId).to.be.a("string")
            const user = await userService.getUserByAuthSubject(verified.authSubject)
            expect(user?.displayName).to.equal("Test manager")
            expect(user?.isTestPersona).to.equal(true)
            expect(user?.email).to.equal(verified.email)

            // Idempotent: the same persona lands on the same user.
            const again = await principalService.hydratePrincipal(verified)
            expect(again.userId).to.equal(principal.userId)
        })
    })

    it("is refused on production posture even with a valid signature", async function () {
        await withEnv({ DEPLOY_POSTURE: "prod" }, async () => {
            const token = await signTestToken()
            await expect(new BuiltinTokenVerifier().verify(token)).to.be.rejectedWith(
                "Test sessions are not accepted by this environment",
            )
        })
        await withEnv(
            { DEPLOY_POSTURE: undefined, NODE_ENV: "production", FUNCTIONS_EMULATOR: undefined },
            async () => {
                const token = await signTestToken()
                await expect(new BuiltinTokenVerifier().verify(token)).to.be.rejectedWith(
                    "Test sessions are not accepted by this environment",
                )
            },
        )
    })

    it("refuses a reserved address without the marker, and the marker on a real address", async function () {
        await withEnv({ DEPLOY_POSTURE: "dev" }, async () => {
            const unmarked = await signTestToken({ testSession: null })
            await expect(new BuiltinTokenVerifier().verify(unmarked)).to.be.rejectedWith(
                "Malformed test session",
            )

            const realAddress = await signTestToken({ email: "ceo@customer.example.com" })
            await expect(new BuiltinTokenVerifier().verify(realAddress)).to.be.rejectedWith(
                "Malformed test session",
            )

            const notTrue = await signTestToken({ testSession: "yes" })
            await expect(new BuiltinTokenVerifier().verify(notTrue)).to.be.rejectedWith(
                "Malformed test session",
            )

            // The legacy repobot.test domain is reserved too.
            const legacy = await signTestToken({ testSession: null, email: "test-user@x.dev.repobot.test" })
            await expect(new BuiltinTokenVerifier().verify(legacy)).to.be.rejectedWith(
                "Malformed test session",
            )
        })
    })

    it("refuses malformed personas, subjects and guest-shaped test tokens", async function () {
        await withEnv({ DEPLOY_POSTURE: "dev" }, async () => {
            const verifier = new BuiltinTokenVerifier()
            await expect(verifier.verify(await signTestToken({ sub: "real-subject" }))).to.be.rejectedWith(
                "Malformed test session",
            )
            await expect(verifier.verify(await signTestToken({ persona: "Bad Persona" }))).to.be.rejectedWith(
                "Malformed test session persona",
            )
            await expect(verifier.verify(await signTestToken({ roles: "operator" }))).to.be.rejectedWith(
                "Malformed test session roles",
            )
            await expect(
                verifier.verify(await signTestToken({ extra: { is_anonymous: true } })),
            ).to.be.rejectedWith("Malformed test session")
        })
    })

    it("enforces expiry and a short lifetime", async function () {
        await withEnv({ DEPLOY_POSTURE: "dev" }, async () => {
            const verifier = new BuiltinTokenVerifier()
            const expired = await signTestToken({ issuedSecondsAgo: 20 * 60, lifetimeSeconds: 15 * 60 })
            await expect(verifier.verify(expired)).to.be.rejectedWith("Invalid auth token")

            const tooLong = await signTestToken({ lifetimeSeconds: 2 * 60 * 60 })
            await expect(verifier.verify(tooLong)).to.be.rejectedWith("Test sessions must be short-lived")

            const noExpiry = await signTestToken({ omitExpiry: true })
            await expect(verifier.verify(noExpiry)).to.be.rejectedWith("Test sessions must be short-lived")
        })
    })

    it("makes a persona an operator only with the operator role, and only on development", async function () {
        await withEnv({ DEPLOY_POSTURE: "dev" }, async () => {
            const verifier = new BuiltinTokenVerifier()
            const operator = await principalService.hydratePrincipal(
                await verifier.verify(await signTestToken({ persona: "admin", roles: ["operator"] })),
            )
            expect(await operatorService.isOperator(operator)).to.equal(true)

            const member = await principalService.hydratePrincipal(
                await verifier.verify(await signTestToken({ persona: "member", roles: ["member"] })),
            )
            expect(await operatorService.isOperator(member)).to.equal(false)
        })
        await withEnv({ DEPLOY_POSTURE: "prod" }, async () => {
            expect(
                await operatorService.isOperator({
                    authSubject: "test-forged",
                    email: "admin@x.dev.spaceboy.test",
                    testSession: { persona: "admin", roles: ["operator"] },
                }),
            ).to.equal(false)
        })
    })

    it("keeps reserved addresses off every real sign-in path (no registration, no upgrade)", async function () {
        const reserved = "member@probe-x1.dev.spaceboy.test"
        expect(isTestIdentityEmail(reserved)).to.equal(true)
        expect(isTestIdentityEmail("MEMBER@PROBE.DEV.SPACEBOY.TEST")).to.equal(true)
        expect(isTestIdentityEmail("someone@spaceboy.test")).to.equal(true)
        expect(isTestIdentityEmail("someone@example.test")).to.equal(false)
        expect(isTestIdentityEmail("someone@notspaceboy.test.example.com")).to.equal(false)

        await expect(builtinAuthService.sendSignInCode(reserved, SITE_URL)).to.be.rejectedWith("reserved")
        await expect(
            builtinAuthService.signUpWithPassword({
                email: reserved,
                password: "a-long-password-1",
                siteUrl: SITE_URL,
            }),
        ).to.be.rejectedWith("reserved")
        await expect(
            builtinAuthService.signInWithPassword({ email: reserved, password: "a-long-password-1" }),
        ).to.be.rejectedWith("reserved")
        await expect(builtinAuthService.sendRecoveryCode(reserved, SITE_URL)).to.be.rejectedWith("reserved")
        await expect(
            builtinAuthService.signInWithOAuthProfile({
                provider: "github",
                subject: "gh-1",
                email: reserved,
                emailVerified: true,
            }),
        ).to.be.rejectedWith("reserved")
        await withEnv({ AUTH_DEV_CODE: "424242", DEPLOY_POSTURE: "dev" }, async () => {
            await expect(
                builtinAuthService.verifyEmailCode({
                    email: reserved,
                    code: "424242",
                    purposes: ["SIGN_IN", "SIGN_UP"],
                }),
            ).to.be.rejectedWith("reserved")
        })
    })

    it("cannot set a password or a second factor from a test session", async function () {
        await withEnv({ DEPLOY_POSTURE: "dev", AUTH_MODE: "builtin" }, async () => {
            resetTokenVerifierForTests()
            const server = buildAuthExpressApp().listen(0)
            try {
                const { port } = server.address() as AddressInfo
                const token = await signTestToken()
                const call = async (method: string, path: string, body?: unknown): Promise<number> => {
                    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
                        method,
                        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
                        body: body === undefined ? undefined : JSON.stringify(body),
                    })
                    return response.status
                }
                expect(await call("POST", "/password", { password: "a-long-password-1" })).to.equal(403)
                expect(await call("POST", "/mfa/enroll", {})).to.equal(403)
                expect(await call("POST", "/mfa/confirm", { code: "123456" })).to.equal(403)
                expect(await call("POST", "/mfa/disable", { code: "123456" })).to.equal(403)
                expect(await call("GET", "/mfa/status")).to.equal(403)
            } finally {
                server.close()
                resetTokenVerifierForTests()
            }
        })
    })

    it("is bound to this deployment: issuer, audience and address must name its DEPLOY_SLUG", async function () {
        await withEnv({ DEPLOY_POSTURE: "dev", DEPLOY_SLUG: "shop-dev-a1" }, async () => {
            const verifier = new BuiltinTokenVerifier()
            expect((await verifier.verify(await signTestToken())).testSession?.persona).to.equal("member")

            // Minted for another environment (its own slug in aud and address).
            await expect(verifier.verify(await signTestToken({ slug: "other-dev-b2" }))).to.be.rejectedWith(
                "another environment",
            )
            // Right audience, address in another environment's domain.
            await expect(
                verifier.verify(await signTestToken({ email: "member@other-dev-b2.dev.spaceboy.test" })),
            ).to.be.rejectedWith("another environment")
            // No audience at all.
            await expect(verifier.verify(await signTestToken({ audience: null }))).to.be.rejectedWith(
                "another environment",
            )
            // Not the platform's issuer.
            await expect(verifier.verify(await signTestToken({ issuer: "builtin-auth" }))).to.be.rejectedWith(
                "unknown issuer",
            )
            // The address must be the persona's own.
            await expect(
                verifier.verify(
                    await signTestToken({ persona: "member", email: "admin@shop-dev-a1.dev.spaceboy.test" }),
                ),
            ).to.be.rejectedWith("Malformed test session persona")
        })
        // A deploy that does not know its own slug accepts no test session.
        await withEnv(
            {
                DEPLOY_POSTURE: "dev",
                DEPLOY_SLUG: undefined,
                NODE_ENV: "production",
                FUNCTIONS_EMULATOR: undefined,
            },
            async () => {
                await expect(new BuiltinTokenVerifier().verify(await signTestToken())).to.be.rejectedWith(
                    "another environment",
                )
            },
        )
    })

    it("refuses production on the posture alone, whatever else the token says", async function () {
        await withEnv(
            {
                DEPLOY_POSTURE: "prod",
                DEPLOY_SLUG: "shop-prod",
                NODE_ENV: "production",
                FUNCTIONS_EMULATOR: undefined,
            },
            async () => {
                await expect(
                    new BuiltinTokenVerifier().verify(await signTestToken({ roles: ["operator"] })),
                ).to.be.rejectedWith("not accepted by this environment")
            },
        )
    })

    it("refuses test tokens on production posture even where the emulator or test flags are set", async function () {
        // The platform sets DEPLOY_POSTURE and a project's own secrets cannot
        // shadow it; the posture alone decides, whatever the runtime flags say.
        for (const flags of [{ NODE_ENV: "test" }, { FUNCTIONS_EMULATOR: "true" }]) {
            await withEnv({ DEPLOY_POSTURE: "prod", ...flags }, async () => {
                await expect(new BuiltinTokenVerifier().verify(await signTestToken())).to.be.rejectedWith(
                    "not accepted by this environment",
                )
            })
        }
    })

    it("keeps reserved addresses off sign-in on production, and real addresses normalise as before", async function () {
        const reserved = "Member@Probe-X1.Dev.Spaceboy.Test"
        await withEnv({ DEPLOY_POSTURE: "prod" }, async () => {
            await expect(builtinAuthService.sendSignInCode(reserved, SITE_URL)).to.be.rejectedWith("reserved")
            await expect(
                builtinAuthService.signUpWithPassword({
                    email: `  ${reserved} `,
                    password: "a-long-password-1",
                    siteUrl: SITE_URL,
                }),
            ).to.be.rejectedWith("reserved")
            await expect(
                builtinAuthService.signInWithOAuthProfile({
                    provider: "github",
                    subject: "gh-prod-1",
                    email: reserved,
                    emailVerified: true,
                }),
            ).to.be.rejectedWith("reserved")
        })
        // A real address is normalised exactly as before the test-session
        // change (trimmed, lower-cased, nothing else), and look-alikes of the
        // reserved domains are ordinary addresses.
        const mail = new FakeMailWrapper()
        setMailWrapperForTests(mail)
        try {
            await builtinAuthService.sendSignInCode("  Person.Name+Tag@Example.COM ", SITE_URL)
            await builtinAuthService.sendSignInCode("someone@spaceboy.test.example.com", SITE_URL)
            expect(mail.sentMessages.map((message) => message.toEmail)).to.deep.equal([
                "person.name+tag@example.com",
                "someone@spaceboy.test.example.com",
            ])
        } finally {
            setMailWrapperForTests(undefined)
        }
    })

    it("normalises addresses before deciding they are test identities", function () {
        expect(normalizeEmailAddress("A@B.Dev.Spaceboy.Test.")).to.deep.equal({
            localPart: "a",
            domain: "b.dev.spaceboy.test",
        })
        expect(normalizeEmailAddress("a@b@x.dev.spaceboy.test")).to.equal(undefined)
        expect(isTestIdentityEmail("member@slug.dev.spaceboy.test.")).to.equal(true)
        expect(isTestIdentityEmail("a@evil.com@slug.dev.spaceboy.test")).to.equal(false)
        expect(isTestIdentityEmail("x@spaceboy.test.evil.com")).to.equal(false)
    })

    it("never sends mail to a test identity, on any path", async function () {
        const reserved = "member@probe-x1.dev.spaceboy.test"
        const recorded: SendMailRequest[] = []
        const raw: MailWrapper = {
            isConfigured: () => true,
            sendMail: async (request) => {
                recorded.push(request)
            },
        }
        setMailWrapperForTests(raw)
        try {
            // The mail kernel (receipts, invites) drops the recipient...
            expect(
                await mailService.sendTemplatedMail({
                    toEmail: reserved,
                    templateKey: "purchaseReceipt",
                    variables: {},
                }),
            ).to.equal(false)
            // ...and so does the wrapper every sender gets, even one a caller
            // reaches directly.
            await getMailWrapper().sendMail({
                toEmail: `  ${reserved.toUpperCase()}. `.trim(),
                subject: "s",
                html: "h",
            })
            await getMailWrapper().sendMail({ toEmail: "someone@example.test", subject: "s", html: "h" })
            expect(recorded.map((message) => message.toEmail)).to.deep.equal(["someone@example.test"])
        } finally {
            setMailWrapperForTests(undefined)
        }
        // The guard keeps a gateway-shaped transport's sign-in path (and its
        // setup check) and drops test identities on it too.
        const codes: string[] = []
        setMailWrapperForTests({
            transport: "gateway",
            isConfigured: () => true,
            setupProblem: () => "staged without its token",
            sendMail: async () => undefined,
            sendAuthCode: async (request) => {
                codes.push(request.toEmail)
            },
        })
        try {
            const guarded = getMailWrapper()
            expect(guarded.transport).to.equal("gateway")
            expect(guarded.setupProblem?.()).to.equal("staged without its token")
            expect(guarded.sendAuthCode).to.be.a("function")
            const code = { template: "magicLink" as const, code: "123456", linkToken: "t" }
            await guarded.sendAuthCode!({ ...code, toEmail: reserved })
            await guarded.sendAuthCode!({ ...code, toEmail: "someone@example.test" })
            expect(codes).to.deep.equal(["someone@example.test"])
        } finally {
            setMailWrapperForTests(undefined)
        }
        setMailWrapperForTests({ isConfigured: () => true, sendMail: async () => undefined })
        try {
            // A transport without the gateway's method gets none from the guard.
            expect(getMailWrapper().sendAuthCode).to.equal(undefined)
        } finally {
            setMailWrapperForTests(undefined)
        }
        // Each wrapper refuses on its own too.
        const fake = new FakeMailWrapper()
        await fake.sendMail({ toEmail: reserved, subject: "s", html: "h" })
        expect(fake.sentMessages).to.have.length(0)
        await withEnv({ SMTP_HOST: undefined }, async () => {
            // Unconfigured SMTP throws for a real recipient; a test identity is
            // dropped before that, so nothing is attempted.
            await new SmtpMailWrapper().sendMail({ toEmail: reserved, subject: "s", html: "h" })
        })
    })

    it("has no mail path that skips the test-identity check", function () {
        // Every file that can hand mail to a transport must call the guard:
        // a new sender that forgets it fails here.
        const srcDir = path.resolve(process.cwd(), "src")
        const files: string[] = []
        const walk = (dir: string): void => {
            for (const entry of readdirSync(dir)) {
                const full = path.join(dir, entry)
                if (statSync(full).isDirectory()) walk(full)
                else if (full.endsWith(".ts")) files.push(full)
            }
        }
        walk(srcDir)
        const senders = files.filter((file) => {
            const text = readFileSync(file, "utf8")
            return /from "nodemailer"|implements MailWrapper|sendTemplatedMail\(request/.test(text)
        })
        expect(senders.length).to.be.greaterThan(2)
        for (const file of senders) {
            expect(readFileSync(file, "utf8"), path.relative(srcDir, file)).to.contain(
                "suppressTestIdentityMail(",
            )
        }
        // Direct transport calls outside the wrappers go through getMailWrapper (guarded).
        for (const file of files) {
            const text = readFileSync(file, "utf8")
            if (/\.sendMail\(/.test(text) && !file.includes(`${path.sep}MailWrapper${path.sep}`)) {
                expect(text, path.relative(srcDir, file)).to.match(
                    /getMailWrapper\(\)\.sendMail\(|wrapper\.sendMail\(/,
                )
            }
        }
    })

    it("marks persona users, leaves them out of user lists, and lets a persona reset itself", async function () {
        await withEnv({ DEPLOY_POSTURE: "dev" }, async () => {
            const verified = await new BuiltinTokenVerifier().verify(
                await signTestToken({ persona: "listed" }),
            )
            const principal = await principalService.hydratePrincipal(verified)

            const visible = await userService.listUsers({
                connection: { pagination: { first: 50 }, sort: [{ fieldName: "email", direction: "asc" }] },
                filters: { email: verified.email },
            })
            expect(visible.nodes).to.have.length(0)
            const withPersonas = await userService.listUsers({
                connection: { pagination: { first: 50 }, sort: [{ fieldName: "email", direction: "asc" }] },
                filters: { email: verified.email, includeTestPersonas: true },
            })
            expect(withPersonas.nodes.map((user) => user.id)).to.deep.equal([principal.userId])

            // Only a test session may reset, and only itself.
            await expect(
                resetTestPersonaSession({
                    authSubject: "real",
                    email: "real@example.test",
                    userId: principal.userId,
                }),
            ).to.be.rejectedWith("Only a development test session")
            await resetTestPersonaSession(principal)
            expect(await userService.getUserByAuthSubject(verified.authSubject)).to.equal(undefined)
        })
        const real = await userService.linkOrCreateUserForAuthSubject({
            authSubject: `real-${randomUUID()}`,
            email: `real-${randomUUID()}@example.test`,
            idempotencyKey: randomUUID(),
        })
        await expect(userService.deleteTestPersonaUser(real.id)).to.be.rejectedWith("Only a test persona")
    })
})
