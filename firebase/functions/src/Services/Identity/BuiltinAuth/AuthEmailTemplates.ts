import { generatedEmailBrand } from "../../Mail/EmailBrand.generated.js"
import {
    cleanSubject,
    cleanValue,
    EmailBrand,
    EmailContent,
    escapeHtml,
    htmlToText,
    plainTextValue,
    renderEmail,
} from "../../Mail/EmailLayout.js"

/**
 * Auth email rendering. Templates keep the established repobot.emails.json
 * contract (Go-template style variables `{{ .Token }}`,
 * `{{ .ConfirmationURL }}`, `{{ .SiteURL }}`, and `{{ .AppName }}`) so
 * existing customized templates keep working. Overrides arrive in the
 * AUTH_EMAIL_TEMPLATES env value as JSON, or as base64-encoded JSON (the
 * platform stamps base64 so the value survives the dotenv/shell transport);
 * sections not overridden fall back to the defaults below.
 *
 * The defaults are the app's one email layout (Services/Mail/EmailLayout.ts)
 * in the app's brand, so a project that never customizes its emails still
 * sends sign-in mail that reads as the product. The committed
 * repobot.emails.json is these same templates, written by
 * `npm run codegen:emails` (docs/auth-emails.md).
 */

export type AuthEmailType = "magicLink" | "confirmation" | "recovery"

export interface AuthEmailTemplate {
    subject: string
    html: string
    /** The plain-text part. A template that has none (an override) gets one read from its HTML. */
    text?: string
}

export interface RenderAuthEmailVariables {
    token: string
    confirmationUrl: string
    siteUrl: string
    /** Resolves {{ .AppName }}: the app's display name for the wordmark. */
    appName?: string
}

/**
 * The brand the sign-in templates are built in. The name is the project's own
 * when its documents carry one, else the `{{ .AppName }}` variable; the mark
 * is served from the app's own site through `{{ .SiteURL }}`.
 */
export function authEmailBrand(brand: Omit<EmailBrand, "siteUrl"> = generatedEmailBrand): EmailBrand {
    return {
        ...brand,
        name: brand.name !== "" ? brand.name : "{{ .AppName }}",
        siteUrl: "{{ .SiteURL }}",
    }
}

/**
 * What each sign-in email says. The code is in the subject as well as the
 * body: it is single-use, expires in ten minutes and is rate-limited, the
 * subject is not logged anywhere by this kernel or stored by the platform's
 * gateway, and a distinct subject keeps mail clients from threading two
 * sign-in emails together and folding the newer code away. Sign-up
 * confirmation is link-only: the app has no code-entry step after sign-up, so
 * a code would strand the user.
 */
export function authEmailContents(
    name: string,
): Record<AuthEmailType, { subject: string; content: EmailContent }> {
    return {
        magicLink: {
            subject: `Your ${name} sign-in code: {{ .Token }}`,
            content: {
                preheader: "Your sign-in code is {{ .Token }}. It expires in 10 minutes.",
                headline: "Your sign-in code",
                paragraphs: [`Enter this code in ${name} to finish signing in. It expires in 10 minutes.`],
                code: "{{ .Token }}",
                button: { label: "Or sign in with this link", url: "{{ .ConfirmationURL }}" },
                reason: `You received this because someone asked to sign in to ${name} with this address. If it was not you, ignore this email; nothing changes.`,
            },
        },
        confirmation: {
            subject: `Confirm your email for ${name}`,
            content: {
                preheader: `One click finishes creating your ${name} account.`,
                headline: "Confirm your email",
                paragraphs: [
                    `Confirm this address to finish creating your ${name} account. You will be signed in automatically.`,
                ],
                button: { label: "Confirm email", url: "{{ .ConfirmationURL }}" },
                reason: `You received this because this address was used to sign up for ${name}. If it was not you, ignore this email; nothing happens unless the address is confirmed.`,
            },
        },
        recovery: {
            subject: `Your ${name} password reset code: {{ .Token }}`,
            content: {
                preheader: "Your password reset code is {{ .Token }}. It expires in 10 minutes.",
                headline: "Reset your password",
                paragraphs: [
                    `Enter this code in ${name} to choose a new password. It expires in 10 minutes.`,
                ],
                code: "{{ .Token }}",
                button: { label: "Or reset it with this link", url: "{{ .ConfirmationURL }}" },
                reason: `You received this because a password reset was asked for this address. If it was not you, ignore this email; your password is unchanged.`,
            },
        },
    }
}

/** The three sign-in templates in a brand: what repobot.emails.json is generated from. */
export function buildAuthEmailTemplates(
    brand: Omit<EmailBrand, "siteUrl"> = generatedEmailBrand,
): Record<AuthEmailType, Required<AuthEmailTemplate>> {
    const resolved = authEmailBrand(brand)
    const contents = authEmailContents(resolved.name)
    const build = (type: AuthEmailType): Required<AuthEmailTemplate> => ({
        subject: contents[type].subject,
        ...renderEmail(resolved, contents[type].content),
    })
    return { magicLink: build("magicLink"), confirmation: build("confirmation"), recovery: build("recovery") }
}

