import { RpcError } from "../../Utils/RpcError.js"
import { appMailTemplates } from "./AppMailTemplates.js"
import { currentEmailBrand } from "./EmailBrand.js"
import {
    EmailBrand,
    EmailContent,
    cleanValue,
    EmailVariableInvalidError,
    EmailVariableMissingError,
    escapeHtml,
    fillMailbox,
    fillSubject,
    fillUrl,
    renderEmail,
    renderEmailAroundHtml,
} from "./EmailLayout.js"

/**
 * The mail kernel's template registry. A transactional email is a template
 * key plus variables, never inline HTML at the call site. A template is a
 * subject and its content (a headline, sentences, a code or one button, why
 * it was sent); the shared layout (EmailLayout.ts) turns that into the HTML
 * part and the plain-text part, in the app's brand, so every message the app
 * sends looks like the same product. `{{variable}}` placeholders are filled
 * at render time for their context: HTML-escaped in the HTML part, without
 * markup in the plain-text part, on one line in the subject, and
 * percent-encoded in an address (EmailLayout.ts fillUrl), so user- or
 * provider-supplied strings can never inject markup, a header or a link.
 *
 * This file is the kernel's own registry and is refreshed with the kernel.
 * An app adds its emails in AppMailTemplates.ts (its own file, never
 * overwritten); `allMailTemplates` below is both, merged.
 *
 * (Sign-in emails use the same layout but keep the platform's
 * repobot.emails.json contract with Go-template variables and live-config
 * overrides: see Services/Identity/BuiltinAuth/AuthEmailTemplates.ts.)
 */

export interface MailTemplate {
    subject: string
    /** What the message says. The layout, the brand and the plain-text part come from EmailLayout.ts. */
    content: EmailContent
    /**
     * Set on mail a person can do without (announcements, digests), never on
     * mail they need (codes, receipts, invitations): the address or mailbox
     * that stops it. Sent as the List-Unsubscribe header, so mail clients show
     * their own unsubscribe control; say the same in `content.unsubscribe`.
     */
    unsubscribe?: { url?: string; mailto?: string }
}

/**
 * A template still written as an HTML body. It is wrapped in the same layout
 * and gets a plain-text part read from the HTML; write new templates as
 * `content`.
 */
export interface HtmlMailTemplate {
    subject: string
    html: string
}

/** The kernel's own templates. */
export const kernelMailTemplates = {
    /** The payments kernel's receipt, sent when a purchase is ledgered with a buyer email. */
    purchaseReceipt: {
        subject: "Your receipt for {{productName}}",
        content: {
            preheader: "{{amountLabel}} paid for {{productName}}.",
            headline: "Thanks for your purchase",
            paragraphs: ["This confirms your payment for **{{productName}}**."],
            amount: "{{amountLabel}}",
            details: [
                ["Item", "{{productName}}"],
                ["Order reference", "`{{orderReference}}`"],
            ],
            reason: "You received this receipt because this address was given at checkout. Keep it for your records.",
        },
    },
    /** The CFO practice domain's client invite, sent when an advisor invites an email. */
    cfoClientInvite: {
        subject: "{{advisorName}} invited you to {{siteName}}",
        content: {
            preheader: "{{advisorName}} invited you to join {{siteName}} as a client.",
            headline: "{{advisorName}} invited you to {{siteName}}",
            paragraphs: [
                "**{{advisorName}}** uses **{{siteName}}** to keep an eye on their clients' books, and has invited you to join as a client.",
                "Create your account with this email address and connect your accounting software. Your advisor then sees your numbers live: nothing to install, nothing to export.",
            ],
            button: { label: "Create your account", url: "{{signInUrl}}" },
            reason: "You received this because {{advisorName}} entered this address. If you were not expecting it, ignore this email; nothing happens unless you create an account.",
        },
    },
    /** The payments kernel's subscription receipt, sent once when a subscription activates. */
    subscriptionStarted: {
        subject: "Your subscription to {{productName}} has started",
        content: {
            preheader: "{{amountLabel}} per {{intervalLabel}} for {{productName}}.",
            headline: "Your subscription is active",
            paragraphs: ["This confirms your subscription to **{{productName}}**."],
            amount: "{{amountLabel}} / {{intervalLabel}}",
            details: [
                ["Plan", "{{productName}}"],
                ["Order reference", "`{{orderReference}}`"],
            ],
            notes: [
                "You can manage or cancel your subscription any time from your account's billing settings.",
            ],
            reason: "You received this receipt because this address was given at checkout. Keep it for your records.",
        },
    },
} satisfies Record<string, MailTemplate | HtmlMailTemplate>

