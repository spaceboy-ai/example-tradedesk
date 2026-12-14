// Renders every email this app can send, with invented sample data, and
// prints them as JSON: the sign-in emails (repobot.emails.json, what the
// platform sends for the app) and every template in the mail registry: the
// kernel's (Services/Mail/MailTemplates.ts, values from
// test/Mail/EmailSamples.ts) and the app's own (Services/Mail/
// AppMailTemplates.ts, values from its appMailSamples).
// Nothing is sent. `npm run design:shoot` runs this, screenshots each message
// and writes its plain-text part next to the screenshots; `design:check`
// judges them (docs/design/rubric.md, E1-E8).
//
//   tsx scripts/render-emails.ts [--site-url URL] [--brand FILE]
//
// --site-url  the app's address the mark is loaded from (the dev stack).
// --brand     a JSON brand to render in instead of the generated one; the
//             sign-in emails are then rebuilt in it (fixture tests).

import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
    AuthEmailTemplate,
    AuthEmailType,
    buildAuthEmailTemplates,
    renderAuthEmail,
    withDefaultText,
} from "../src/Services/Identity/BuiltinAuth/AuthEmailTemplates.js"
import { generatedEmailBrand } from "../src/Services/Mail/EmailBrand.generated.js"
import type { EmailBrand } from "../src/Services/Mail/EmailLayout.js"
import {
    IdentityMailTemplateKey,
    SendableMailTemplateKey,
    allMailTemplates,
    identityMailTemplates,
    renderMailTemplate,
} from "../src/Services/Mail/MailTemplates.js"
import { sampleMailVariables } from "../test/Mail/EmailSamples.js"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..")

export interface RenderedMessage {
    /** Stable id: the registry key, or `auth-<type>` for a sign-in email. */
    id: string
    kind: "signin" | "registry"
    subject: string
    html: string
    text: string
    /** The one-time code the message must carry in both parts, when it has one. */
    code?: string
}

function option(name: string): string | undefined {
    const index = process.argv.indexOf(`--${name}`)
    return index === -1 ? undefined : process.argv[index + 1]
}

function signInTemplates(brandOverride: boolean, brand: Omit<EmailBrand, "siteUrl">) {
    if (brandOverride) {
        return buildAuthEmailTemplates(brand) as Record<AuthEmailType, AuthEmailTemplate>
    }
    const file = path.join(repoRoot, "repobot.emails.json")
    const committed = existsSync(file)
        ? (JSON.parse(readFileSync(file, "utf8")) as Partial<Record<AuthEmailType, AuthEmailTemplate>>)
        : {}
    const defaults = buildAuthEmailTemplates(brand)
    const types: AuthEmailType[] = ["magicLink", "confirmation", "recovery"]
    return Object.fromEntries(
        types.map((type) => {
            const template = committed[type]
            return [
                type,
                template?.subject && template.html ? withDefaultText(type, template) : defaults[type],
            ]
        }),
    ) as Record<AuthEmailType, AuthEmailTemplate>
}

export function renderAll(
    siteUrl: string,
    brandFile?: string,
): {
    brand: { name: string; mark: EmailBrand["mark"] | null; company: string | null }
    messages: RenderedMessage[]
} {
    const base: Omit<EmailBrand, "siteUrl"> =
        brandFile !== undefined
            ? (JSON.parse(readFileSync(brandFile, "utf8")) as Omit<EmailBrand, "siteUrl">)
            : generatedEmailBrand
    const site = siteUrl.replace(/\/+$/, "")
    const brand: EmailBrand = { ...base, siteUrl: site }
    // What the running app prints when its documents carry no name: the hostname.
    const appName = base.name !== "" ? base.name : new URL(site).hostname
    const messages: RenderedMessage[] = []

    const token = "482913"
    const templates = signInTemplates(brandFile !== undefined, base)
    for (const type of Object.keys(templates) as AuthEmailType[]) {
        const template = templates[type]
        const rendered = renderAuthEmail(template, {
            token,
            // The shape of a real link: the app's own site, a 43-character token.
            confirmationUrl: `${site}/auth/confirm?token=sample-link-token-for-a-rendered-email-0`,
            siteUrl: site,
            appName,
        })
        const carriesCode = /\{\{\s*\.Token\s*\}\}/.test(template.html)
        messages.push({
            id: `auth-${type}`,
            kind: "signin",
            ...rendered,
            ...(carriesCode ? { code: token } : {}),
        })
    }

    const registryTemplates = { ...allMailTemplates, ...identityMailTemplates }
    for (const key of Object.keys(registryTemplates) as (
        SendableMailTemplateKey | IdentityMailTemplateKey
    )[]) {
        const variables = sampleMailVariables[key]
        const rendered = renderMailTemplate(key, variables, { ...brand, name: appName })
        const template = registryTemplates[key] as { content?: { code?: string } }
        const code =
            template.content?.code !== undefined
                ? template.content.code.replace(
                      /\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g,
                      (_m, name: string) => variables[name] ?? "",
                  )
                : undefined
        messages.push({
            id: key,
            kind: "registry",
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            ...(code !== undefined ? { code } : {}),
        })
    }
    return {
        brand: { name: base.name, mark: base.mark ?? null, company: base.company ?? null },
        messages,
    }
}

const isMain =
    process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
    const result = renderAll(option("site-url") ?? "http://localhost:5173", option("brand"))
    process.stdout.write(`${JSON.stringify(result)}\n`)
}
