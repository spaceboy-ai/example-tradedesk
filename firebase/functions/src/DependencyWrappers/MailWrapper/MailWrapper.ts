/**
 * The repo's boundary with email delivery. Two callers: the auth kernel's
 * emails (sign-in codes, confirmations, recovery) and the mail kernel
 * (Services/Mail), which all other transactional email goes through.
 *
 * Two transports, chosen per environment by the platform
 * (MailTransport.ts): "smtp" (the platform-provisioned SMTP account, the
 * default) and "gateway" (the platform mail gateway, authenticated with the
 * environment's own MAIL_TOKEN; no shared provider credential in the
 * environment). Under the emulator and in tests a fake records messages.
 */

export interface SendMailRequest {
    toEmail: string
    subject: string
    html: string
    /**
     * The plain-text part. Both kernels always supply one (a message with
     * only an HTML part reads worse to spam filters and not at all in a
     * text-only client); optional so an app's own callers keep compiling.
     */
    text?: string
    /**
     * Extra message headers, for the few a template may set
     * (List-Unsubscribe). Routing and identity headers stay the
     * transport's.
     */
    headers?: Record<string, string>
    /**
     * Overrides the deploy-time SMTP_SENDER_* env (live sender-domain
     * changes). Ignored by the gateway transport: the platform decides the
     * sender there.
     */
    sender?: { email: string; name: string }
    /**
     * Names ONE logical email attempt (gateway transport). The gateway keeps
     * the key with the message and never sends one key twice: a repeat of
     * the key is answered with what happened to the first send. Repeat a
     * key only to settle or retry a send that came back unconfirmed
     * (MailGatewayUnconfirmedError) or failed, within the gateway's 23-hour
     * resume window. A held or refused answer is final for its key. A
     * deliberate resend (an operator resend, the next day's retry after a
     * cap, changed content) uses a NEW key, e.g. with a suffix `:2`. Keys
     * are unique per environment for the project's life, so a key built only
     * from database ids can collide after a development database reset;
     * include something that does not repeat (the record's creation time or
     * a stored random part). When absent the gateway transport makes one per
     * call. SMTP ignores it.
     */
    idempotencyKey?: string
}

/** The sign-in email types; the gateway renders each from the project's stored template. */
export type AuthCodeTemplate = "magicLink" | "confirmation" | "recovery"

/**
 * A sign-in email as structured input only: the gateway transport sends
 * this and the platform renders the subject, body, link and sender itself.
 */
export interface SendAuthCodeRequest {
    toEmail: string
    template: AuthCodeTemplate
    /** The six-digit code. */
    code: string
    /** The base64url link token behind the confirmation link. */
    linkToken: string
    /** Where the confirmation link returns to; already validated by the caller. */
    redirectTo?: string
}

export type MailTransportName = "smtp" | "gateway" | "fake"

export interface MailWrapper {
    /**
     * Which transport this is (gateway mode skips the kernel's own quota:
     * the platform counts). Optional so an app's own test doubles keep
     * compiling; absent means SMTP-shaped.
     */
    readonly transport?: MailTransportName
    /** True when a delivery route is configured (SMTP_HOST set, gateway token present, or fake). */
    isConfigured(): boolean
    /**
     * Why this transport cannot send at all as staged (for the server log
     * only), or null when it can try. "Cannot send at all" is a setup
     * fact, the same for every address and every retry: no SMTP host, an
     * SMTP account with no password (the platform no longer hands its
     * shared password to apps), or the gateway asked for without its
     * token. Optional so an app's own test doubles keep compiling.
     */
    setupProblem?(): string | null
    /**
     * Sends one message. Resolving means it was accepted: it went (void or
     * "delivered") or the gateway holds it ("held": accepted, not
     * delivered). Throws when it was not sent (MailGatewaySendError for a
     * gateway refusal) and when the gateway could not confirm it either way
     * (MailGatewayUnconfirmedError, a MailGatewaySendError subclass carrying
     * the idempotency key: it may have been sent).
     */
    sendMail(request: SendMailRequest): Promise<MailDelivery | void>
    /**
     * Present only on the gateway transport: where an earlier send stands,
     * by its idempotency key. Read-only.
     */
    sendStatus?(idempotencyKey: string): Promise<MailSendStatus>
    /**
     * Present only on the gateway transport: sign-in mail rendered by the
     * platform from structured input. When absent, the auth kernel renders
     * the email itself and calls sendMail (today's SMTP path).
     */
    sendAuthCode?(request: SendAuthCodeRequest): Promise<void>
}

/**
 * What a transport reports for one send it accepted. "delivered": it went
 * (handed to the provider). "held": the gateway accepted it and did not
 * deliver it (the environment's mail is held). A send it could not confirm
 * throws MailGatewayUnconfirmedError instead.
 */
export type MailDelivery = "delivered" | "held"

/** Where one earlier send stands at the gateway (GET /sends on the platform, docs/mail.md). */
export interface MailSendStatus {
    status: "accepted" | "delivered" | "held" | "refused" | "failed" | "unknown"
    id: string | null
    idempotencyKey: string | null
    state: string | null
    reason: string | null
    message: string | null
}
