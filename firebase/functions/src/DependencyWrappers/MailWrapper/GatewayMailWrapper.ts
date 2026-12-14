import { randomUUID } from "node:crypto"
import { RpcError } from "../../Utils/RpcError.js"
import { suppressTestIdentityMail } from "../../Services/Identity/TestIdentityEmail.js"
import {
    MailDelivery,
    MailSendStatus,
    MailWrapper,
    SendAuthCodeRequest,
    SendMailRequest,
} from "./MailWrapper.js"

/** What the gateway answers for one send (docs/mail.md on the platform). */
export interface GatewaySendResult {
    id?: string
    state: "held" | "redirected" | "sent" | "refused" | "failed"
    reason: string | null
    message: string | null
}

/**
 * A send the gateway did not deliver: a refusal (cap, suppression, policy),
 * a provider failure, or the gateway itself unreachable / not configured.
 * `reason` is the gateway's machine-readable reason (or `unreachable`,
 * `http_<status>`); `detail` is its platform-written sentence, safe to show.
 */
export class MailGatewaySendError extends Error {
    constructor(
        readonly reason: string,
        readonly detail: string,
        readonly httpStatus: number,
    ) {
        super(`Mail gateway did not send (${reason}): ${detail}`)
        this.name = "MailGatewaySendError"
    }
}

/**
 * A customer send the gateway may have sent but did not confirm: its answer
 * was lost (timeout, connection dropped, a 5xx after the request arrived)
 * and one status lookup by the idempotency key did not settle it. Not a
 * refusal. It extends MailGatewaySendError so code written before it still
 * treats it as "not confirmed sent" (reason `unconfirmed`); MailService
 * reports it as "unconfirmed". Settle it later with sendStatus(key), or
 * repeat the send under the same key (the gateway never sends a key twice).
 */
export class MailGatewayUnconfirmedError extends MailGatewaySendError {
    constructor(
        readonly idempotencyKey: string,
        detail: string,
    ) {
        super("unconfirmed", detail, 0)
        this.name = "MailGatewayUnconfirmedError"
    }
}

/** 503 codes the gateway answers before deciding anything: definitely not sent. */
const DEFINITE_UNAVAILABLE_CODES = new Set([
    "gateway_not_configured",
    "mail_not_configured",
    "auth_mail_not_configured",
    "mail_intake_not_configured",
])

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>

/**
 * The platform mail gateway transport. Authenticates with this
 * environment's own MAIL_TOKEN (Authorization: Bearer); no provider key or
 * shared SMTP password is ever in the environment. Templated mail goes as
 * kind "customer" with the app's MAIL_FROM as `from` when set, else with no
 * `from`: the gateway then sends from hello@ on the mail domain bound to
 * this environment, and refuses it (`no_sender_domain`) when none is bound.
 * Sign-in mail goes as kind "auth" with structured input only (the gateway
 * renders the stored template, builds the confirmation link and picks the
 * sign-in sender).
 *
 * No blind retries: a lost answer may mean the gateway already sent. Every
 * customer send carries an idempotency key (the caller's, or one made per
 * call), and the gateway never sends one key twice. When the answer may
 * have been lost (our timeout, also while reading the body; a connection
 * reset, aborted or timed out mid-exchange; an HTTP 5xx other than the
 * gateway's own "not configured" answers) or the gateway says the key was
 * already used (409 idempotency_key_reused), the wrapper asks once where
 * that key stands (GET /sends, short timeout). Delivered or held settle it;
 * refused or failed throw MailGatewaySendError as before; anything else
 * (unknown, accepted, the lookup failing or missing on an older platform)
 * throws MailGatewayUnconfirmedError with the key, never a plain refusal.
 * A refused connection or a DNS failure never reached the gateway and
 * throws `unreachable`. Resolving always means the gateway accepted it.
 * Sign-in mail takes no key at the gateway, so its lost answers still throw
 * `unreachable`.
 */
export class GatewayMailWrapper implements MailWrapper {
    readonly transport = "gateway" as const
    private readonly apiUrl: string
    private readonly token: string
    private readonly fetchImpl: FetchLike
    private readonly timeoutMs: number
    private readonly statusTimeoutMs: number
    private readonly from: string

