import assert from "node:assert/strict"
import { test } from "node:test"
import { stampDocumentTitle } from "./stamp-document-title.mjs"

const html = "<head><title>Spaceboy</title></head>"

test("the placeholder title becomes the project's name, escaped", () => {
    assert.equal(
        stampDocumentTitle(html, { marketing: { siteName: "Guest & Book" } }),
        "<head><title>Guest &amp; Book</title></head>",
    )
})

test("no site name, no change", () => {
    assert.equal(stampDocumentTitle(html, { marketing: { pages: [] } }), html)
    assert.equal(stampDocumentTitle(html, {}), html)
})

test("a title someone already set is never replaced", () => {
    const owned = "<head><title>Acme Portal</title></head>"
    assert.equal(stampDocumentTitle(owned, { marketing: { siteName: "Guestbook" } }), owned)
})
