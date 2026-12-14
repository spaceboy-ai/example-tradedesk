import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import type { Plugin } from "vite"

/**
 * Build-time template scoping: a production build replaces the lazy page
 * imports of every INACTIVE pack's View tree with a redirect stub, so the
 * bundle only carries the active pack's pages.
 *
 * Pack View trees also hold a few pages that are not the pack's own: the
 * payments kernel's checkout journey (`/checkout/test`, `/checkout/success`,
 * `/checkout/cancelled`) lives under `src/View/Shop`. Scoping those away left
 * every product whose active pack is not `shop` with a `/checkout/test` URL
 * from `PaymentsService.createCheckoutSession` that redirected to `/`, so a
 * development deploy declaring PAYMENTS had no way to finish a simulated
 * payment. Pages listed in KERNEL_PAGE_IMPORTS are never scoped.
 */

/** Pack View roots that are shared kernel surfaces and are never scoped. */
export const NON_SCOPABLE_TEMPLATE_ROOTS: ReadonlySet<string> = new Set([
    "src/View/LoginPage",
    "src/View/Site",
])

/**
 * Kernel pages that live inside a pack's View tree but belong to a kernel
 * module (import paths exactly as written in App.tsx). They must render
 * whatever pack is active.
 */
export const KERNEL_PAGE_IMPORTS: ReadonlySet<string> = new Set([
    // Payments kernel checkout journey (Router: checkoutTest / checkoutSuccess / checkoutCancelled).
    "./View/Shop/TestCheckoutPage",
    "./View/Shop/CheckoutSuccessPage",
    "./View/Shop/CheckoutCancelledPage",
])

interface PackCatalog {
    key?: unknown
    remixOf?: unknown
    homeViewDir?: unknown
}

export interface BuildTemplateScope {
    enabled: boolean
    reason: string
    activePackKey?: string
    activeTemplateRoot?: string
    templateRoots: ReadonlySet<string>
}

function readJsonFile(filePath: string): unknown {
    return JSON.parse(readFileSync(filePath, "utf8")) as unknown
}

function normalizeTemplateRoot(homeViewDir: string): string | undefined {
    const normalized = homeViewDir.replace(/\\/g, "/").replace(/^\.?\/*/, "")
    const appRelative = normalized.startsWith("web/app/") ? normalized.slice("web/app/".length) : normalized
    return appRelative.startsWith("src/View/") ? appRelative.replace(/\/+$/, "") : undefined
}

function resolveTemplateRoot(
    key: string,
    catalogs: ReadonlyMap<string, PackCatalog>,
    stack: ReadonlySet<string> = new Set(),
): string | undefined {
    const catalog = catalogs.get(key)
    if (!catalog || stack.has(key)) {
        return undefined
    }
    if (typeof catalog.homeViewDir === "string") {
        return normalizeTemplateRoot(catalog.homeViewDir)
    }
    if (typeof catalog.remixOf === "string") {
        return resolveTemplateRoot(catalog.remixOf, catalogs, new Set([...stack, key]))
    }
    return undefined
}

export function readBuildTemplateScope(repoRoot: string): BuildTemplateScope {
    const packsDir = path.resolve(repoRoot, "packs")
    const activePath = path.resolve(packsDir, "active.json")
    let activePackKey: string | undefined
    try {
        const active = readJsonFile(activePath) as { key?: unknown }
        activePackKey = typeof active.key === "string" ? active.key : undefined
    } catch {
        return { enabled: false, reason: "active-pack-unreadable", templateRoots: new Set() }
    }
    if (!activePackKey) {
        return { enabled: false, reason: "active-pack-missing", templateRoots: new Set() }
    }

    const catalogs = new Map<string, PackCatalog>()
    for (const entry of readdirSync(packsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) {
            continue
        }
        const catalogPath = path.resolve(packsDir, entry.name, "catalog.json")
        try {
            const raw = readJsonFile(catalogPath) as PackCatalog
            const key = typeof raw.key === "string" ? raw.key : undefined
            if (key) {
                catalogs.set(key, raw)
            }
        } catch {
            // Ignore missing or invalid catalog files; fallback stays safe.
        }
    }

    const templateRoots = new Set<string>()
    for (const key of catalogs.keys()) {
        const root = resolveTemplateRoot(key, catalogs)
        if (root !== undefined) {
            templateRoots.add(root)
        }
    }

    const activeTemplateRoot = resolveTemplateRoot(activePackKey, catalogs)
    if (!activeTemplateRoot) {
        return {
            enabled: false,
            reason: "active-pack-unresolved",
            activePackKey,
            templateRoots,
        }
    }

    return {
        enabled: true,
        reason: "scoped",
        activePackKey,
        activeTemplateRoot,
        templateRoots,
    }
}

const lazyImportPattern = /const\s+([A-Za-z0-9_]+)\s*=\s*lazy\(\(\)\s*=>\s*import\("(\.\/View\/[^"]+)"\)\)/g

/**
 * Rewrites App.tsx source for a scoped build. Returns undefined when nothing
 * changes. Exported separately from the plugin so tests can run it over the
 * real App.tsx for every pack.
 */
export function scopeAppEntrySource(code: string, scope: BuildTemplateScope): string | undefined {
    if (!scope.enabled) {
        return undefined
    }

    function ownerTemplateRoot(viewImportPath: string): string | undefined {
        const importPath = `src/${viewImportPath.slice("./".length).replace(/\\/g, "/")}`
        let ownerRoot: string | undefined
        for (const candidateRoot of scope.templateRoots) {
            if (importPath === candidateRoot || importPath.startsWith(`${candidateRoot}/`)) {
                if (!ownerRoot || candidateRoot.length > ownerRoot.length) {
                    ownerRoot = candidateRoot
                }
            }
        }
        return ownerRoot
    }

    let transformed = false
    const nextCode = code.replace(lazyImportPattern, (match, componentName: string, importPath: string) => {
        if (KERNEL_PAGE_IMPORTS.has(importPath)) {
            return match
        }
        const root = ownerTemplateRoot(importPath)
        if (
            root === undefined ||
            root === scope.activeTemplateRoot ||
            NON_SCOPABLE_TEMPLATE_ROOTS.has(root)
        ) {
            return match
        }
        transformed = true
        return `const ${componentName} = ScopedTemplatePageStub`
    })
    if (!transformed) {
        return undefined
    }
    const importLine = 'import ScopedTemplatePageStub from "./Config/ScopedTemplatePageStub"'
    if (nextCode.includes(importLine)) {
        return nextCode
    }
    const reactImportNeedle = 'import React, { lazy, Suspense } from "react"'
    if (nextCode.includes(reactImportNeedle)) {
        return nextCode.replace(reactImportNeedle, `${reactImportNeedle}\n${importLine}`)
    }
    return `${importLine}\n${nextCode}`
}

export function scopeTemplatePagesPlugin(scope: BuildTemplateScope, appEntryPath: string): Plugin {
    return {
        name: "scope-template-pages",
        transform(code, id) {
            if (!scope.enabled || path.resolve(id.split("?", 1)[0]) !== appEntryPath) {
                return null
            }
            const nextCode = scopeAppEntrySource(code, scope)
            return nextCode === undefined ? null : { code: nextCode, map: null }
        },
    }
}
