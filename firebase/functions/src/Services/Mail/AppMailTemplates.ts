// YOUR APP'S OWN FILE. The kernel ships it empty and a kernel refresh never
// overwrites it (it is left out of src/Services/.pristine-manifest.json).
// Add your app's emails here, not in MailTemplates.ts (the kernel's own
// registry, refreshed with the kernel). docs/mail.md#your-own-emails.

import type { HtmlMailTemplate, MailTemplate } from "./MailTemplates.js"

/**
 * The app's email templates, merged with the kernel's into the one registry
 * `mailService.sendTemplatedMail({ toEmail, templateKey, variables })` sends
 * from. A key the kernel already uses is an error (it does not compile, and
 * loading the registry throws): pick another name.
 *
 * ```ts
 * welcomeAboard: {
 *     subject: "Welcome to {{teamName}}",
 *     content: {
 *         headline: "You are in",
 *         paragraphs: ["**{{inviterName}}** added you to **{{teamName}}**."],
 *         button: { label: "Open the team", url: "{{teamUrl}}" },
 *         reason: "You received this because {{inviterName}} entered this address.",
 *     },
 * },
 * ```
 */
export const appMailTemplates = {} satisfies Record<string, MailTemplate | HtmlMailTemplate>

/**
 * Invented values for every template above (nothing real), used to render it
 * for the snapshot test and design review (`npm run design:shoot`). A
 * template without a sample does not compile.
 */
export const appMailSamples: Record<keyof typeof appMailTemplates, Record<string, string>> = {}