/**
 * Kernel templates added after projects stopped receiving their own copies of
 * `test/Mail/EmailSamples.ts` and `scripts/render-emails.ts` from the kernel.
 * They are kept out of `allMailTemplates` (whose keys those app-owned files
 * must cover) and reached through `renderMailTemplate` and `sendTemplatedMail`.
 */
export const identityMailTemplates = {
    /** The Identity kernel's team invitation (TeamService.invite): join someone's account. */
    // The subject is fixed: what the inviter typed (their name, the account
    // name) appears only in the body, labelled, already made plain by
    // TeamService (plainLabel: no links, at most 60 characters).
    accountInvitation: {
        subject: "You are invited to join a team on {{siteName}}",
        content: {
            preheader: "Someone using {{siteName}} invited this address to their team.",
            headline: "You are invited to join a team",
            paragraphs: [
                "Someone using **{{siteName}}** invited this address to join their team. Everyone in a team sees the same data.",
                "Invited by (name as they wrote it): {{inviterName}}, {{inviterEmail}}",
                "Team name (as they wrote it): {{accountName}}",
                "Open the link and sign in with this email address to see the invitation before you decide. Joining moves you out of your current account on {{siteName}}. The link works for 14 days.",
            ],
            button: { label: "See the invitation", url: "{{acceptUrl}}" },
            reason: "You received this because someone entered this address on {{siteName}}. If you were not expecting it, ignore this email; nothing happens unless you accept.",
        },
    },
    /**
     * A personal access token was created (AccessTokenService): the security
     * notice that turns a token minted with a stolen session into something
     * the person sees. The token name is the person's own text, shown
     * labelled in the body only.
     */
    accessTokenCreated: {
        subject: "A new access token was created on {{siteName}}",
        content: {
            preheader: "An access token for your {{siteName}} account was just created.",
            headline: "A new access token was created",
            paragraphs: [
                "An access token was just created for your account on **{{siteName}}**. Scripts, bots and other tools use it to act as you.",
                "Name (as entered): {{tokenName}}",
                "Access: {{tokenAccess}}. Expires: {{expiresDate}}.",
                "If you did not create it, revoke it now in Settings, under Access tokens, and change your password.",
            ],
            button: { label: "Review access tokens", url: "{{settingsUrl}}" },
            reason: "You received this because a token was created for your account on {{siteName}}. Every new token sends this notice.",
        },
    },
    /**
     * The account's password was set or changed (BuiltinAuthService
     * updatePassword): the notice that makes a password set from a stolen
     * session visible to the owner. Carries no secret.
     */
    passwordChanged: {
        subject: "Your {{siteName}} password was {{passwordAction}}",
        content: {
            preheader: "The password for your {{siteName}} account was just {{passwordAction}}.",
            headline: "Your password was {{passwordAction}}",
            paragraphs: [
                "The password for your account on **{{siteName}}** was just {{passwordAction}}. Your other devices were signed out.",
                "If you did not do this, reset your password now. Resetting it by email signs out everyone else.",
            ],
            button: { label: "Reset your password", url: "{{resetUrl}}" },
            reason: "You received this because the password of your account on {{siteName}} changed. Every password change sends this notice.",
        },
    },
} satisfies Record<string, MailTemplate>

export type IdentityMailTemplateKey = keyof typeof identityMailTemplates

export type KernelMailTemplateKey = keyof typeof kernelMailTemplates
export type AppMailTemplateKey = keyof typeof appMailTemplates

/** A template key the app declared that the kernel already uses: compiles to `never`, so the assignment below fails. */
type AppKeyCollision = Extract<AppMailTemplateKey, KernelMailTemplateKey>
/** Fails to compile when AppMailTemplates.ts reuses a kernel key: rename the app's template. */
export const appMailTemplateKeysAreOwn: [AppKeyCollision] extends [never] ? true : AppKeyCollision = true

/**
 * The kernel's templates and the app's in one registry. An app key the kernel
 * already uses throws (the type check above catches it first): an app never
 * silently replaces a kernel email, and a kernel refresh that adds a key the
 * app already uses fails loudly instead of changing what the app sends.
 */
export function mergeMailTemplates<
    Kernel extends Record<string, MailTemplate | HtmlMailTemplate>,
    App extends Record<string, MailTemplate | HtmlMailTemplate>,
