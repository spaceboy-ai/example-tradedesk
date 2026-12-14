import { describe, expect, it } from "vitest"
import { projectDocumentTitle, withDocumentTitle } from "../../src/Dev/documentTitle"

const html = "<html><head><title>Spaceboy</title></head><body></body></html>"

describe("projectDocumentTitle", () => {
    it("prefers the manifest's marketing.siteName", () => {
        expect(projectDocumentTitle({ marketing: { siteName: " Guestbook " } }, "Env Name")).toBe("Guestbook")
    })

    it("falls back to VITE_APP_NAME, then to nothing", () => {
        expect(projectDocumentTitle({ marketing: { pages: [] } }, "Env Name")).toBe("Env Name")
        expect(projectDocumentTitle({ marketing: { siteName: "" } }, "")).toBeUndefined()
        expect(projectDocumentTitle(undefined, undefined)).toBeUndefined()
    })
})

describe("withDocumentTitle", () => {
    it("replaces the placeholder title with the project's name, escaped", () => {
        expect(withDocumentTitle(html, "Tom & <Jerry>")).toBe(
            "<html><head><title>Tom &amp; &lt;Jerry&gt;</title></head><body></body></html>",
        )
    })

    it("leaves the document alone when the project has no name", () => {
        expect(withDocumentTitle(html, undefined)).toBe(html)
    })
})
