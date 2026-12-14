import { suppressTestIdentityMail } from "../../Services/Identity/TestIdentityEmail.js"
import { MailDelivery, MailSendStatus, MailWrapper, SendMailRequest } from "./MailWrapper.js"

/**
 * In-memory mail sender for the emulator and tests. Messages are recorded
 * (and logged under the emulator so the sign-in code is visible in the
 * console) instead of delivered.
 */
export class FakeMailWrapper implements MailWrapper {
    readonly transport = "fake" as const
    readonly sentMessages: SendMailRequest[] = []

    isConfigured(): boolean {
        return true
    }

    /**
     * Repeats of an idempotency key, as the gateway sees them: `sameContent`
     * is a replay (answered with the first outcome), otherwise the gateway's
     * 409 idempotency_key_reused, which the gateway transport answers with
     * the first send's outcome too. Nothing is recorded twice either way.
     */
    readonly repeatedKeys: Array<{ idempotencyKey: string; sameContent: boolean }> = []

    async sendMail(request: SendMailRequest): Promise<MailDelivery | void> {
        if (suppressTestIdentityMail(request.toEmail, "FakeMailWrapper")) {
            return
        }
        // Like the gateway: a key it has seen is answered, not sent again.
        const first =
            request.idempotencyKey === undefined
                ? undefined
                : this.sentMessages.find((sent) => sent.idempotencyKey === request.idempotencyKey)
        if (first !== undefined) {
            this.repeatedKeys.push({
                idempotencyKey: request.idempotencyKey!,
                sameContent: contentOf(first) === contentOf(request),
            })
            return "delivered"
        }
        this.sentMessages.push(request)
        if (process.env.NODE_ENV !== "test") {
            console.info(`[FakeMail] to=${request.toEmail} subject="${request.subject}"`)
        }
        return "delivered"
    }

    /** Like the gateway's lookup: delivered when a message with the key was recorded. */
    async sendStatus(idempotencyKey: string): Promise<MailSendStatus> {
        const sent = this.sentMessages.some((message) => message.idempotencyKey === idempotencyKey)
        return {
            status: sent ? "delivered" : "unknown",
            id: null,
            idempotencyKey,
            state: sent ? "sent" : null,
            reason: null,
            message: null,
        }
    }

    /** Test helper: the most recent message sent to an address. */
    lastMessageTo(email: string): SendMailRequest | undefined {
        for (let index = this.sentMessages.length - 1; index >= 0; index -= 1) {
            if (this.sentMessages[index].toEmail === email) {
                return this.sentMessages[index]
            }
        }
        return undefined
    }
}

/** What the gateway compares for a repeated key: the message itself. */
function contentOf(request: SendMailRequest): string {
    return JSON.stringify([
        request.toEmail,
        request.subject,
        request.html,
        request.text ?? null,
        request.headers ?? null,
    ])
}