>(kernel: Kernel, app: App): Kernel & App {
    const taken = Object.keys(app).filter((key) => Object.hasOwn(kernel, key))
    if (taken.length > 0) {
        throw new Error(
            `AppMailTemplates.ts uses ${taken.map((key) => `"${key}"`).join(", ")}, already a kernel mail template key (MailTemplates.ts). Rename the app's template.`,
        )
    }
    return { ...kernel, ...app }
}

/**
 * The kernel's own templates. Kept under its v11 name and meaning so code a
 * kernel refresh does not touch (a project's test/ and scripts/) keeps
 * compiling and behaving as before after an upgrade.
 */
export const mailTemplates = kernelMailTemplates
export type MailTemplateKey = KernelMailTemplateKey

/** Every template the app can send: the kernel's and the app's own (what sendTemplatedMail renders from). */
export const allMailTemplates = mergeMailTemplates(kernelMailTemplates, appMailTemplates)
export type SendableMailTemplateKey = KernelMailTemplateKey | AppMailTemplateKey

/** Everything sendTemplatedMail can send; an app key that reuses an identity key throws here. */
const sendableMailTemplates = mergeMailTemplates(identityMailTemplates, allMailTemplates)

export interface RenderedMail {
    subject: string
    html: string
    /** The plain-text part: every message has one. */
    text: string
    /** Extra message headers (List-Unsubscribe), when the template declares them. */
    headers?: Record<string, string>
}

/**
 * Renders a template: the subject, the HTML part and the plain-text part,
 * with `{{variable}}` placeholders filled. Every placeholder must be
 * supplied: a missing variable is a programming error and throws INTERNAL
 * rather than sending a broken email.
 */
export function renderMailTemplate(
    templateKey: SendableMailTemplateKey | IdentityMailTemplateKey,
    variables: Record<string, string>,
    brand: EmailBrand = currentEmailBrand(),
): RenderedMail {
    return renderMail(
        templateKey,
        (
            sendableMailTemplates as Record<
                SendableMailTemplateKey | IdentityMailTemplateKey,
                MailTemplate | HtmlMailTemplate
            >
        )[templateKey],
        variables,
        brand,
    )
}

/** Renders any template value (the registry's own entries go through renderMailTemplate). */
export function renderMail(
    templateKey: string,
    template: MailTemplate | HtmlMailTemplate,
    variables: Record<string, string>,
    brand: EmailBrand = currentEmailBrand(),
): RenderedMail {
    try {
        const subject = fillSubject(template.subject, variables)
        if ("content" in template) {
            const headers = unsubscribeHeaders(template.unsubscribe, variables)
            return {
                subject,
                ...renderEmail(brand, template.content, variables),
                ...(headers !== undefined ? { headers } : {}),
            }
        }
        // An address in a link or image is filled as an address (encoded, and
        // it must stay http(s)); every other value is escaped text.
        const body = template.html
            .replace(
                /\b(href|src)\s*=\s*"([^"]*\{\{[^"]*)"/gi,
                (_match, attribute: string, address: string) => {
                    return `${attribute}="${escapeHtml(fillUrl(address.replaceAll("&amp;", "&"), variables))}"`
                },
            )
            .replace(/\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g, (_match, name: string) => {
                const replacement = variables[name]
                if (replacement === undefined) {
                    throw new EmailVariableMissingError(name)
                }
                return escapeHtml(cleanValue(replacement))
            })
        return { subject, ...renderEmailAroundHtml(brand, body, { title: subject }) }
    } catch (error) {
        if (error instanceof EmailVariableMissingError) {
            throw new RpcError(
                "INTERNAL",
                `Mail template "${templateKey}" needs variable "${error.variable}" but it was not supplied.`,
            )
        }
        if (error instanceof EmailVariableInvalidError) {
            throw new RpcError(
                "INTERNAL",
                `Mail template "${templateKey}": variable "${error.variable}" does not make a usable address.`,
            )
        }
        throw error
    }
}

function unsubscribeHeaders(
    unsubscribe: MailTemplate["unsubscribe"],
    variables: Record<string, string>,
): Record<string, string> | undefined {
    if (unsubscribe === undefined) {
        return undefined
    }
    const targets: string[] = []
    if (unsubscribe.url !== undefined) {
        targets.push(`<${fillUrl(unsubscribe.url, variables)}>`)
    }
    if (unsubscribe.mailto !== undefined) {
        targets.push(`<mailto:${fillMailbox(unsubscribe.mailto, variables)}>`)
    }
    if (targets.length === 0) {
        return undefined
    }
    return {
        "List-Unsubscribe": targets.join(", "),
        // One-click only means something for an https target that accepts the POST.
        ...(unsubscribe.url !== undefined ? { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : {}),
    }
}
