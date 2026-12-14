import type { MarketingCta, MarketingShellConfig } from "@ui"

/**
 * A marketing shell for a signed-in visitor: nav and footer links that point
 * at sign-in or sign-up (by path, ignoring any query) become one link into
 * the app, so the chrome never offers "Sign in" to someone who already is.
 * The nav CTA takes the app entry when it was an auth link, and the auth
 * links in a list collapse into a single entry in place of the first one.
 */
export function withSignedInAppEntry(
    shell: MarketingShellConfig | undefined,
    appEntry: MarketingCta,
    authPaths: readonly string[],
): MarketingShellConfig | undefined {
    if (shell === undefined) {
        return undefined
    }
    const isAuthLink = (link: MarketingCta): boolean =>
        link.href !== undefined && authPaths.includes(link.href.split(/[?#]/)[0])

    let nav = shell.nav
    if (nav !== undefined) {
        const { cta, links } = nav.content
        const ctaIsAuth = cta !== undefined && isAuthLink(cta)
        const nextLinks =
            links === undefined
                ? undefined
                : ctaIsAuth
                  ? links.filter((link) => !isAuthLink(link))
                  : collapseAuthLinks(links, appEntry, isAuthLink)
        nav = { ...nav, content: { ...nav.content, links: nextLinks, cta: ctaIsAuth ? appEntry : cta } }
    }

    let footer = shell.footer
    if (footer !== undefined) {
        const { links, columns } = footer.content
        footer = {
            ...footer,
            content: {
                ...footer.content,
                links: links === undefined ? undefined : collapseAuthLinks(links, appEntry, isAuthLink),
                columns: columns?.map((column) => ({
                    ...column,
                    links: collapseAuthLinks(column.links, appEntry, isAuthLink),
                })),
            },
        }
    }
    return { ...shell, nav, footer }
}

/**
 * Whether an access token belongs to an anonymous guest session. Guests
 * still need the sign-in and sign-up links, so they keep the plain chrome.
 * Reads the payload without verifying it; this only picks which links show.
 */
export function isGuestSession(token: string | undefined): boolean {
    const payload = token?.split(".")[1]
    if (payload === undefined || payload === "") {
        return false
    }
    try {
        const padded = payload + "=".repeat((4 - (payload.length % 4)) % 4)
        const claims = JSON.parse(atob(padded.replaceAll("-", "+").replaceAll("_", "/"))) as {
            is_anonymous?: unknown
        }
        return claims.is_anonymous === true
    } catch {
        return false
    }
}

function collapseAuthLinks<Link extends MarketingCta>(
    links: Link[],
    appEntry: MarketingCta,
    isAuthLink: (link: MarketingCta) => boolean,
): Link[] {
    let placed = false
    const result: Link[] = []
    for (const link of links) {
        if (!isAuthLink(link)) {
            result.push(link)
        } else if (!placed) {
            placed = true
            result.push({ ...link, label: appEntry.label, href: appEntry.href, anchor: undefined })
        }
    }
    return result
}
