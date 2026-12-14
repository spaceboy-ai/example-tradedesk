import { expect } from "chai"
import { eq } from "drizzle-orm"
import * as sinon from "sinon"
import { authEmailCodesTable } from "../../src/Data/Identity/AuthEmailCode.js"
import { authIdentitiesTable } from "../../src/Data/Identity/AuthIdentity.js"
import { identityDb } from "../../src/Data/IdentityDatabase.js"
import {
    createDeployedMailWrapper,
    FakeMailWrapper,
    FetchLike,
    GatewayMailWrapper,
    MailGatewaySendError,
    resetMailTransportWarningForTests,
    resolveMailTransport,
    setMailWrapperForTests,
    SmtpMailWrapper,
} from "../../src/DependencyWrappers/MailWrapper/index.js"
import {
    AUTH_MAIL_NOT_SET_UP_MESSAGE,
    builtinAuthService,
    RECIPIENT_REFUSED_MESSAGE,
    setAuthMailResponseFloorForTests,
} from "../../src/Services/Identity/BuiltinAuth/BuiltinAuthService.js"
import { mailService } from "../../src/Services/Mail/index.js"
import { mailQuotaService } from "../../src/Services/Mail/MailQuotaService.js"
import { RpcError } from "../../src/Utils/RpcError.js"
import { randomEmail } from "../Utils/Factories/RandomValues.js"

const API_URL = "https://mail.platform.example/api/"
const TOKEN = "mtk_test_environment_token"
const SITE_URL = "https://app.example.test"

interface Captured {
    url: string
    init: RequestInit
    body: Record<string, unknown>
}

/** A stub fetch answering every call with the given status and JSON. */
function stubFetch(status: number, json: unknown, captured: Captured[]): FetchLike {
    return async (url, init) => {
        captured.push({ url, init, body: JSON.parse(String(init.body)) as Record<string, unknown> })
        return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } })
    }
}

function sentResult(state = "sent", reason: string | null = null, message: string | null = null): unknown {
    return {
        id: "mmsg_1",
        state,
        reason,
        message,
        mode: null,
        deliveredTo: [],
        replyAddress: null,
        messageId: null,
    }
}

function gateway(fetchImpl: FetchLike): GatewayMailWrapper {
    return new GatewayMailWrapper({ apiUrl: API_URL, token: TOKEN, fetchImpl })
}

