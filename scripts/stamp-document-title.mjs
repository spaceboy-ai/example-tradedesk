// Keeps web/app/index.html's pre-hydration <title> in step with the
// project's name (repobot.project.json marketing.siteName).
//
// Why a committed stamp as well as the build-time one (web/app/vite.config.ts,
// projectDocumentTitlePlugin): the platform's deployer restores cached web
// bundles for unchanged web trees and re-stamps their <title> from THIS file
// (it is the one value the bundle cache key ignores), so a project whose
// index.html still carries the starter placeholder was served titled
// "Spaceboy" whenever a deploy reused a bundle. Only the placeholder is ever
// replaced: a title someone set (the setup flow, the owner) is never touched.
//
// Runs from `npm run codegen` (so from check:all). No siteName, no change.
//
// Usage: node scripts/stamp-document-title.mjs [repoRoot]

import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

export const PLACEHOLDER_TITLE = "Spaceboy"

/** @returns {string} the document with the placeholder title replaced, or unchanged */
export function stampDocumentTitle(html, manifest) {
    const siteName =
        typeof manifest?.marketing?.siteName === "string" ? manifest.marketing.siteName.trim() : ""
    if (siteName === "") return html
    const escaped = siteName.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    return html.replace(`<title>${PLACEHOLDER_TITLE}</title>`, () => `<title>${escaped}</title>`)
}

function main() {
    const repoRoot = process.argv[2] ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
    const indexPath = path.join(repoRoot, "web", "app", "index.html")
    const manifestPath = path.join(repoRoot, "repobot.project.json")
    if (!existsSync(indexPath) || !existsSync(manifestPath)) return
    let manifest
    try {
        manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
    } catch {
        return
    }
    const html = readFileSync(indexPath, "utf8")
    const stamped = stampDocumentTitle(html, manifest)
    if (stamped !== html) {
        writeFileSync(indexPath, stamped)
        console.log(
            `[stamp-document-title] web/app/index.html titled "${manifest.marketing.siteName.trim()}".`,
        )
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main()
}
