import { describe, expect, it } from "vitest"
import { buildWebManifest, themeColor, withManifestLinks } from "../../../design-system/src/theme/webManifest"

describe("buildWebManifest", () => {
    it("names the app from the single name setting and scopes it to the origin root", () => {
        const m = buildWebManifest("Guestbook", { brand: { primary: "#112233" } })
        expect(m.name).toBe("Guestbook")
        expect([m.id, m.start_url, m.scope]).toEqual(["/", "/", "/"])
        expect(m.display).toBe("standalone")
        expect(m.theme_color).toBe("#112233")
    })

    it("falls back to VITE_APP_NAME, then the placeholder, and shortens long names", () => {
        expect(buildWebManifest("Env Name", {}).name).toBe("Env Name")
        expect(buildWebManifest(undefined, undefined).name).toBe("Spaceboy")
        expect(buildWebManifest("A Very Long Application Name", {}).short_name).toBe("A Very Long")
    })

    it("ships 192 and 512 icons and a valid theme colour", () => {
        const m = buildWebManifest(undefined, { brand: { primary: "blue" } })
        expect(m.icons.map((i) => i.sizes)).toEqual(["192x192", "512x512"])
        expect(themeColor({ brand: { primary: "blue" } })).toBe("#1f6feb")
    })
})

describe("withManifestLinks", () => {
    it("adds the link and theme-color once", () => {
        const once = withManifestLinks("<head></head>", "#123456")
        expect(once).toContain('rel="manifest" href="/manifest.webmanifest"')
        expect(once).toContain('name="theme-color" content="#123456"')
        expect(withManifestLinks(once, "#123456")).toBe(once)
    })
})
