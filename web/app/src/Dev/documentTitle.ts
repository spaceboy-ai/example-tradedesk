/**
 * The pre-hydration `<title>` of index.html (vite.config.ts,
 * projectDocumentTitle plugin). The committed index.html carries a
 * placeholder title; pages that render `PageMeta` replace it after hydration,
 * but app pages without one (the sign-in page, dashboard destinations) kept
 * the placeholder, so every deployed project's tab read "Spaceboy". The
 * project's name is `repobot.project.json` `marketing.siteName` (stamped at
 * project create), else the VITE_APP_NAME env variable - the same order
 * BrandMark resolves. With neither set the placeholder stays.
 *
 * Pure and separately importable so it is unit-testable without booting Vite.
 */
export function projectDocumentTitle(manifest: unknown, envAppName: string | undefined): string | undefined {
    const marketing = (manifest as { marketing?: { siteName?: unknown } } | null | undefined)?.marketing
    const siteName = typeof marketing?.siteName === "string" ? marketing.siteName.trim() : ""
    if (siteName !== "") return siteName
    const fromEnv = envAppName?.trim() ?? ""
    return fromEnv !== "" ? fromEnv : undefined
}

/** Replaces the document's first `<title>` with the given text, HTML-escaped. */
export function withDocumentTitle(html: string, title: string | undefined): string {
    if (title === undefined) return html
    const escaped = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    return html.replace(/<title>[^<]*<\/title>/, () => `<title>${escaped}</title>`)
}