describe("Mail gateway transport (MAIL_TRANSPORT)", function () {
    afterEach(function () {
        setMailWrapperForTests(undefined)
        resetMailTransportWarningForTests()
        sinon.restore()
    })

    describe("resolveMailTransport", function () {
        it("is SMTP when MAIL_TRANSPORT is unset, empty or smtp (no behaviour change for an app not switched)", function () {
            expect(resolveMailTransport({})).to.equal("smtp")
            expect(
                resolveMailTransport({ MAIL_TRANSPORT: "", MAIL_API_URL: API_URL, MAIL_TOKEN: TOKEN }),
            ).to.equal("smtp")
            expect(
                resolveMailTransport({ MAIL_TRANSPORT: "smtp", MAIL_API_URL: API_URL, MAIL_TOKEN: TOKEN }),
            ).to.equal("smtp")
            expect(createDeployedMailWrapper({ SMTP_HOST: "smtp.example" })).to.be.instanceOf(SmtpMailWrapper)
        })

        it("is the gateway only with MAIL_TRANSPORT=gateway and both the URL and the token", function () {
            expect(
                resolveMailTransport({ MAIL_TRANSPORT: "gateway", MAIL_API_URL: API_URL, MAIL_TOKEN: TOKEN }),
            ).to.equal("gateway")
            expect(
                createDeployedMailWrapper({
                    MAIL_TRANSPORT: "gateway",
                    MAIL_API_URL: API_URL,
                    MAIL_TOKEN: TOKEN,
                }),
            ).to.be.instanceOf(GatewayMailWrapper)
        })

        it("falls back to SMTP, logging once, when the gateway is asked for without a token", function () {
            const error = sinon.stub(console, "error")
            expect(
                resolveMailTransport({ MAIL_TRANSPORT: "gateway", MAIL_API_URL: API_URL, MAIL_TOKEN: "" }),
            ).to.equal("smtp")
            expect(
                resolveMailTransport({ MAIL_TRANSPORT: "gateway", MAIL_API_URL: "", MAIL_TOKEN: TOKEN }),
            ).to.equal("smtp")
            expect(error.callCount).to.equal(1)
        })
    })

    describe("GatewayMailWrapper", function () {
        it("sends sign-in mail as structured input with the environment token, never subject, html or from", async function () {
            const captured: Captured[] = []
            await gateway(stubFetch(200, sentResult(), captured)).sendAuthCode({
                toEmail: "user@example.test",
                template: "magicLink",
                code: "123456",
                linkToken: "a".repeat(43),
                redirectTo: `${SITE_URL}/home`,
            })
            expect(captured).to.have.length(1)
            expect(captured[0].url).to.equal("https://mail.platform.example/api/send")
            expect((captured[0].init.headers as Record<string, string>).Authorization).to.equal(
                `Bearer ${TOKEN}`,
            )
            expect(captured[0].init.redirect).to.equal("error")
            expect(captured[0].body).to.deep.equal({
                kind: "auth",
                to: ["user@example.test"],
                template: "magicLink",
                code: "123456",
                linkToken: "a".repeat(43),
                redirectTo: `${SITE_URL}/home`,
            })
        })

        it("sends templated mail as kind customer with no from (the gateway picks the sender)", async function () {
            const captured: Captured[] = []
            await gateway(stubFetch(200, sentResult(), captured)).sendMail({
                toEmail: "buyer@example.test",
                subject: "Receipt",
                html: "<p>Thanks</p>",
                sender: { email: "spoof@other.example", name: "Spoof" },
            })
            const { idempotencyKey, ...body } = captured[0].body
            expect(body).to.deep.equal({
                kind: "customer",
                to: ["buyer@example.test"],
                subject: "Receipt",
                html: "<p>Thanks</p>",
            })
            // Every send carries a key; one is made when the caller gave none.
            expect(idempotencyKey).to.match(/^kernel:[0-9a-f-]{36}$/)
        })

        it("throws the gateway's reason for a refused send, a non-2xx answer and a network error", async function () {
            const refused = gateway(
                stubFetch(200, sentResult("refused", "auth_daily_cap_reached", "Cap."), []),
            )
            await expect(
                refused.sendAuthCode({
                    toEmail: "u@example.test",
                    template: "magicLink",
                    code: "123456",
                    linkToken: "b".repeat(43),
                }),
            ).to.be.rejectedWith(MailGatewaySendError, "auth_daily_cap_reached")

            const down = gateway(
                stubFetch(
                    503,
                    { error: { http_code: 503, code: "gateway_not_configured", message: "No." } },
                    [],
                ),
            )
            const error = await down
                .sendAuthCode({
                    toEmail: "u@example.test",
                    template: "magicLink",
                    code: "123456",
                    linkToken: "b".repeat(43),
                })
                .catch((caught: unknown) => caught)
            expect(error).to.be.instanceOf(MailGatewaySendError)
            expect((error as MailGatewaySendError).reason).to.equal("gateway_not_configured")
            expect((error as MailGatewaySendError).httpStatus).to.equal(503)

            const unreachable = gateway(async () => {
                throw new TypeError("fetch failed")
            })
            await expect(
                unreachable.sendMail({ toEmail: "u@example.test", subject: "s", html: "h" }),
            ).to.be.rejectedWith(MailGatewaySendError, "unreachable")
        })

        it("refuses before any call when the token is empty", async function () {
            const fetchImpl = sinon.spy(stubFetch(200, sentResult(), []))
            const wrapper = new GatewayMailWrapper({ apiUrl: API_URL, token: "", fetchImpl })
            expect(wrapper.isConfigured()).to.equal(false)
            await expect(
                wrapper.sendMail({ toEmail: "u@example.test", subject: "s", html: "h" }),
            ).to.be.rejectedWith(RpcError)
            expect(fetchImpl.callCount).to.equal(0)
        })
    })

    describe("sendCode over the gateway", function () {
        let originalJwtSecret: string | undefined

        before(function () {
            originalJwtSecret = process.env.AUTH_JWT_SECRET
            process.env.AUTH_JWT_SECRET = "aa".repeat(32)
        })

        after(function () {
            if (originalJwtSecret === undefined) {
                delete process.env.AUTH_JWT_SECRET
            } else {
                process.env.AUTH_JWT_SECRET = originalJwtSecret
            }
        })

        it("sends the code to the gateway, reserves no kernel quota, and the code signs in", async function () {
            const captured: Captured[] = []
            setMailWrapperForTests(gateway(stubFetch(200, sentResult(), captured)))
            const quota = sinon.spy(mailQuotaService, "tryReserveSend")
            const email = randomEmail()

            await builtinAuthService.sendSignInCode(email, SITE_URL)

            expect(quota.callCount).to.equal(0)
            expect(captured).to.have.length(1)
            expect(captured[0].body.kind).to.equal("auth")
            expect(captured[0].body.to).to.deep.equal([email])
            expect(captured[0].body).to.not.have.any.keys("subject", "html", "from")
            const result = await builtinAuthService.verifyEmailCode({
                email,
                code: String(captured[0].body.code),
                purposes: ["SIGN_IN", "SIGN_UP"],
            })
            expect(result.kind).to.equal("session")
        })

        it("fails closed when the gateway cannot send: clear error, code row deleted, no SMTP fallback", async function () {
            setMailWrapperForTests(
                gateway(
                    stubFetch(
                        503,
                        { error: { http_code: 503, code: "gateway_not_configured", message: "No." } },
                        [],
                    ),
                ),
            )
            const error = sinon.stub(console, "error")
            const email = randomEmail()

            await expect(builtinAuthService.sendSignInCode(email, SITE_URL)).to.be.rejectedWith(
                "We could not send your code. Try again in a minute.",
            )
            expect(error.calledWithMatch(/reason=gateway_not_configured/)).to.equal(true)
            const rows = await identityDb
                .select()
                .from(authEmailCodesTable)
                .where(eq(authEmailCodesTable.email, email))
            expect(rows).to.have.length(0)
        })

        it("not set up at all (an SMTP account with no password, no host, or the gateway without its token): an honest answer, the same for every address, reason in the log only", async function () {
            const saved = { ...process.env }
            const log = sinon.stub(console, "error")
            const cases: [string, Record<string, string>, () => SmtpMailWrapper | GatewayMailWrapper][] = [
                [
                    "withheld password",
                    {
                        SMTP_HOST: "smtp.relay.example",
                        SMTP_USER: "relay-user",
                        SMTP_PASS: "",
                        MAIL_TRANSPORT: "smtp",
                    },
                    () => new SmtpMailWrapper(),
                ],
                ["no host", { SMTP_HOST: "", SMTP_USER: "", SMTP_PASS: "" }, () => new SmtpMailWrapper()],
                [
                    "gateway without token",
                    {
                        SMTP_HOST: "smtp.relay.example",
                        SMTP_USER: "relay-user",
                        SMTP_PASS: "",
                        MAIL_TRANSPORT: "gateway",
                    },
                    () => new SmtpMailWrapper(),
                ],
                [
                    "gateway wrapper without token",
                    {},
                    () =>
                        new GatewayMailWrapper({
                            apiUrl: API_URL,
                            token: "",
                            fetchImpl: stubFetch(200, sentResult(), []),
                        }),
                ],
            ]
            try {
                for (const [name, env, make] of cases) {
                    Object.assign(process.env, env)
                    const wrapper = make()
                    setMailWrapperForTests(wrapper)
                    const known = randomEmail()
                    await builtinAuthService
                        .signUpWithPassword({
                            email: known,
                            password: "a-strong-password",
                            siteUrl: SITE_URL,
                        })
                        .catch(() => undefined)
                    const answers: string[] = []
                    for (const attempt of [
                        () => builtinAuthService.sendSignInCode(randomEmail(), SITE_URL),
                        () => builtinAuthService.sendRecoveryCode(known, SITE_URL),
                        () => builtinAuthService.sendRecoveryCode(randomEmail(), SITE_URL),
                        // With no transport at all, tests and the emulator keep their
                        // degraded auto-confirm; a deployed app refuses the sign-up too.
                        ...(wrapper.isConfigured()
                            ? [
                                  () =>
                                      builtinAuthService.signUpWithPassword({
                                          email: randomEmail(),
                                          password: "a-strong-password",
                                          siteUrl: SITE_URL,
                                      }),
                              ]
                            : []),
                    ]) {
                        const error = (await attempt().catch((caught: unknown) => caught)) as RpcError
                        expect(error, name).to.be.instanceOf(RpcError)
                        answers.push(`${error.status}|${error.message}`)
                    }
                    // One answer for every address (whether an account exists or not), and never "try again".
                    expect(new Set(answers).size, `${name}: ${answers.join(" / ")}`).to.equal(1)
                    expect(answers[0]).to.equal(`FAILED_PRECONDITION|${AUTH_MAIL_NOT_SET_UP_MESSAGE}`)
                    expect(answers[0]).to.not.match(/try again/i)
                    // Nothing was stored for an address.
                    const rows = await identityDb
                        .select()
                        .from(authEmailCodesTable)
                        .where(eq(authEmailCodesTable.email, known))
                    expect(rows, name).to.have.length(0)
                }
                expect(
                    log.calledWithMatch(
                        /Sign-in email is not set up: SMTP_USER is set but SMTP_PASS is empty/,
                    ),
                ).to.equal(true)
                expect(log.calledWithMatch(/Sign-in email is not set up: SMTP_HOST is empty/)).to.equal(true)
                expect(
                    log.calledWithMatch(/MAIL_TRANSPORT=gateway but MAIL_API_URL or MAIL_TOKEN is empty/),
                ).to.equal(true)
            } finally {
                for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "MAIL_TRANSPORT"]) {
                    if (saved[key] === undefined) {
                        delete process.env[key]
                    } else {
                        process.env[key] = saved[key]
                    }
                }
            }
        })

        it("a transient failure is still 'try again', not 'not set up'", async function () {
            const saved = { ...process.env }
            try {
                Object.assign(process.env, {
                    SMTP_HOST: "smtp.relay.example",
                    SMTP_USER: "relay-user",
                    SMTP_PASS: "a-password",
                    MAIL_TRANSPORT: "smtp",
                })
                const smtp = new SmtpMailWrapper()
                sinon
                    .stub(smtp, "sendMail")
                    .rejects(Object.assign(new Error("connection reset"), { code: "ECONNRESET" }))
                setMailWrapperForTests(smtp)
                sinon.stub(console, "error")
                await expect(builtinAuthService.sendSignInCode(randomEmail(), SITE_URL)).to.be.rejectedWith(
                    "Try again in a minute",
                )
            } finally {
                for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "MAIL_TRANSPORT"]) {
                    if (saved[key] === undefined) {
                        delete process.env[key]
                    } else {
                        process.env[key] = saved[key]
                    }
                }
            }
        })

        it("never auto-confirms a password sign-up whose confirmation the gateway could not send", async function () {
            setMailWrapperForTests(
                gateway(stubFetch(200, sentResult("failed", "provider_error", "Provider failed."), [])),
            )
            sinon.stub(console, "error")
            const email = randomEmail()

            await expect(
                builtinAuthService.signUpWithPassword({
                    email,
                    password: "a-strong-password",
                    siteUrl: SITE_URL,
                }),
            ).to.be.rejectedWith("We could not send your code")
            const identities = await identityDb
                .select()
                .from(authIdentitiesTable)
                .where(eq(authIdentitiesTable.email, email))
            expect(identities.filter((identity) => identity.emailVerifiedAt !== null)).to.have.length(0)
        })

        it("answers every 'cannot send to this address' case identically: one message, one status, no detail, same timing floor", async function () {
            const refusals: [string, unknown, number][] = [
                [
                    "auth_recipient_not_member",
                    sentResult(
                        "refused",
                        "auth_recipient_not_member",
                        "x@y.example is not a member of this organisation.",
                    ),
                    200,
                ],
                [
                    "recipient_suppressed",
                    sentResult("refused", "recipient_suppressed", "x@y.example is on the suppression list."),
                    200,
                ],
                ["invalid_auth_mail", { error: { code: "invalid_auth_mail", message: "Bad address." } }, 400],
                [
                    "auth_recipient_not_member (http)",
                    { error: { code: "auth_recipient_not_member", message: "Not a member." } },
                    403,
                ],
                // Caps answer exactly like the refusals above: same status,
                // same sentence, same floor (review: no faster, distinct answer).
                [
                    "auth_recipient_rate_limited",
                    sentResult(
                        "refused",
                        "auth_recipient_rate_limited",
                        "Too many sign-in messages to this address in the last hour (limit 10).",
                    ),
                    200,
                ],
                [
                    "auth_hourly_cap_reached",
                    sentResult(
                        "refused",
                        "auth_hourly_cap_reached",
                        "This environment has sent its 5 sign-in messages for this hour.",
                    ),
                    200,
                ],
                [
                    "auth_daily_cap_reached",
                    sentResult(
                        "refused",
                        "auth_daily_cap_reached",
                        "This environment has sent its 25 sign-in messages for today (UTC).",
                    ),
                    200,
                ],
            ]
            const sleeps: number[] = []
            setAuthMailResponseFloorForTests(60_000, async (ms) => void sleeps.push(ms))
            try {
                const answers: string[] = []
                const log = sinon.stub(console, "error")
                for (const [, body, status] of refusals) {
                    setMailWrapperForTests(gateway(stubFetch(status, body, [])))
                    const error = (await builtinAuthService
                        .sendSignInCode(randomEmail(), SITE_URL)
                        .catch((caught: unknown) => caught)) as RpcError
                    expect(error).to.be.instanceOf(RpcError)
                    answers.push(`${error.status}|${error.message}`)
                }
                expect(new Set(answers).size, answers.join("\n")).to.equal(1)
                expect(answers[0]).to.equal(`INVALID_ARGUMENT|${RECIPIENT_REFUSED_MESSAGE}`)
                expect(answers[0]).to.not.match(/member|suppress|organisation|limit|hour|today/i)
                // The reason is kept for the server log only.
                expect(log.calledWithMatch(/reason=auth_recipient_not_member/)).to.equal(true)
                expect(log.calledWithMatch(/reason=recipient_suppressed/)).to.equal(true)
                expect(log.calledWithMatch(/reason=auth_recipient_rate_limited/)).to.equal(true)
                // Each refusal waited out the floor, like a real send does.
                expect(sleeps).to.have.length(refusals.length)
                for (const ms of sleeps) {
                    expect(ms).to.be.greaterThan(59_000)
                }
                sleeps.length = 0
                setMailWrapperForTests(gateway(stubFetch(200, sentResult(), [])))
                await builtinAuthService.sendSignInCode(randomEmail(), SITE_URL)
                expect(sleeps).to.have.length(1)

                // SMTP mode: a relay refusal for the recipient gets the same answer and floor.
                sleeps.length = 0
                const smtp = new FakeMailWrapper()
                sinon
                    .stub(smtp, "sendMail")
                    .rejects(Object.assign(new Error("550 suppressed"), { responseCode: 550 }))
                setMailWrapperForTests(smtp)
                const smtpError = (await builtinAuthService
                    .sendSignInCode(randomEmail(), SITE_URL)
                    .catch((caught: unknown) => caught)) as RpcError
                expect(`${smtpError.status}|${smtpError.message}`).to.equal(answers[0])
                expect(sleeps).to.have.length(1)
            } finally {
                setAuthMailResponseFloorForTests(undefined)
            }
        })

        it("leaves the SMTP path unchanged: the kernel renders the email and reserves its quota", async function () {
            const smtpShaped = new FakeMailWrapper()
            setMailWrapperForTests(smtpShaped)
            const quota = sinon.spy(mailQuotaService, "tryReserveSend")
            const email = randomEmail()

            await builtinAuthService.sendSignInCode(email, SITE_URL)

            expect(quota.calledWith("auth")).to.equal(true)
            expect(smtpShaped.lastMessageTo(email)?.html).to.match(/>\d{6}</)
        })
    })

    describe("templated mail over the gateway", function () {
        const receipt = {
            toEmail: "buyer@example.test",
            templateKey: "purchaseReceipt" as const,
            variables: { productName: "Book", amountLabel: "$1.00", orderReference: "csn_1" },
        }
        const noSender =
            "This environment has no verified mail domain to send from, and Spaceboy has no shared sending address. Add one (needs a paid plan or a published project): `spaceboy mail domains add <domain>`."

        it("returns false for a refusal and reserves no kernel quota", async function () {
            setMailWrapperForTests(
                gateway(stubFetch(200, sentResult("refused", "no_sender_domain", noSender), [])),
            )
            const quota = sinon.spy(mailQuotaService, "tryReserveSend")
            sinon.stub(console, "error")
            const sent = await mailService.sendTemplatedMail(receipt)
            expect(sent).to.equal(false)
            expect(quota.callCount).to.equal(0)
        })

        it("sends no `from` unless MAIL_FROM is set: the gateway picks hello@ on the bound domain", async function () {
            const captured: Captured[] = []
            setMailWrapperForTests(gateway(stubFetch(200, sentResult("sent"), captured)))
            expect(await mailService.sendTemplatedMailOutcome(receipt)).to.equal("sent")
            expect(captured[0]!.body.kind).to.equal("customer")
            expect(captured[0]!.body).to.not.have.property("from")

            const withFrom = createDeployedMailWrapper({
                MAIL_TRANSPORT: "gateway",
                MAIL_API_URL: API_URL,
                MAIL_TOKEN: TOKEN,
                MAIL_FROM: " Shop <desk@mail.shop.example> ",
            })
            const fetchStub = sinon.stub(globalThis, "fetch").callsFake(
                async () =>
                    new Response(JSON.stringify(sentResult("sent")), {
                        status: 200,
                        headers: { "Content-Type": "application/json" },
                    }),
            )
            await withFrom.sendMail({ toEmail: "buyer@example.test", subject: "Receipt", html: "<p>Hi</p>" })
            const body = JSON.parse(String(fetchStub.firstCall.args[1]!.body)) as Record<string, unknown>
            expect(body.from).to.equal("Shop <desk@mail.shop.example>")
        })

        // The three cases, as the gateway answers them (platform docs/mail.md).
        it("(a) development, no mail domain: not sent, and the log names the missing domain and the command", async function () {
            setMailWrapperForTests(
                gateway(stubFetch(200, sentResult("refused", "no_sender_domain", noSender), [])),
            )
            const errors = sinon.stub(console, "error")
            const warnings = sinon.stub(console, "warn")
            expect(await mailService.sendTemplatedMailOutcome(receipt)).to.equal("not_sent")
            expect(errors.callCount).to.equal(1)
            const line = String(errors.firstCall.args[0])
            expect(line).to.contain("reason=no_sender_domain")
            expect(line).to.contain("template=purchaseReceipt")
            expect(line).to.contain("spaceboy mail domains add <domain>")
            expect(line).to.contain("--target development")
            expect(line).to.contain(`detail="${noSender}"`)
            expect(warnings.callCount).to.equal(0)
        })

        it("(b) published, no mail domain: the same refusal; a MAIL_FROM off the bound domain too", async function () {
            const errors = sinon.stub(console, "error")
            setMailWrapperForTests(
                gateway(stubFetch(200, sentResult("refused", "no_sender_domain", noSender), [])),
            )
            expect(await mailService.sendTemplatedMail(receipt)).to.equal(false)
            setMailWrapperForTests(
                gateway(
                    stubFetch(
                        200,
                        sentResult("refused", "from_not_allowed", "This environment may not send from x."),
                        [],
                    ),
                ),
            )
            expect(await mailService.sendTemplatedMailOutcome(receipt)).to.equal("not_sent")
            expect(errors.callCount).to.equal(2)
            expect(String(errors.secondCall.args[0])).to.contain("reason=from_not_allowed")
        })

        it("(c) a verified mail domain bound: sent (or redirected on development, held on production)", async function () {
            setMailWrapperForTests(gateway(stubFetch(200, sentResult("sent"), [])))
            expect(await mailService.sendTemplatedMailOutcome(receipt)).to.equal("sent")
            setMailWrapperForTests(gateway(stubFetch(200, sentResult("redirected"), [])))
            expect(await mailService.sendTemplatedMailOutcome(receipt)).to.equal("sent")
            sinon.stub(console, "info")
            setMailWrapperForTests(gateway(stubFetch(200, sentResult("held", "mode_held", "Held."), [])))
            expect(await mailService.sendTemplatedMailOutcome(receipt)).to.equal("held")
        })

        it("logs any other refusal as a warning with the gateway's sentence", async function () {
            const errors = sinon.stub(console, "error")
            const warnings = sinon.stub(console, "warn")
            setMailWrapperForTests(
                gateway(stubFetch(200, sentResult("refused", "daily_cap_reached", "Cap of 50 reached."), [])),
            )
            expect(await mailService.sendTemplatedMailOutcome(receipt)).to.equal("not_sent")
            expect(errors.callCount).to.equal(0)
            expect(String(warnings.firstCall.args[0])).to.contain(
                'reason=daily_cap_reached detail="Cap of 50 reached."',
            )
        })
    })
})