/**
 * The templates used when nothing overrides them. The name stays the
 * `{{ .AppName }}` variable here, so the running environment's own answer
 * (APP_NAME, then the project's name, then the hostname) is what prints.
 */
export const defaultAuthEmailTemplates: Record<AuthEmailType, AuthEmailTemplate> = buildAuthEmailTemplates({
    ...generatedEmailBrand,
    name: "",
})

/** What `npm run codegen:emails` commits to repobot.emails.json: the same templates with the project's name written in. */
let committedTemplates: Record<AuthEmailType, Required<AuthEmailTemplate>> | undefined

/**
 * Resolves the effective template for an email type: the AUTH_EMAIL_TEMPLATES
 * override when present and well-formed, else the kernel default. A malformed
 * override never breaks sign-in — it just falls back.
 */
export function resolveAuthEmailTemplate(type: AuthEmailType): AuthEmailTemplate {
    const raw = process.env.AUTH_EMAIL_TEMPLATES
    if (raw !== undefined && raw !== "") {
        try {
            const parsed = parseTemplatesValue(raw)
            const override = parsed[type]
            if (
                override !== undefined &&
                typeof override.subject === "string" &&
                override.subject.length > 0 &&
                typeof override.html === "string" &&
                override.html.length > 0
            ) {
                return withDefaultText(type, { subject: override.subject, html: override.html })
            }
        } catch {
            // Malformed overrides fall back to defaults.
        }
    }
    return defaultAuthEmailTemplates[type]
}

/**
 * The contract file carries a subject and HTML only. When the HTML is the
 * committed default (the usual case: repobot.emails.json is generated from
 * the same templates), its plain-text part is the default's too.
 */
export function withDefaultText(type: AuthEmailType, template: AuthEmailTemplate): AuthEmailTemplate {
    if (template.text !== undefined) {
        return template
    }
    committedTemplates ??= buildAuthEmailTemplates()
    for (const known of [committedTemplates[type], defaultAuthEmailTemplates[type]]) {
        if (template.html === known.html) {
            return { ...template, text: known.text }
        }
    }
    return template
}

/** Accepts raw JSON or base64-encoded JSON (the platform's transport form). */
function parseTemplatesValue(raw: string): Record<string, Partial<AuthEmailTemplate> | undefined> {
    try {
        return JSON.parse(raw) as Record<string, Partial<AuthEmailTemplate> | undefined>
    } catch {
        return JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as Record<
            string,
            Partial<AuthEmailTemplate> | undefined
        >
    }
}

export function renderAuthEmail(
    template: AuthEmailTemplate,
    variables: RenderAuthEmailVariables,
): { subject: string; html: string; text: string } {
    // Every value is made safe once, for text, then escaped for HTML where it
    // lands in HTML. The app name is free-form (env-provided): one line, no
    // markup, at most 100 characters. The site address comes from
    // APP_BASE_URL or the request's Origin, so it must be a plain http(s)
    // address or it is left out. The code and the link are the kernel's own
    // (the link is relative when AUTH_PUBLIC_URL is unset, as in tests): only
    // line breaks are removed from the link, and it is escaped in HTML.
    const appName = plainTextValue(variables.appName ?? "Your app", 100)
        .replace(/\s+/g, " ")
        .trim()
    const values: Record<string, string> = {
        Token: cleanValue(variables.token, 64),
        ConfirmationURL: cleanValue(variables.confirmationUrl, Infinity).replace(/\s+/g, ""),
        SiteURL: webAddress(variables.siteUrl),
        AppName: appName !== "" ? appName : "Your app",
    }
    const substitute = (value: string, escapeForHtml: boolean): string =>
        value.replace(/\{\{\s*\.(Token|ConfirmationURL|SiteURL|AppName)\s*\}\}/g, (_match, name: string) => {
            const filled = values[name] ?? ""
            return escapeForHtml ? escapeHtml(filled) : filled
        })
    const html = substitute(template.html, true)
    return {
        subject: cleanSubject(substitute(template.subject, false)),
        html,
        text: template.text !== undefined ? substitute(template.text, false) : htmlToText(html),
    }
}

/** A plain http(s) address with no credentials, percent-encoded; anything else is "". */
function webAddress(value: string): string {
    try {
        const url = new URL(value.trim())
        if (
            (url.protocol !== "https:" && url.protocol !== "http:") ||
            url.username !== "" ||
            url.password !== ""
        ) {
            return ""
        }
        // `new URL` percent-encodes what is not legal in an address; a bare origin keeps no trailing slash.
        return url.pathname === "/" && url.search === "" && url.hash === "" && !/\/$/.test(value.trim())
            ? url.origin
            : url.href
    } catch {
        return ""
    }
}
