/**
 * Which transport a deployed environment sends mail with. The platform
 * stages MAIL_TRANSPORT per environment:
 *
 * - "gateway" AND both MAIL_API_URL and MAIL_TOKEN present: the platform mail
 *   gateway, authenticated with this environment's own token. The platform
 *   no longer stages a shared SMTP password for such an environment.
 * - anything else (unset, "smtp", or "gateway" with the token missing):
 *   exactly today's SMTP path over the platform-staged SMTP_* account.
 *
 * The gateway-without-token case is logged once: it means the platform
 * asked for the gateway but could not compose this environment's token, so
 * SMTP (which then usually has no password either) is the only route left.
 */
export type ResolvedMailTransport = "smtp" | "gateway"

export interface MailTransportEnv {
    MAIL_TRANSPORT?: string
    MAIL_API_URL?: string
    MAIL_TOKEN?: string
}

let warnedGatewayWithoutToken = false

export function resolveMailTransport(env: MailTransportEnv = process.env): ResolvedMailTransport {
    const requested = (env.MAIL_TRANSPORT ?? "").trim().toLowerCase()
    if (requested !== "gateway") {
        return "smtp"
    }
    const apiUrl = (env.MAIL_API_URL ?? "").trim()
    const token = (env.MAIL_TOKEN ?? "").trim()
    if (apiUrl !== "" && token !== "") {
        return "gateway"
    }
    if (!warnedGatewayWithoutToken) {
        warnedGatewayWithoutToken = true
        console.error(
            "[Mail] MAIL_TRANSPORT=gateway but MAIL_API_URL or MAIL_TOKEN is empty; falling back to SMTP. " +
                "Sign-in codes cannot be sent until the platform stages this environment's mail token.",
        )
    }
    return "smtp"
}

/** Test-only: lets the once-only warning fire again. */
export function resetMailTransportWarningForTests(): void {
    warnedGatewayWithoutToken = false
}
