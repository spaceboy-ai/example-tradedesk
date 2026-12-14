import { expect } from "chai"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
    AuthEmailType,
    buildAuthEmailTemplates,
    renderAuthEmail,
} from "../../src/Services/Identity/BuiltinAuth/AuthEmailTemplates.js"
import { generatedEmailBrand } from "../../src/Services/Mail/EmailBrand.generated.js"
import { htmlToText, renderEmail } from "../../src/Services/Mail/EmailLayout.js"
import {
    kernelMailTemplates,
    allMailTemplates,
    identityMailTemplates,
    IdentityMailTemplateKey,
    SendableMailTemplateKey,
    renderMail,
    renderMailTemplate,
    RenderedMail,
} from "../../src/Services/Mail/MailTemplates.js"
import { sampleAuthVariables, sampleBrand, sampleMailVariables, unbrandedSample } from "./EmailSamples.js"

/**
 * What every email this app sends must be, checked on every message type:
 * the registry's templates and the three sign-in emails.
 *
 * Each one is also pinned as a snapshot (test/Mail/snapshots/*.html and
 * *.txt, rendered in a fixed sample brand with invented values), so a change
 * to the layout or to a message's words shows up in review as a diff of the
 * email itself. After an intended change, rewrite them with
 * `UPDATE_EMAIL_SNAPSHOTS=1 npm test` and look at the result before
 * committing.
 */

const snapshotDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "snapshots")
const authTypes: AuthEmailType[] = ["magicLink", "confirmation", "recovery"]

interface Sample {
    name: string
    rendered: RenderedMail
    /** Addresses the message must carry, in both parts. */
    links: string[]
    /** A one-time code the message must show, in both parts. */
    code?: string
}

function registrySamples(): Sample[] {
    const templates = { ...allMailTemplates, ...identityMailTemplates }
    return (Object.keys(templates) as (SendableMailTemplateKey | IdentityMailTemplateKey)[]).map((key) => {
        const variables = sampleMailVariables[key]
        const template = templates[key] as { content?: { button?: { url: string }; code?: string } }
        const fillIn = (value: string): string =>
            value.replace(
                /\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g,
                (_match, name: string) => variables[name] ?? "",
            )
        return {
            name: key,
            rendered: renderMailTemplate(key, variables, sampleBrand),
            links: template.content?.button !== undefined ? [fillIn(template.content.button.url)] : [],
            ...(template.content?.code !== undefined ? { code: fillIn(template.content.code) } : {}),
        }
    })
}

function authSamples(): Sample[] {
    const { siteUrl: _siteUrl, ...brand } = sampleBrand
    const templates = buildAuthEmailTemplates(brand)
    return authTypes.map((type) => ({
        name: `auth-${type}`,
        rendered: renderAuthEmail(templates[type], sampleAuthVariables),
        links: [sampleAuthVariables.confirmationUrl],
        ...(type === "confirmation" ? {} : { code: sampleAuthVariables.token }),
    }))
}

function allSamples(): Sample[] {
    return [...registrySamples(), ...authSamples()]
}

