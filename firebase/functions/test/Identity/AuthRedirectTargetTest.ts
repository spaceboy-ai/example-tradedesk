import { expect } from "chai"
import { emailLinkRedirectTarget, validatedRedirectTarget } from "../../src/CloudFunctions/Auth.js"

describe("validatedRedirectTarget", function () {
    const appBaseUrl = "https://site.example.com"
    let original: string | undefined

    before(function () {
        original = process.env.APP_BASE_URL
        process.env.APP_BASE_URL = appBaseUrl
    })

    after(function () {
        if (original === undefined) {
            delete process.env.APP_BASE_URL
        } else {
            process.env.APP_BASE_URL = original
        }
    })

    it("defaults to the app origin", function () {
        expect(validatedRedirectTarget(undefined)).to.equal(appBaseUrl)
        expect(validatedRedirectTarget("")).to.equal(appBaseUrl)
    })

    it("keeps pages on the app origin, with their query", function () {
        const target = `${appBaseUrl}/signup?returnTo=%2Foverview`
        expect(validatedRedirectTarget(target)).to.equal(target)
    })

    it("refuses hosts that merely start with the app origin", function () {
        expect(validatedRedirectTarget("https://site.example.com.evil.test/login")).to.equal(appBaseUrl)
        expect(validatedRedirectTarget("https://site.example.comevil.test/")).to.equal(appBaseUrl)
    })

    it("refuses other origins and script-bearing schemes", function () {
        expect(validatedRedirectTarget("https://evil.test/")).to.equal(appBaseUrl)
        expect(validatedRedirectTarget("javascript:alert(1)")).to.equal(appBaseUrl)
        expect(validatedRedirectTarget("data:text/html,hi")).to.equal(appBaseUrl)
    })

    it("allows localhost and native deep links", function () {
        expect(validatedRedirectTarget("http://localhost:5173/login")).to.equal("http://localhost:5173/login")
        expect(validatedRedirectTarget("app://auth-callback")).to.equal("app://auth-callback")
    })

    it("keeps emailed links on the web: deep links fall back to the default", function () {
        const page = `${appBaseUrl}/login?returnTo=%2Foverview`
        expect(emailLinkRedirectTarget(page)).to.equal(page)
        expect(emailLinkRedirectTarget("app://auth-callback")).to.equal(undefined)
        expect(emailLinkRedirectTarget("https://evil.test/")).to.equal(appBaseUrl)
        expect(emailLinkRedirectTarget(undefined)).to.equal(undefined)
    })
})
