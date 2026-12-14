import {
    getMailWrapper,
    MailDelivery,
    MailGatewaySendError,
    MailGatewayUnconfirmedError,
    MailSendStatus,
} from "../../DependencyWrappers/MailWrapper/index.js"
import { suppressTestIdentityMail } from "../Identity/TestIdentityEmail.js"
import { mailQuotaService } from "./MailQuotaService.js"
import { IdentityMailTemplateKey, renderMailTemplate, SendableMailTemplateKey } from "./MailTemplates.js"

/**
 * The mail kernel: transactional email as template key + variables over the
 * shared MailWrapper transport. Domains compose this service (the payments
 * receipt is the exemplar) instead of touching SMTP or building HTML inline.
 *
 * Sandbox/deployed split follows the transport: under the emulator and in
 * tests the FakeMailWrapper records messages instead of delivering them; on a
 * deploy without the EMAIL capability (no SMTP_HOST) sends degrade to a log
 * line and report false, so mail stays best-effort and never fails the
 * calling flow.
 */
class MailService {
    /** True when messages will actually be delivered (or recorded by the fake). */
    isConfigured(): boolean {
        return getMailWrapper().isConfigured()
    }

    /**
     * Renders the template and sends it. Returns true when the message was
     * handed to the transport (or held by the gateway); false in degraded
     * mode (no delivery route), when the daily send quota is exhausted
     * (MailQuotaService, docs/mail.md), when the gateway refused it, and when
     * the gateway could not confirm it ("unconfirmed": it may have been
     * sent; use sendTemplatedMailOutcome with an idempotencyKey to tell).
     * Callers may ignore the answer: transactional mail is best-effort by
     * design.
     */
    async sendTemplatedMail(request: TemplatedMailRequest): Promise<boolean> {
        const outcome = await this.sendTemplatedMailOutcome(request)
        return outcome === "sent" || outcome === "held"
    }

    /**
     * What happened to one templated mail:
     * - "sent": handed over for delivery.
     * - "held": the gateway accepted it and did not deliver it (the
     *   environment's mail is held). Never record it as delivered.
     * - "not_sent": not sent (degraded mode, quota, test persona, or a
     *   gateway refusal; the reason is in the log).
     * - "unconfirmed": the gateway's answer was lost and one status lookup
     *   did not settle it. It may have been sent. Reconcile it later with
     *   sendStatus(key), or repeat the send with the SAME key (the gateway
     *   never sends one key twice). See TemplatedMailRequest.idempotencyKey
     *   for when a new key is right.
     */
    async sendTemplatedMailOutcome(request: TemplatedMailRequest): Promise<MailSendOutcome> {
        // Test personas (development test sessions) never receive mail: a
        // persona's receipt or invite is dropped and logged, not sent.
        if (suppressTestIdentityMail(request.toEmail, "MailService")) {
            return "not_sent"
        }
        const rendered = renderMailTemplate(request.templateKey, request.variables)
        const wrapper = getMailWrapper()
        if (!wrapper.isConfigured()) {
            console.info(
                `[Mail] degraded mode, not sent: template=${request.templateKey} ` +
                    `to=${request.toEmail} subject="${rendered.subject}"`,
            )
            return "not_sent"
        }
        // Quota exhaustion degrades exactly like a missing transport; the
        // warning logs once per day inside the quota service, not per send.
        // The gateway transport skips the kernel's own quota: the platform
        // counts and caps there.
        if (wrapper.transport !== "gateway" && !(await mailQuotaService.tryReserveSend("template"))) {
            return "not_sent"
        }
        let delivery: MailDelivery | void
        try {
            delivery = await wrapper.sendMail({
                toEmail: request.toEmail,
                ...rendered,
                ...(request.idempotencyKey !== undefined ? { idempotencyKey: request.idempotencyKey } : {}),
            })
        } catch (error) {
            // Not a refusal: it may have been sent. Checked before the
            // refusal below (it is a MailGatewaySendError subclass).
            if (error instanceof MailGatewayUnconfirmedError) {
                console.warn(
                    `[Mail] unconfirmed (may have been sent): template=${request.templateKey} ` +
                        `idempotencyKey=${error.idempotencyKey}`,
                )
                return "unconfirmed"
            }
            // A gateway refusal (cap, suppression, policy) degrades like a
            // spent quota: transactional mail stays best-effort.
            if (error instanceof MailGatewaySendError) {
                const detail = error.detail !== "" ? ` detail="${error.detail}"` : ""
                // No sender is a setup fact (the same for every send until
                // fixed), so it is an error naming what to run, not a warning.
                if (SENDER_SETUP_REASONS.has(error.reason)) {
                    console.error(
                        `[Mail] not sent by the mail gateway: template=${request.templateKey} reason=${error.reason}.` +
                            ` ${SENDER_SETUP_HINT}${detail}`,
                    )
                    return "not_sent"
                }
                console.warn(
                    `[Mail] not sent by the mail gateway: template=${request.templateKey} reason=${error.reason}${detail}`,
                )
                return "not_sent"
            }
            throw error
        }
        if (delivery === "held") {
            console.info(`[Mail] held by the mail gateway: template=${request.templateKey}`)
            return "held"
        }
        return "sent"
    }

    /**
     * Where an earlier send stands, by the idempotency key it was sent
     * with: how an app reconciles an "unconfirmed" outcome later. Undefined
     * when the transport cannot say (SMTP). Read-only; never sends.
     */
    async sendStatus(idempotencyKey: string): Promise<MailSendStatus | undefined> {
        const wrapper = getMailWrapper()
        return wrapper.sendStatus === undefined ? undefined : await wrapper.sendStatus(idempotencyKey)
    }
}

export interface TemplatedMailRequest {
    toEmail: string
    templateKey: SendableMailTemplateKey | IdentityMailTemplateKey
    variables: Record<string, string>
    /**
     * Names ONE logical email attempt (gateway transport); store it with the
     * record the mail is about so an "unconfirmed" outcome can be settled
     * later (sendStatus) or retried with the same key, which the gateway
     * never sends twice. Same key only to settle or retry an unconfirmed or
     * failed send within the gateway's 23-hour resume window; a "held" or
     * refused ("not_sent") answer is final for its key. A deliberate resend
     * (operator resend, next day's retry after a cap, changed content) takes
     * a NEW key, e.g. `order:<id>:ready:2`. Keys are unique per environment
     * for the project's life: a key built only from database ids can
     * collide after a development database reset, so add a part that does
     * not repeat (a stored random suffix or the record's creation time).
     */
    idempotencyKey?: string
}

/** Gateway refusals that mean this environment has no sender it may use. */
const SENDER_SETUP_REASONS = new Set(["no_sender_domain", "from_not_allowed"])

/** What the log says to do about them (docs/mail.md, "The sender"). */
export const SENDER_SETUP_HINT =
    "This environment has no mail domain it may send from (or MAIL_FROM is not on one), so no templated mail (receipts, welcome) goes out. " +
    "Add one (needs a paid plan or a published project): `spaceboy mail domains add <domain>`, " +
    "then for development `spaceboy mail domains bind <domain> --target development`. " +
    "Mail then goes from hello@<domain>, or from MAIL_FROM when set. Each refusal is in `spaceboy mail log`."

/** What sendTemplatedMailOutcome reports (see there). */
export type MailSendOutcome = "sent" | "held" | "not_sent" | "unconfirmed"

export const mailService = new MailService()
