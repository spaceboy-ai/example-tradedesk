import { expect } from "chai"
import { createServer, IncomingMessage, Server, ServerResponse } from "node:http"
import { AddressInfo } from "node:net"
import * as sinon from "sinon"
import {
    answerMayHaveBeenLost,
    FakeMailWrapper,
    FetchLike,
    GatewayMailWrapper,
    MailGatewaySendError,
    MailGatewayUnconfirmedError,
    setMailWrapperForTests,
} from "../../src/DependencyWrappers/MailWrapper/index.js"
import { mailService } from "../../src/Services/Mail/index.js"

const API_URL = "https://mail.platform.example/api"
const TOKEN = "mtk_test_environment_token"
const mail = { toEmail: "buyer@example.test", subject: "Your order is ready", html: "<p>Ready</p>" }

function json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

function sendAnswer(state: string, reason: string | null = null): Record<string, unknown> {
    return {
        id: "mmsg_1",
        state,
        reason,
        message: reason === null ? null : "Why.",
        mode: null,
        deliveredTo: [],
    }
}

function statusAnswer(status: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        status,
        id: status === "unknown" ? null : "mmsg_1",
        idempotencyKey: "k",
        state: null,
        reason: null,
        message: null,
        ...extra,
    }
}

/** A fake gateway: POST /send and GET /sends answered by the given functions; calls recorded. */
function gatewayAnswering(handlers: {
    send: (init: RequestInit) => Promise<Response>
    status?: (init: RequestInit) => Promise<Response>
}): { fetchImpl: FetchLike; calls: string[] } {
    const calls: string[] = []
    const fetchImpl: FetchLike = async (url, init) => {
        const path = new URL(url).pathname.replace(/^\/api/, "")
        calls.push(`${init.method} ${path}`)
        if (init.method === "POST" && path === "/send") {
            return handlers.send(init)
        }
        if (init.method === "GET" && path === "/sends" && handlers.status !== undefined) {
            return handlers.status(init)
        }
        return json(404, {
            error: { http_code: 404, code: "not_found", message: "Unknown mail gateway route." },
        })
    }
    return { fetchImpl, calls }
}

/** Waits until the request's own timeout aborts it (a gateway that never answers in time). */
function neverInTime(init: RequestInit): Promise<Response> {
    return new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal!.reason))
    })
}

function wrapperFor(fetchImpl: FetchLike): GatewayMailWrapper {
    return new GatewayMailWrapper({
        apiUrl: API_URL,
        token: TOKEN,
        fetchImpl,
        timeoutMs: 100,
        statusTimeoutMs: 100,
    })
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
    return promise.then(
        () => expect.fail("expected a rejection"),
        (error: unknown) => error,
    )
}