    constructor(options: {
        apiUrl: string
        token: string
        /**
         * The app's own sender for templated mail (MAIL_FROM: "a@b.example"
         * or "Name <a@b.example>", on a mail domain bound to this
         * environment). Empty or absent: no `from`, the gateway picks.
         */
        from?: string
        fetchImpl?: FetchLike
        timeoutMs?: number
        /** The one status lookup after a send timed out (short: it only settles what it can). */
        statusTimeoutMs?: number
    }) {
        this.apiUrl = options.apiUrl.trim().replace(/\/+$/, "")
        this.token = options.token.trim()
        this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init))
        this.timeoutMs = options.timeoutMs ?? 30_000
        this.statusTimeoutMs = options.statusTimeoutMs ?? 5_000
        this.from = (options.from ?? "").trim()
    }

    isConfigured(): boolean {
        return this.apiUrl !== "" && this.token !== ""
    }

    setupProblem(): string | null {
        return this.isConfigured() ? null : "MAIL_API_URL or MAIL_TOKEN is empty"
    }

    async sendMail(request: SendMailRequest): Promise<MailDelivery> {
        if (suppressTestIdentityMail(request.toEmail, "GatewayMailWrapper")) {
            return "delivered"
        }
        // One key per logical send: the caller's, else made here once.
        const idempotencyKey = request.idempotencyKey ?? `kernel:${randomUUID()}`
        const answer = await this.post(
            {
                kind: "customer",
                ...(this.from !== "" ? { from: this.from } : {}),
                to: [request.toEmail],
                subject: request.subject,
                html: request.html,
                ...(request.text !== undefined ? { text: request.text } : {}),
                ...(request.headers !== undefined ? { headers: request.headers } : {}),
                idempotencyKey,
            },
            { settleByKey: idempotencyKey },
        )
        if (answer === "unconfirmed") {
            throw new MailGatewayUnconfirmedError(
                idempotencyKey,
                "The mail gateway did not confirm this send in time; it may have been sent.",
            )
        }
        if (answer.state === "held") {
            return "held"
        }
        if (answer.state === "sent" || answer.state === "redirected") {
            return "delivered"
        }
        throw new MailGatewaySendError(answer.reason ?? answer.state, answer.message ?? "", 200)
    }

    /** Where an earlier send stands at the gateway, by its idempotency key. Read-only. */
    async sendStatus(idempotencyKey: string, timeoutMs = this.statusTimeoutMs): Promise<MailSendStatus> {
        this.assertConfigured()
        let response: Response
        try {
            response = await this.fetchImpl(
                `${this.apiUrl}/sends?idempotencyKey=${encodeURIComponent(idempotencyKey)}`,
                {
                    method: "GET",
                    headers: { Authorization: `Bearer ${this.token}` },
                    redirect: "error",
                    signal: AbortSignal.timeout(timeoutMs),
                },
            )
        } catch (error) {
            throw new MailGatewaySendError(
                "unreachable",
                error instanceof Error ? error.message : String(error),
                0,
            )
        }
        const parsed = (await response.json().catch(() => undefined)) as
            (Partial<MailSendStatus> & { error?: { code?: unknown; message?: unknown } }) | undefined
        if (!response.ok || parsed === undefined || typeof parsed.status !== "string") {
            const error = parsed?.error
            throw new MailGatewaySendError(
                typeof error?.code === "string" ? error.code : `http_${response.status}`,
                typeof error?.message === "string"
                    ? error.message
                    : "The mail gateway answered without a status.",
                response.status,
            )
        }
        return {
            status: parsed.status,
            id: parsed.id ?? null,
            idempotencyKey: parsed.idempotencyKey ?? idempotencyKey,
            state: parsed.state ?? null,
            reason: parsed.reason ?? null,
            message: parsed.message ?? null,
        }
    }

    async sendAuthCode(request: SendAuthCodeRequest): Promise<void> {
        if (suppressTestIdentityMail(request.toEmail, "GatewayMailWrapper")) {
            return
        }
        const body: Record<string, unknown> = {
            kind: "auth",
            to: [request.toEmail],
            template: request.template,
            code: request.code,
            linkToken: request.linkToken,
        }
        if (request.redirectTo !== undefined) {
            body.redirectTo = request.redirectTo
        }
        const result = await this.post(body)
        if (result === "unconfirmed" || result.state !== "sent") {
            throw new MailGatewaySendError(
                result === "unconfirmed" ? "unreachable" : (result.reason ?? result.state),
                result === "unconfirmed" ? "" : (result.message ?? ""),
                200,
            )
        }
    }

    private assertConfigured(): void {
        if (!this.isConfigured()) {
            throw new RpcError(
                "FAILED_PRECONDITION",
                "Email delivery is not configured for this environment (MAIL_API_URL or MAIL_TOKEN is empty).",
            )
        }
    }

    /**
     * One POST /send. With `settleByKey`, a send whose answer may have been
     * lost (timeout, connection dropped after the request went) is settled
     * by one status lookup: a known outcome is returned as the gateway's
     * answer, anything else is "unconfirmed". Never sends again.
     */
    private async post(
        body: Record<string, unknown>,
        options: { settleByKey?: string } = {},
    ): Promise<GatewaySendResult | "unconfirmed"> {
        this.assertConfigured()
        let response: Response
        try {
            response = await this.fetchImpl(`${this.apiUrl}/send`, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${this.token}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(body),
                redirect: "error",
                signal: AbortSignal.timeout(this.timeoutMs),
            })
        } catch (error) {
            const detail = errorDetail(error)
            if (options.settleByKey !== undefined && answerMayHaveBeenLost(error)) {
                return this.settle(options.settleByKey, detail)
            }
            throw new MailGatewaySendError("unreachable", detail, 0)
        }
        let parsed: unknown
        try {
            parsed = await response.json()
        } catch (error) {
            // The request arrived; only its answer is missing.
            if (options.settleByKey !== undefined && answerMayHaveBeenLost(error)) {
                return this.settle(options.settleByKey, errorDetail(error))
            }
            parsed = undefined
        }
        if (!response.ok) {
            const error = (parsed as { error?: { code?: unknown; message?: unknown } } | undefined)?.error
            const code = typeof error?.code === "string" ? error.code : `http_${response.status}`
            const message = typeof error?.message === "string" ? error.message : ""
            if (options.settleByKey !== undefined) {
                // The key names this logical email: a 409 means it was used
                // already, so answer with what happened to that send.
                if (response.status === 409 && code === "idempotency_key_reused") {
                    return this.settle(options.settleByKey, message)
                }
                // A 5xx may come after the gateway decided (or sent), except
                // its own "not configured" answers, given before anything.
                if (response.status >= 500 && !DEFINITE_UNAVAILABLE_CODES.has(code)) {
                    return this.settle(options.settleByKey, `${code}: ${message}`)
                }
            }
            throw new MailGatewaySendError(code, message, response.status)
        }
        const result = parsed as Partial<GatewaySendResult> | undefined
        if (result === undefined || typeof result.state !== "string") {
            throw new MailGatewaySendError(
                "invalid_response",
                "The mail gateway answered without a state.",
                response.status,
            )
        }
        return {
            id: result.id,
            state: result.state,
            reason: result.reason ?? null,
            message: result.message ?? null,
        }
    }

    /** After a lost answer: one status lookup; a settled outcome, else "unconfirmed". */
    private async settle(idempotencyKey: string, detail: string): Promise<GatewaySendResult | "unconfirmed"> {
        let known: MailSendStatus | undefined
        try {
            known = await this.sendStatus(idempotencyKey)
        } catch {
            known = undefined
        }
        if (known?.status === "delivered") {
            return { id: known.id ?? undefined, state: "sent", reason: null, message: null }
        }
        if (known?.status === "held" || known?.status === "refused" || known?.status === "failed") {
            return {
                id: known.id ?? undefined,
                state: known.status,
                reason: known.reason,
                message: known.message,
            }
        }
        // Not a refusal: the gateway may have sent it (or still be sending).
        // The caller gets MailGatewayUnconfirmedError with the key.
        console.warn(
            `[Mail] the mail gateway did not confirm a send in time; it may have been sent. ` +
                `idempotencyKey=${idempotencyKey} status=${known?.status ?? "lookup_failed"} detail=${detail}`,
        )
        return "unconfirmed"
    }
}

