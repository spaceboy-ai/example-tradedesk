/**
 * The installable web app's manifest (web/app/vite.config.ts, webManifestPlugin):
 * served at /manifest.webmanifest in dev and emitted into the build, so Chrome
 * and Edge offer "Install app" on desktop and Android, and Safari's "Add to
 * Home Screen" gets the name and icon. Name comes from the same single setting
 * as the page title and the native apps (marketing.siteName, else
 * VITE_APP_NAME); colours from repobot.theme.json; icons are the brand
 * favicon set (`npm run brand:generate` rewrites icon-192/512.png).
 *
 * There is deliberately no fetch-handling service worker: nothing is cached,
 * so an authenticated API response can never be served from a cache. The
 * push worker (public/push-service-worker.js) is unrelated and stays.
 *
 * `id`, `start_url` and `scope` are "/" because hosted dev and prod sites are
 * each served at the root of their own origin.
 */
const FALLBACK_NAME = "Spaceboy"
const FALLBACK_COLOR = "#1f6feb"
const HEX = /^#[0-9a-fA-F]{6}$/

export type WebManifest = {
    name: string
    short_name: string
    id: string
    start_url: string
    scope: string
    display: "standalone"
    background_color: string
    theme_color: string
    icons: Array<{ src: string; sizes: string; type: string; purpose: string }>
}

/** The brand's primary colour for the browser chrome, from repobot.theme.json. */
export function themeColor(theme: unknown): string {
    const primary = (theme as { brand?: { primary?: unknown } } | null | undefined)?.brand?.primary
    return typeof primary === "string" && HEX.test(primary.trim()) ? primary.trim() : FALLBACK_COLOR
}

/** `appName` is the app's single name setting, already resolved (web/app/src/Dev/documentTitle.ts). */
export function buildWebManifest(appName: string | undefined, theme: unknown): WebManifest {
    const name = appName ?? FALLBACK_NAME
    const dark = (theme as { mode?: unknown } | null | undefined)?.mode === "dark"
    return {
        name,
        short_name: name.length > 12 ? name.slice(0, 12).trimEnd() : name,
        id: "/",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: dark ? "#0b0b0c" : "#ffffff",
        theme_color: themeColor(theme),
        icons: [
            // The icon art is full-bleed with its mark inside the safe zone,
            // so the same files serve as plain and maskable icons.
            { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any maskable" },
            { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
        ],
    }
}

/** Adds the manifest link and theme-color meta to index.html (idempotent). */
export function withManifestLinks(html: string, color: string): string {
    if (html.includes('rel="manifest"')) return html
    const tags = `<link rel="manifest" href="/manifest.webmanifest" />\n        <meta name="theme-color" content="${color}" />\n    `
    return html.replace("</head>", () => `${tags}</head>`)
}
