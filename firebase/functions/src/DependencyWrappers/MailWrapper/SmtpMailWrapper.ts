import type { Transporter } from "nodemailer"
import { RpcError } from "../../Utils/RpcError.js"
import { suppressTestIdentityMail } from "../../Services/Identity/TestIdentityEmail.js"
import { MailWrapper, SendMailRequest } from "./MailWrapper.js"

/**
 * The real SMTP sender, used in deployed environments. The account is
 * injected by the platform at deploy time (SMTP_* env vars); when SMTP_HOST
 * is empty the auth service runs in degraded mode (code sign-in and
 * password sign-up are refused; nothing auto-confirms outside the emulator
 * and tests) and this wrapper is never asked to send.
 */
export class SmtpMailWrapper implements MailWrapper {
    readonly transport = "smtp" as const
    private transporter: Transporter | undefined

    setupProblem(): string | null {
        const env = process.env
        if ((env.SMTP_HOST ?? "") === "") {
            return "SMTP_HOST is empty: no mail transport is staged for this environment"
        }
        if ((env.MAIL_TRANSPORT ?? "").trim().toLowerCase() === "gateway") {
            return "MAIL_TRANSPORT=gateway but MAIL_API_URL or MAIL_TOKEN is empty, and SMTP is the only route left"
        }
        if ((env.SMTP_USER ?? "") !== "" && (env.SMTP_PASS ?? "") === "") {
            return (
                "SMTP_USER is set but SMTP_PASS is empty: the platform does not give this environment its shared mail password. " +
                "Sign-in mail needs the platform mail gateway (MAIL_TRANSPORT=gateway), which the platform stages for a kernel " +
                'whose kernel-contract.json lists "mail-gateway-transport"; check the deploy\'s SIGN_IN_MAIL_KERNEL_TOO_OLD notice'
            )
        }
        return null
    }

    isConfigured(): boolean {
        const host = process.env.SMTP_HOST
        return host !== undefined && host !== ""
    }

    async sendMail(request: SendMailRequest): Promise<void> {
        if (suppressTestIdentityMail(request.toEmail, "SmtpMailWrapper")) {
            return
        }
        if (!this.isConfigured()) {
            throw new RpcError(
                "FAILED_PRECONDITION",
                "Email delivery is not configured for this environment (SMTP_HOST is empty).",
            )
        }
        const senderEmail = request.sender?.email ?? process.env.SMTP_SENDER_EMAIL ?? ""
        const senderName = request.sender?.name ?? process.env.SMTP_SENDER_NAME ?? ""
        await (
            await this.getTransporter()
        ).sendMail({
            from: senderName !== "" ? `"${senderName}" <${senderEmail}>` : senderEmail,
            // A structured address is never re-parsed as a list or a named address.
            to: { name: "", address: request.toEmail },
            subject: request.subject,
            html: request.html,
            ...(request.text !== undefined ? { text: request.text } : {}),
            ...(request.headers !== undefined ? { headers: request.headers } : {}),
        })
    }

    // nodemailer loads on the first send, not at function cold start.
    private async getTransporter(): Promise<Transporter> {
        if (this.transporter === undefined) {
            const { default: nodemailer } = await import("nodemailer")
            const port = Number(process.env.SMTP_PORT ?? "587")
            this.transporter = nodemailer.createTransport({
                host: process.env.SMTP_HOST,
                port,
                secure: port === 465,
                auth: {
                    user: process.env.SMTP_USER,
                    pass: process.env.SMTP_PASS,
                },
            })
        }
        return this.transporter
    }
}