/** A street address or a US postal line: never printed in an email (company name only). */
const STREET_ADDRESS =
    /\b\d{1,6}\s+(?:[A-Z][A-Za-z]+\s+){1,3}(?:Street|St|Avenue|Ave|Drive|Dr|Road|Rd|Boulevard|Blvd|Lane|Ln|Court|Ct|Way|Place|Pl|Highway|Hwy|Suite|Ste)\b\.?|\b(?:P\.?\s?O\.?\s+Box)\s+\d+|\b[A-Z][a-z]+,\s+[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/

describe("Email design", function () {
    describe("every message type", function () {
        for (const sample of allSamples()) {
            describe(sample.name, function () {
                const { html, text, subject } = sample.rendered

                it("matches its snapshot (HTML and plain text)", function () {
                    const files: Array<[string, string]> = [
                        [`${sample.name}.html`, html],
                        [`${sample.name}.txt`, `Subject: ${subject}\n\n${text}`],
                    ]
                    for (const [file, actual] of files) {
                        const snapshotPath = path.join(snapshotDir, file)
                        if (process.env.UPDATE_EMAIL_SNAPSHOTS === "1") {
                            mkdirSync(snapshotDir, { recursive: true })
                            writeFileSync(snapshotPath, actual)
                            continue
                        }
                        expect(
                            existsSync(snapshotPath),
                            `missing snapshot ${file}: run UPDATE_EMAIL_SNAPSHOTS=1 npm test`,
                        ).to.equal(true)
                        expect(
                            actual,
                            `${file} changed: look at it, then UPDATE_EMAIL_SNAPSHOTS=1 npm test`,
                        ).to.equal(readFileSync(snapshotPath, "utf8"))
                    }
                })

                it("has a real plain-text part that says the same thing", function () {
                    expect(text.trim().length).to.be.greaterThan(40)
                    expect(text).to.not.match(/<[a-z][^>]*>/i)
                    expect(text).to.not.contain("{{")
                    // The headline opens both parts.
                    const headline = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)
                    expect(headline, "the HTML part has one headline").to.not.equal(null)
                    expect(text.split("\n")[0]).to.equal(htmlToText(headline![1]).trim())
                    // And both end with who sent it.
                    expect(text).to.contain(`${sampleBrand.name} · ${sampleBrand.company}`)
                })

                it("carries its links and code in both parts", function () {
                    for (const link of sample.links) {
                        expect(html).to.contain(`href="${link.replaceAll("&", "&amp;")}"`)
                        expect(text).to.contain(link)
                    }
                    if (sample.code !== undefined) {
                        // One element with nothing but the code: a double-click selects it whole.
                        expect(html).to.contain(`>${sample.code}</span>`)
                        expect(text).to.contain(`\n    ${sample.code}\n`)
                    }
                })

                it("prints no street address anywhere", function () {
                    expect(html).to.not.match(STREET_ADDRESS)
                    expect(text).to.not.match(STREET_ADDRESS)
                    expect(subject).to.not.match(STREET_ADDRESS)
                })

                it("is built to survive mail clients", function () {
                    expect(html.startsWith("<!doctype html>")).to.equal(true)
                    // Inbox preview text, hidden in the message.
                    expect(html).to.match(/<div style="display:none[^"]*">[^<]{12,}/)
                    // Light and dark are both declared.
                    expect(html).to.contain(`<meta name="color-scheme" content="light dark">`)
                    // No web fonts, scripts, forms or remote stylesheets.
                    expect(html).to.not.match(/<link\b|<script\b|<form\b|@import|@font-face|url\(/i)
                    // The only image is the mark, with the product's name beside it as text.
                    const images = html.match(/<img\b[^>]*>/g) ?? []
                    expect(images.length).to.be.at.most(1)
                    for (const image of images) {
                        expect(image).to.match(/\balt="/)
                        expect(image).to.match(/\bwidth="\d+"/)
                        expect(image).to.contain(`src="${sampleBrand.siteUrl}/brand/icon.png"`)
                    }
                    expect(html).to.contain(`>${sampleBrand.name}</span>`)
                    // Nothing left unfilled.
                    expect(html).to.not.contain("{{")
                    expect(subject).to.not.contain("{{")
                    expect(subject.length).to.be.lessThan(120)
                })
            })
        }
    })

    describe("the brand", function () {
        const content = {
            headline: "Hello",
            paragraphs: ["A sentence."],
            button: { label: "Open", url: "https://app.example.test/open" },
            reason: "You received this because of a test.",
        }

        it("needs no image and no company to read as the product", function () {
            const { html, text } = renderEmail(unbrandedSample, content)
            expect(html).to.not.contain("<img")
            expect(html).to.contain(`>${unbrandedSample.name}</span>`)
            expect(text).to.contain(`\n${unbrandedSample.name}\n`)
        })

        it("puts the accent on the button, with text that contrasts", function () {
            const light = renderEmail({ name: "Pale", accent: "#7cc4ff" }, content).html
            expect(light).to.contain(`bgcolor="#7cc4ff"`)
            expect(light).to.match(/class="em-button-label"[^>]*color:#141416/)
            const dark = renderEmail({ name: "Ink", accent: "#111111" }, content).html
            expect(dark).to.contain(`bgcolor="#111111"`)
            expect(dark).to.match(/class="em-button-label"[^>]*color:#ffffff/)
            // An accent too dark to see on a dark card is swapped in dark mode.
            expect(dark).to.contain(".em-button{background:#f4f4f5!important}")
        })

        it("falls back to a neutral button when the accent is not a colour", function () {
            const html = renderEmail({ name: "Odd", accent: "javascript:alert(1)" }, content).html
            expect(html).to.not.contain("javascript:")
            expect(html).to.contain(`bgcolor="#141416"`)
        })

        it("does not say the same name twice in the footer", function () {
            const { text } = renderEmail(
                { name: "Fieldnote", accent: "#111111", company: "Fieldnote, Inc." },
                content,
            )
            expect(text.trimEnd().endsWith("\nFieldnote, Inc.")).to.equal(true)
        })

        it("committed for this project has no street address in it", function () {
            expect(JSON.stringify(generatedEmailBrand)).to.not.match(STREET_ADDRESS)
        })
    })

    describe("values from outside", function () {
        it("are escaped, and cannot open bold or code marks", function () {
            const rendered = renderMail(
                "sample",
                {
                    subject: "Hello {{who}}",
                    content: {
                        headline: "Hello {{who}}",
                        paragraphs: ["**{{who}}** wrote `{{what}}`."],
                        reason: "A test.",
                    },
                },
                { who: `<img src=x onerror=1> **bold**`, what: "`tick`" },
                sampleBrand,
            )
            expect(rendered.html).to.not.contain("<img src=x")
            expect(rendered.html).to.contain("&lt;img src=x onerror=1&gt; **bold**")
            expect(rendered.subject).to.equal("Hello <img src=x onerror=1> **bold**")
            // No markup reaches the plain-text part; the words do.
            expect(rendered.text).to.contain(" **bold** wrote `tick`.")
            expect(rendered.text).to.not.contain("<img")
        })

        it("cannot break out of a link", function () {
            const { html } = renderMail(
                "sample",
                {
                    subject: "s",
                    content: { headline: "h", button: { label: "Open", url: "{{url}}" }, reason: "A test." },
                },
                { url: `https://app.example.test/"><script>x</script>` },
                sampleBrand,
            )
            expect(html).to.not.contain("<script>")
            // An address is percent-encoded as an address, then escaped as HTML.
            expect(html).to.contain(`href="https://app.example.test/%22%3E%3Cscript%3Ex%3C/script%3E"`)
        })

        it("print a short address under the button, never a long one (design:check E4)", function () {
            const render = (url: string) =>
                renderMail(
                    "sample",
                    {
                        subject: "s",
                        content: {
                            headline: "h",
                            button: { label: "Open", url: "{{url}}" },
                            reason: "A test.",
                        },
                    },
                    { url },
                    sampleBrand,
                )
            const short = "https://app.example.test/signin"
            expect(render(short).html).to.contain(`>${short}</a>`)
            const long = `https://app.example.test/auth/confirm?token=${"a".repeat(43)}`
            const rendered = render(long)
            expect(rendered.html).to.not.contain(`>${long}</a>`)
            expect(rendered.html).to.contain(`href="${long}"`)
            expect(rendered.text).to.contain(long)
        })
    })

    describe("a template still written as HTML", function () {
        it("gets the same layout and a plain-text part", function () {
            const rendered = renderMail(
                "legacy",
                { subject: "Legacy {{n}}", html: `<h2>Hello</h2><p>Order <a href="{{url}}">{{n}}</a></p>` },
                { n: "A&B", url: "https://app.example.test/o/1" },
                sampleBrand,
            )
            expect(rendered.subject).to.equal("Legacy A&B")
            expect(rendered.html).to.contain(
                `<h2>Hello</h2><p>Order <a href="https://app.example.test/o/1">A&amp;B</a></p>`,
            )
            expect(rendered.html).to.contain(`>${sampleBrand.name}</span>`)
            expect(rendered.text).to.contain("Hello\n\nOrder A&B: https://app.example.test/o/1")
            expect(rendered.text).to.contain(`${sampleBrand.name} · ${sampleBrand.company}`)
        })
    })

    describe("mail a person can do without", function () {
        it("carries List-Unsubscribe and says how to stop it", function () {
            const rendered = renderMail(
                "digest",
                {
                    subject: "This week",
                    content: {
                        headline: "This week",
                        reason: "You received this because you follow the weekly summary.",
                        unsubscribe: "To stop these, turn off the weekly summary in Settings.",
                    },
                    unsubscribe: { url: "https://app.example.test/u/{{token}}", mailto: "stop@example.test" },
                },
                { token: "t0k" },
                sampleBrand,
            )
            expect(rendered.headers).to.deep.equal({
                "List-Unsubscribe": "<https://app.example.test/u/t0k>, <mailto:stop@example.test>",
                "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            })
            expect(rendered.html).to.contain("To stop these, turn off the weekly summary in Settings.")
            expect(rendered.text).to.contain("To stop these, turn off the weekly summary in Settings.")
        })

        it("is not what a code, a receipt or an invitation is", function () {
            // The kernel's own templates; an app's digest may carry it.
            for (const sample of registrySamples().filter((s) =>
                Object.hasOwn(kernelMailTemplates, s.name),
            )) {
                expect(sample.rendered.headers, sample.name).to.equal(undefined)
            }
        })
    })

    describe("the sign-in templates as committed", function () {
        it("keep the platform's contract: a code or a link, within the size cap", function () {
            const templates = buildAuthEmailTemplates()
            for (const type of authTypes) {
                const { subject, html, text } = templates[type]
                expect(html).to.contain("{{ .ConfirmationURL }}")
                expect(text).to.contain("{{ .ConfirmationURL }}")
                expect(html.includes("{{ .Token }}")).to.equal(type !== "confirmation")
                expect(Buffer.byteLength(html, "utf8")).to.be.lessThan(64 * 1024)
                expect(subject.length).to.be.within(1, 200)
            }
        })

        // Whoever wrote the file (the codegen, the platform's setup, a person),
        // what is committed is what gets sent: it holds to the same rules.
        it("in repobot.emails.json carry a way to sign in and no street address", function () {
            const file = path.resolve(
                path.dirname(fileURLToPath(import.meta.url)),
                "..",
                "..",
                "..",
                "..",
                "repobot.emails.json",
            )
            if (!existsSync(file)) {
                this.skip()
            }
            const committed = JSON.parse(readFileSync(file, "utf8")) as Record<
                string,
                { subject: string; html: string } | undefined
            >
            for (const type of authTypes) {
                const template = committed[type]
                if (template === undefined) {
                    continue
                }
                expect(template.html, type).to.match(/\{\{\s*\.(Token|ConfirmationURL)\s*\}\}/)
                expect(template.html, type).to.not.match(STREET_ADDRESS)
                expect(template.subject, type).to.not.match(STREET_ADDRESS)
                expect(Buffer.byteLength(template.html, "utf8"), type).to.be.lessThan(64 * 1024)
            }
        })
    })
})