describe("Mail gateway: a send whose answer is lost is unconfirmed, not refused (8 Dec 2026: 31 s, then sent)", function () {
    afterEach(function () {
        setMailWrapperForTests(undefined)
        sinon.restore()
    })

    describe("GatewayMailWrapper", function () {
        it("a repeated key is one send at a gateway that dedupes", async function () {
            const sent = new Map<string, string>()
            const provider: string[] = []
            const gateway = gatewayAnswering({
                send: async (init) => {
                    const body = JSON.parse(String(init.body)) as { idempotencyKey: string; subject: string }
                    if (!sent.has(body.idempotencyKey)) {
                        sent.set(body.idempotencyKey, body.subject)
                        provider.push(body.idempotencyKey)
                    }
                    return json(200, sendAnswer("sent"))
                },
            })
            const wrapper = wrapperFor(gateway.fetchImpl)
            expect(await wrapper.sendMail({ ...mail, idempotencyKey: "order:1:ready" })).to.equal("delivered")
            expect(await wrapper.sendMail({ ...mail, idempotencyKey: "order:1:ready" })).to.equal("delivered")
            expect(provider).to.deep.equal(["order:1:ready"])
        })

        it("a timeout: one status lookup, then MailGatewayUnconfirmedError with the key; never a second send", async function () {
            const gateway = gatewayAnswering({
                send: neverInTime,
                status: async () => json(200, statusAnswer("unknown")),
            })
            const warn = sinon.stub(console, "warn")
            const error = await rejection(
                wrapperFor(gateway.fetchImpl).sendMail({ ...mail, idempotencyKey: "order:3:ready" }),
            )
            expect(error).to.be.instanceOf(MailGatewayUnconfirmedError)
            expect(error).to.be.instanceOf(MailGatewaySendError) // older catch blocks still see "not confirmed sent"
            expect((error as MailGatewayUnconfirmedError).idempotencyKey).to.equal("order:3:ready")
            expect((error as MailGatewayUnconfirmedError).reason).to.equal("unconfirmed")
            expect(gateway.calls).to.deep.equal(["POST /send", "GET /sends"])
            expect(String(warn.firstCall.args[0])).to.contain("idempotencyKey=order:3:ready")
        })

        it("a timeout the lookup settles: delivered or held resolve, refused and failed throw the reason", async function () {
            for (const [status, outcome] of [
                ["delivered", "delivered"],
                ["held", "held"],
            ] as const) {
                const gateway = gatewayAnswering({
                    send: neverInTime,
                    status: async () => json(200, statusAnswer(status)),
                })
                expect(
                    await wrapperFor(gateway.fetchImpl).sendMail({ ...mail, idempotencyKey: `k-${status}` }),
                ).to.equal(outcome)
            }
            for (const [status, reason] of [
                ["refused", "recipient_suppressed"],
                ["failed", "provider_error"],
            ] as const) {
                const gateway = gatewayAnswering({
                    send: neverInTime,
                    status: async () => json(200, statusAnswer(status, { reason })),
                })
                const error = await rejection(
                    wrapperFor(gateway.fetchImpl).sendMail({ ...mail, idempotencyKey: `k-${status}` }),
                )
                expect(error)
                    .to.be.instanceOf(MailGatewaySendError)
                    .and.not.instanceOf(MailGatewayUnconfirmedError)
                expect((error as MailGatewaySendError).reason).to.equal(reason)
            }
        })

        it("an older gateway without the lookup (404), a failing lookup (5xx) or a slow one: unconfirmed", async function () {
            sinon.stub(console, "warn")
            const lookups: Array<(init: RequestInit) => Promise<Response>> = [
                async () =>
                    json(404, { error: { http_code: 404, code: "not_found", message: "Unknown route." } }),
                async () =>
                    json(500, {
                        error: {
                            http_code: 500,
                            code: "internal",
                            message: "The mail gateway request failed.",
                        },
                    }),
                neverInTime, // never answers; the lookup's own timeout ends it
            ]
            for (const status of lookups) {
                const gateway = gatewayAnswering({ send: neverInTime, status })
                const error = await rejection(
                    wrapperFor(gateway.fetchImpl).sendMail({ ...mail, idempotencyKey: "k" }),
                )
                expect(error).to.be.instanceOf(MailGatewayUnconfirmedError)
                expect(gateway.calls.filter((call) => call === "POST /send")).to.have.length(1)
            }
        })

        it("a 409 on a same-key repeat answers with what happened to that send, not 'not sent'", async function () {
            const reused = async (): Promise<Response> =>
                json(409, {
                    error: {
                        http_code: 409,
                        code: "idempotency_key_reused",
                        message: "This idempotency key was already used for a different message.",
                    },
                })
            const delivered = gatewayAnswering({
                send: reused,
                status: async () => json(200, statusAnswer("delivered")),
            })
            expect(
                await wrapperFor(delivered.fetchImpl).sendMail({ ...mail, idempotencyKey: "order:9:ready" }),
            ).to.equal("delivered")
            expect(delivered.calls).to.deep.equal(["POST /send", "GET /sends"])

            const held = gatewayAnswering({
                send: reused,
                status: async () => json(200, statusAnswer("held")),
            })
            expect(
                await wrapperFor(held.fetchImpl).sendMail({ ...mail, idempotencyKey: "order:9:ready" }),
            ).to.equal("held")

            const refused = gatewayAnswering({
                send: reused,
                status: async () => json(200, statusAnswer("refused", { reason: "daily_cap_reached" })),
            })
            const error = await rejection(
                wrapperFor(refused.fetchImpl).sendMail({ ...mail, idempotencyKey: "order:9:ready" }),
            )
            expect((error as MailGatewaySendError).reason).to.equal("daily_cap_reached")

            sinon.stub(console, "warn")
            const unknown = gatewayAnswering({
                send: reused,
                status: async () => json(200, statusAnswer("accepted")),
            })
            expect(
                await rejection(
                    wrapperFor(unknown.fetchImpl).sendMail({ ...mail, idempotencyKey: "order:9:ready" }),
                ),
            ).to.be.instanceOf(MailGatewayUnconfirmedError)
        })

        it("a 5xx after the request arrived is settled by the lookup; the gateway's own 'not configured' 503 is definite", async function () {
            const internal = gatewayAnswering({
                send: async () =>
                    json(500, {
                        error: {
                            http_code: 500,
                            code: "internal",
                            message: "The mail gateway request failed.",
                        },
                    }),
                status: async () => json(200, statusAnswer("delivered")),
            })
            expect(await wrapperFor(internal.fetchImpl).sendMail({ ...mail, idempotencyKey: "k" })).to.equal(
                "delivered",
            )

            const badGateway = gatewayAnswering({
                send: async () => new Response("upstream error", { status: 502 }),
                status: async () => json(200, statusAnswer("unknown")),
            })
            sinon.stub(console, "warn")
            expect(
                await rejection(wrapperFor(badGateway.fetchImpl).sendMail({ ...mail, idempotencyKey: "k" })),
            ).to.be.instanceOf(MailGatewayUnconfirmedError)

            const notConfigured = gatewayAnswering({
                send: async () =>
                    json(503, {
                        error: {
                            http_code: 503,
                            code: "mail_not_configured",
                            message: "No provider account.",
                        },
                    }),
                status: async () => expect.fail("a definite answer needs no lookup"),
            })
            const error = await rejection(
                wrapperFor(notConfigured.fetchImpl).sendMail({ ...mail, idempotencyKey: "k" }),
            )
            expect(error)
                .to.be.instanceOf(MailGatewaySendError)
                .and.not.instanceOf(MailGatewayUnconfirmedError)
            expect((error as MailGatewaySendError).reason).to.equal("mail_not_configured")
            expect(notConfigured.calls).to.deep.equal(["POST /send"])
        })

        it("classifies undici's error shapes: a dropped connection may have reached the gateway, a refused one did not", function () {
            const fetchFailed = (code: string, name = "Error"): TypeError =>
                new TypeError("fetch failed", {
                    cause: Object.assign(new Error(`socket ${code}`), { code, name }),
                })
            for (const code of [
                "ECONNRESET",
                "ECONNABORTED",
                "ETIMEDOUT",
                "EPIPE",
                "UND_ERR_SOCKET",
                "UND_ERR_HEADERS_TIMEOUT",
                "UND_ERR_BODY_TIMEOUT",
            ]) {
                expect(answerMayHaveBeenLost(fetchFailed(code)), code).to.equal(true)
            }
            expect(
                answerMayHaveBeenLost(
                    new DOMException("The operation was aborted due to timeout", "TimeoutError"),
                ),
            ).to.equal(true)
            for (const code of ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]) {
                expect(answerMayHaveBeenLost(fetchFailed(code)), code).to.equal(false)
            }
            expect(answerMayHaveBeenLost(new TypeError("fetch failed"))).to.equal(false)
        })
    })

    describe("over a real socket (Node's fetch, real undici errors)", function () {
        let server: Server | undefined
        let statusAsked = 0

        async function listen(
            onSend: (request: IncomingMessage, response: ServerResponse) => void,
        ): Promise<string> {
            statusAsked = 0
            server = createServer((request, response) => {
                if (request.method === "GET" && request.url?.startsWith("/sends")) {
                    statusAsked++
                    response.writeHead(200, { "Content-Type": "application/json" })
                    response.end(JSON.stringify(statusAnswer("delivered")))
                    return
                }
                request.resume()
                request.on("end", () => onSend(request, response))
            })
            await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve))
            return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
        }

        afterEach(async function () {
            server?.closeAllConnections()
            await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()))
            server = undefined
        })

        const realWrapper = (apiUrl: string): GatewayMailWrapper =>
            new GatewayMailWrapper({ apiUrl, token: TOKEN, timeoutMs: 300, statusTimeoutMs: 1_000 })

        it("the connection drops after the request arrived: settled by the lookup", async function () {
            const apiUrl = await listen((request) => request.socket.destroy())
            expect(await realWrapper(apiUrl).sendMail({ ...mail, idempotencyKey: "k" })).to.equal("delivered")
            expect(statusAsked).to.equal(1)
        })

        it("headers arrive but the body never finishes in time: settled by the lookup", async function () {
            const apiUrl = await listen((_request, response) => {
                response.writeHead(200, { "Content-Type": "application/json" })
                response.write('{"id":"mmsg_1",')
            })
            expect(await realWrapper(apiUrl).sendMail({ ...mail, idempotencyKey: "k" })).to.equal("delivered")
            expect(statusAsked).to.equal(1)
        })

        it("connection refused never reached the gateway: a definite unreachable, no lookup", async function () {
            const apiUrl = await listen(() => undefined)
            await new Promise<void>((resolve) => server!.close(() => resolve()))
            server = undefined
            const error = await rejection(realWrapper(apiUrl).sendMail({ ...mail, idempotencyKey: "k" }))
            expect(error)
                .to.be.instanceOf(MailGatewaySendError)
                .and.not.instanceOf(MailGatewayUnconfirmedError)
            expect((error as MailGatewaySendError).reason).to.equal("unreachable")
        })
    })

    describe("MailService", function () {
        it("returns unconfirmed as its own value; the boolean stays false, as a timeout was before", async function () {
            const gateway = gatewayAnswering({
                send: neverInTime,
                status: async () => json(200, statusAnswer("unknown")),
            })
            setMailWrapperForTests(wrapperFor(gateway.fetchImpl))
            sinon.stub(console, "warn")
            const request = {
                toEmail: "buyer@example.test",
                templateKey: "purchaseReceipt" as const,
                variables: { productName: "Book", amountLabel: "$1.00", orderReference: "csn_1" },
                idempotencyKey: "receipt:csn_1",
            }
            expect(await mailService.sendTemplatedMailOutcome(request)).to.equal("unconfirmed")
            expect(await mailService.sendTemplatedMail(request)).to.equal(false)
            expect((await mailService.sendStatus("receipt:csn_1"))?.status).to.equal("unknown")
        })
    })

    describe("FakeMailWrapper mirrors the gateway's key rules", function () {
        it("same key and content: a replay; same key, other content: the reused-key path; never recorded twice", async function () {
            const fake = new FakeMailWrapper()
            setMailWrapperForTests(fake)
            expect(await fake.sendMail({ ...mail, idempotencyKey: "order:1:ready" })).to.equal("delivered")
            expect(await fake.sendMail({ ...mail, idempotencyKey: "order:1:ready" })).to.equal("delivered")
            expect(
                await fake.sendMail({ ...mail, subject: "Changed", idempotencyKey: "order:1:ready" }),
            ).to.equal("delivered")
            expect(fake.sentMessages).to.have.length(1)
            expect(fake.repeatedKeys).to.deep.equal([
                { idempotencyKey: "order:1:ready", sameContent: true },
                { idempotencyKey: "order:1:ready", sameContent: false },
            ])
            // A deliberate resend under a new key goes.
            await fake.sendMail({ ...mail, idempotencyKey: "order:1:ready:2" })
            expect(fake.sentMessages).to.have.length(2)
            expect((await fake.sendStatus("order:1:ready")).status).to.equal("delivered")
            expect((await fake.sendStatus("order:2:ready")).status).to.equal("unknown")
        })
    })
})
