import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
    KERNEL_PAGE_IMPORTS,
    readBuildTemplateScope,
    scopeAppEntrySource,
    type BuildTemplateScope,
} from "../../dev/scopeTemplatePages"

const appDir = path.resolve(__dirname, "../..")
const repoRoot = path.resolve(appDir, "../..")
const appSource = readFileSync(path.join(appDir, "src/App.tsx"), "utf8")
const routerSource = readFileSync(path.join(appDir, "src/Config/Router.ts"), "utf8")

/** The real repo's pack roots, with `activePackKey` as the active pack. */
function scopeFor(activePackKey: string): BuildTemplateScope {
    const base = readBuildTemplateScope(repoRoot)
    const catalog = JSON.parse(
        readFileSync(path.join(repoRoot, "packs", activePackKey, "catalog.json"), "utf8"),
    ) as { homeViewDir?: string }
    const activeTemplateRoot = catalog.homeViewDir?.replace(/^web\/app\//, "")
    return { ...base, enabled: true, reason: "scoped", activePackKey, activeTemplateRoot }
}

function lazyImportFor(componentName: string, source: string): string | undefined {
    const match = new RegExp(
        `const\\s+${componentName}\\s*=\\s*lazy\\(\\(\\)\\s*=>\\s*import\\("([^"]+)"\\)\\)`,
    ).exec(source)
    return match?.[1]
}

function isStubbed(componentName: string, source: string): boolean {
    return new RegExp(`const\\s+${componentName}\\s*=\\s*ScopedTemplatePageStub`).test(source)
}

describe("build-time template scoping", () => {
    it("keeps the payments checkout journey when the active pack is not a selling pack", () => {
        // The rideshare trial: PAYMENTS declared, active pack `auth`.
        const scoped = scopeAppEntrySource(appSource, scopeFor("auth"))
        expect(scoped).toBeDefined()
        for (const page of ["TestCheckoutPage", "CheckoutSuccessPage", "CheckoutCancelledPage"]) {
            expect(isStubbed(page, scoped ?? ""), page).toBe(false)
            expect(lazyImportFor(page, scoped ?? ""), page).toBeDefined()
        }
    })

    it("never scopes a kernel page, whichever pack is active", () => {
        const packKeys = readdirSync(path.join(repoRoot, "packs"), { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name)
            .filter((key) => {
                try {
                    const catalog = JSON.parse(
                        readFileSync(path.join(repoRoot, "packs", key, "catalog.json"), "utf8"),
                    ) as { homeViewDir?: unknown }
                    return typeof catalog.homeViewDir === "string"
                } catch {
                    return false
                }
            })
        expect(packKeys.length).toBeGreaterThan(0)
        for (const key of packKeys) {
            const scoped = scopeAppEntrySource(appSource, scopeFor(key)) ?? appSource
            for (const importPath of KERNEL_PAGE_IMPORTS) {
                expect(scoped.includes(`import("${importPath}")`), `${importPath} with pack ${key}`).toBe(
                    true,
                )
            }
        }
    })

    it("lists every page routed on the payments kernel's checkout journey paths", () => {
        // The routes PaymentsService hands out; each must resolve to a kept page.
        for (const [routeKey, pathValue] of [
            ["checkoutTest", "/checkout/test"],
            ["checkoutSuccess", "/checkout/success"],
            ["checkoutCancelled", "/checkout/cancelled"],
        ] as const) {
            expect(routerSource).toContain(`${routeKey}: { path: "${pathValue}" }`)
            const route = new RegExp(
                `path=\\{routes\\.${routeKey}\\.path\\}\\s+element=\\{<([A-Za-z0-9_]+)`,
            ).exec(appSource)
            expect(route, routeKey).not.toBeNull()
            const importPath = lazyImportFor(route?.[1] ?? "", appSource)
            expect(importPath && KERNEL_PAGE_IMPORTS.has(importPath), `${routeKey} -> ${importPath}`).toBe(
                true,
            )
        }
    })
})
