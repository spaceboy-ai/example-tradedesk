import { ensureGoogleFonts, googleFamiliesInStack, googleFontsHref } from "@base/design-system"
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

describe("on-demand Google Fonts", () => {
    it("finds catalog families in font stacks, including var() fallbacks", () => {
        expect(googleFamiliesInStack("'Bodoni Moda', 'Didot', serif")).toEqual(["Bodoni Moda"])
        expect(googleFamiliesInStack("var(--pack-font, Sora, system-ui, sans-serif)")).toEqual(["Sora"])
        expect(googleFamiliesInStack("'Inter', ui-sans-serif")).toEqual([])
        expect(googleFamiliesInStack(undefined)).toEqual([])
    })

    it("builds one css2 URL with swap display", () => {
        expect(googleFontsHref(["Sora", "Modak"])).toBe(
            "https://fonts.googleapis.com/css2?family=Modak&family=Sora:wght@400;500;600&display=swap",
        )
        expect(googleFontsHref(["Inter"])).toBeUndefined()
    })

    it("links each family once", () => {
        const before = document.head.querySelectorAll("link[data-google-fonts]").length
        ensureGoogleFonts(["'Caprasimo', serif", "Inter"])
        ensureGoogleFonts(["Caprasimo"])
        const links = document.head.querySelectorAll<HTMLLinkElement>("link[data-google-fonts]")
        expect(links.length).toBe(before + 1)
        expect(links[links.length - 1].href).toContain("family=Caprasimo")
    })

    it("index.html links no Google Fonts stylesheet up front (it would block first paint)", () => {
        const indexHtml = readFileSync(path.resolve(__dirname, "../../index.html"), "utf8")
        expect(indexHtml).not.toMatch(/fonts\.googleapis\.com\/css/)
    })
})