/** Error codes (undici / Node sockets) of a connection that was up and then lost mid-exchange. */
const LOST_ANSWER_CODES = new Set([
    "ECONNRESET",
    "ECONNABORTED",
    "ETIMEDOUT",
    "EPIPE",
    "UND_ERR_SOCKET",
    "UND_ERR_HEADERS_TIMEOUT",
    "UND_ERR_BODY_TIMEOUT",
    "UND_ERR_CLOSED",
    "UND_ERR_ABORTED",
])

/**
 * Whether a failed fetch (or body read) may have reached the gateway, so
 * the message may have been sent: our own timeout or abort, or a
 * connection that was up and then dropped. A refused connection or a DNS
 * failure (ECONNREFUSED, ENOTFOUND, EAI_AGAIN) never reached it.
 */
export function answerMayHaveBeenLost(error: unknown): boolean {
    for (let current: unknown = error, depth = 0; current instanceof Error && depth < 4; depth++) {
        if (
            current.name === "TimeoutError" ||
            current.name === "AbortError" ||
            current.name === "SocketError"
        ) {
            return true
        }
        const code = (current as { code?: unknown }).code
        if (typeof code === "string" && LOST_ANSWER_CODES.has(code)) {
            return true
        }
        current = (current as { cause?: unknown }).cause
    }
    return false
}

function errorDetail(error: unknown): string {
    if (!(error instanceof Error)) {
        return String(error)
    }
    const cause = (error as { cause?: unknown }).cause
    return cause instanceof Error && cause.message !== ""
        ? `${error.message} (${cause.message})`
        : error.message
}
