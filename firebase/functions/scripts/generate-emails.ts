// Writes the app's email brand and its sign-in email templates from the
// repo's own documents, so every email the app sends wears the product's
// name, accent and mark without anyone hand-writing email HTML.
//
// Reads (repo root):
//   repobot.project.json   marketing.siteName      the product's name
//                          marketing.brand.icon    the mark (an image on the app's own site)
//                          email.company           the name in the footer (never an address)
//                          email.mark / .accent    optional overrides
//                          email.ground / .card / .ink / .buttonText / .cardBorder /
//                          .cardBorderWidth / .cardRadius / .buttonRadius   the look (optional)
//                          email.signInTemplates   "manual" leaves repobot.emails.json alone
//   repobot.theme.json     brand.primary / primaryDark   the button colour, light and dark
//                          direction + surfaces.email    the look's defaults, when set
//                          (web/design-system/src/theme/direction.mjs resolveSurfaceTokens)
//   web/app/public/<mark>  the mark's file, checked against the platform's free-plan limits
//
// Writes:
//   firebase/functions/src/Services/Mail/EmailBrand.generated.ts
//   repobot.emails.json    the platform's sign-in template contract (docs/auth-emails.md)
//
// Warns (never fails) when the configured mark would be refused or left out
// by the platform on the free plan, or a colour would not read (it is then
// replaced), saying what to change (email-brand.ts).
//
// Run via `npm run codegen:emails` (also part of `npm run codegen`); the
// output is committed. `--check` writes nothing and exits 1 when the
// committed output is stale.

import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { brandSource, object, resolveBrand, text } from "./email-brand.js"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..")
const publicRoot = path.join(repoRoot, "web/app/public")
const brandPath = path.join(repoRoot, "firebase/functions/src/Services/Mail/EmailBrand.generated.ts")
const templatesPath = path.join(repoRoot, "repobot.emails.json")

type Json = Record<string, unknown>

function readJson(name: string): Json {
    const file = path.join(repoRoot, name)
    if (!existsSync(file)) {
        return {}
    }
    try {
        const parsed: unknown = JSON.parse(readFileSync(file, "utf8"))
        return typeof parsed === "object" && parsed !== null ? (parsed as Json) : {}
    } catch {
        return {}
    }
}

/** A file the site serves, read from web/app/public; never outside it. */
function readPublicAsset(sitePath: string): Uint8Array | undefined {
    const file = path.resolve(publicRoot, `.${sitePath}`)
    if (!file.startsWith(`${publicRoot}${path.sep}`) || !existsSync(file) || !statSync(file).isFile()) {
        return undefined
    }
    return readFileSync(file)
}

async function main(): Promise<void> {
    const check = process.argv.includes("--check")
    const project = readJson("repobot.project.json")
    const { brand, warnings } = resolveBrand(project, readJson("repobot.theme.json"), readPublicAsset)
    for (const warning of warnings) {
        console.warn(`[codegen:emails] warning: ${warning}`)
    }
    const outputs: Array<[file: string, contents: string]> = [[brandPath, brandSource(brand)]]

    if (text(object(project.email).signInTemplates) !== "manual") {
        // Imported here, not at the top: the templates module reads the
        // generated brand, which this run may be about to rewrite.
        const { buildAuthEmailTemplates } =
            await import("../src/Services/Identity/BuiltinAuth/AuthEmailTemplates.js")
        const built = buildAuthEmailTemplates(brand)
        const contract = Object.fromEntries(
            Object.entries(built).map(([type, template]) => [
                type,
                { subject: template.subject, html: template.html },
            ]),
        )
        outputs.push([templatesPath, `${JSON.stringify(contract, null, 4)}\n`])
    }

    const stale = outputs.filter(
        ([file, contents]) => !existsSync(file) || readFileSync(file, "utf8") !== contents,
    )
    if (check) {
        if (stale.length > 0) {
            for (const [file] of stale) {
                console.error(`Stale: ${path.relative(repoRoot, file)}`)
            }
            console.error("Run `npm run codegen:emails` and commit the result.")
            process.exit(1)
        }
        return
    }
    for (const [file, contents] of stale) {
        writeFileSync(file, contents)
        console.info(`Wrote ${path.relative(repoRoot, file)}`)
    }
}

await main()
