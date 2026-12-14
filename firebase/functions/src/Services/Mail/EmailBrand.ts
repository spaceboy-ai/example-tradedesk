import { generatedEmailBrand } from "./EmailBrand.generated.js"
import type { EmailBrand } from "./EmailLayout.js"

/**
 * The brand every email this app sends wears: the product's name, its accent,
 * its mark, the company name in the footer and, when set, its look (page,
 * card, ink, button text, card border and corners).
 *
 * The committed values come from the repo's own documents (the name, mark
 * and look from repobot.project.json, the accent and the look's defaults from
 * repobot.theme.json's brand and design direction) through
 * `npm run codegen:emails`; see docs/mail.md#the-brand. What only the running
 * environment knows is filled in here: the site's address (a mark given as a
 * path is served from the app's own site) and the name for an app whose
 * documents carry none.
 */
export function currentEmailBrand(env: NodeJS.ProcessEnv = process.env, siteUrl?: string): EmailBrand {
    const base = [env.APP_BASE_URL, siteUrl].find((candidate) => candidate !== undefined && candidate !== "")
    return {
        ...generatedEmailBrand,
        name: appDisplayName(env, siteUrl),
        ...(base !== undefined ? { siteUrl: base.replace(/\/+$/, "") } : {}),
    }
}

/**
 * The app's name in email: APP_NAME when the environment sets one, else the
 * project's own name (repobot.project.json), else the app's hostname (deploy
 * base URL, falling back to the request's site URL), which is practically
 * always available in a real deploy.
 */
export function appDisplayName(env: NodeJS.ProcessEnv = process.env, siteUrl?: string): string {
    const appName = env.APP_NAME
    if (appName !== undefined && appName !== "") {
        return appName
    }
    if (generatedEmailBrand.name !== "") {
        return generatedEmailBrand.name
    }
    for (const candidate of [env.APP_BASE_URL, siteUrl]) {
        if (candidate !== undefined && candidate !== "") {
            try {
                return new URL(candidate).hostname
            } catch {
                // Try the next candidate.
            }
        }
    }
    return "Your app"
}
