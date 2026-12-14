import { expect } from "chai"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { inspectMarkImage, resolveBrand } from "../../scripts/email-brand.js"
import {
    buildAuthEmailTemplates,
    renderAuthEmail,
} from "../../src/Services/Identity/BuiltinAuth/AuthEmailTemplates.js"
import {
    clampMarkSize,
    fillSubject,
    htmlToText,
    markPathProblem,
    MAX_HTML_TO_TEXT_INPUT,
    MAX_SUBJECT_LENGTH,
    MAX_VALUE_LENGTH,
    renderEmail,
} from "../../src/Services/Mail/EmailLayout.js"
import { renderMail } from "../../src/Services/Mail/MailTemplates.js"
import { sampleAuthVariables, sampleBrand } from "./EmailSamples.js"

/**
 * The hardening of the shared email layout after the platform's security
 * review of its sign-in mail (kernel items K1-K5): what the codegen lets
 * through as the mark, the plain-text reader's cost on hostile HTML, how
 * every outside value is made safe for where it lands, and the mark's size.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")

/** The first 24 bytes of a PNG that declares this size, padded to `bytes`. */
function png(width: number, height: number, bytes = 64): Uint8Array {
    const file = new Uint8Array(Math.max(bytes, 24))
    file.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
    new DataView(file.buffer).setUint32(16, width)
    new DataView(file.buffer).setUint32(20, height)
    return file
}

function gif(width: number, height: number): Uint8Array {
    const file = new Uint8Array(32)
    file.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, width & 0xff, width >> 8, height & 0xff, height >> 8])
    return file
}

function jpeg(width: number, height: number): Uint8Array {
    // SOI, an APP0 segment of 16 bytes, then SOF0 with height and width.
    const file = new Uint8Array(40)
    file.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 0)
    file.set([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff], 20)
    return file
}

function brandWithMark(mark: unknown, assets: Record<string, Uint8Array> = {}) {
    return resolveBrand(
        { marketing: { siteName: "Fieldnote" }, email: { mark } },
        {},
        (sitePath) => assets[sitePath],
    )
}

describe("Email hardening", function () {
    describe("K1: the codegen writes only a mark the platform accepts, and says when it would not", function () {
        const refused: Array<[src: string, says: RegExp]> = [
            ["https://cdn.example.test/logo.png", /full address/],
            ["http://app.example.test/logo.png", /full address/],
            ["//cdn.example.test/logo.png", /full address/],
            ["data:image/png;base64,iVBORw0KGgo=", /data: URL/],
            ["/brand/logo.svg", /SVG/],
            ["/brand/logo.png?v=2", /query string/],
            ["/brand/logo.png#x", /query string/],
            ["/brand/logo.webp", /not a \.png/],
            ["/brand/../secret.png", /characters/],
            ["/brand/.hidden.png", /characters/],
            ["/brand/my logo.png", /characters/],
            ["/brand//logo.png", /characters/],
            [`/${"a".repeat(200)}.png`, /longer than 200/],
        ]
        for (const [src, says] of refused) {
            it(`does not write ${JSON.stringify(src.slice(0, 40))} and warns what to change`, function () {
                const { brand, warnings } = brandWithMark({ src })
                expect(brand.mark).to.equal(undefined)
                expect(warnings).to.have.length(1)
                expect(warnings[0]).to.contain("email.mark.src")
                expect(warnings[0]).to.match(says)
                expect(markPathProblem(src)).to.match(says)
            })
        }

        it("writes a plain path, with a leading slash, and no warning for a good file", function () {
            const { brand, warnings } = brandWithMark(
                { src: "brand/email.png" },
                { "/brand/email.png": png(56, 56) },
            )
            expect(warnings).to.deep.equal([])
            expect(brand.mark).to.deep.equal({ src: "/brand/email.png", width: 28, height: 28 })
            for (const accepted of ["/brand/icon.PNG", "/a/b_c~d-e.jpeg", "/x.jpg", "/x.gif"]) {
                expect(markPathProblem(accepted), accepted).to.equal(undefined)
            }
        })

        it("keeps a good path but warns when the gateway would leave the file out", function () {
            const cases: Array<[file: Uint8Array | undefined, says: RegExp]> = [
                [undefined, /not in web\/app\/public/],
                [png(56, 56, 101 * 1024), /at most 100 KB/],
                [png(2048, 2048), /at most 1024 px/],
                [
                    new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`),
                    /not a PNG, JPEG or GIF/,
                ],
                [new TextEncoder().encode(`<!doctype html><title>404</title>`), /not a PNG, JPEG or GIF/],
            ]
            for (const [file, says] of cases) {
                const { brand, warnings } = brandWithMark(
                    { src: "/brand/email.png" },
                    file === undefined ? {} : { "/brand/email.png": file },
                )
                expect(brand.mark?.src).to.equal("/brand/email.png")
                expect(warnings.join(" ")).to.match(says)
            }
        })

        it("holds the app-icon fallback to the same rule", function () {
            const svgIcon = resolveBrand({ marketing: { brand: { icon: "/brand/icon.svg" } } }, {})
            expect(svgIcon.brand.mark).to.equal(undefined)
            expect(svgIcon.warnings[0]).to.contain("marketing.brand.icon")
            const pngIcon = resolveBrand({ marketing: { brand: { icon: "/brand/icon.png" } } }, {}, () =>
                png(1024, 1024, 48 * 1024),
            )
            expect(pngIcon.brand.mark).to.deep.equal({ src: "/brand/icon.png", width: 28, height: 28 })
            expect(pngIcon.warnings).to.deep.equal([])
            expect(
                resolveBrand({ email: { mark: false }, marketing: { brand: { icon: "/i.png" } } }, {}).brand
                    .mark,
            ).to.equal(undefined)
        })

        it("clamps a nonsense or huge size, and sizes a wordmark from its file", function () {
            for (const [width, height] of [
                [Number.NaN, -3],
                ["28", null],
                [0, 0],
            ]) {
                expect(
                    brandWithMark({ src: "/m.png", width, height }, { "/m.png": png(56, 56) }).brand.mark,
                ).to.include({
                    width: 28,
                    height: 28,
                })
            }
            expect(
                brandWithMark({ src: "/m.png", width: 1e9, height: 1e9 }, { "/m.png": png(56, 56) }).brand
                    .mark,
            ).to.include({
                width: 48,
                height: 48,
            })
            const wordmark = brandWithMark({ src: "/w.png", wordmark: true }, { "/w.png": png(480, 96) })
                .brand.mark
            expect(wordmark).to.deep.equal({ src: "/w.png", width: 140, height: 28, wordmark: true })
        })

        it("reads PNG, JPEG and GIF by their bytes, as the gateway does", function () {
            expect(inspectMarkImage(png(56, 40))).to.deep.equal({ type: "png", width: 56, height: 40 })
            expect(inspectMarkImage(gif(30, 20))).to.deep.equal({ type: "gif", width: 30, height: 20 })
            expect(inspectMarkImage(jpeg(300, 200))).to.deep.equal({ type: "jpeg", width: 300, height: 200 })
            expect(inspectMarkImage(png(56, 40).slice(0, 20))).to.equal(undefined)
            expect(inspectMarkImage(new Uint8Array([0xff, 0xd8, 0xff]))).to.equal(undefined)
        })

        it("produces sign-in templates whose only image is {{ .SiteURL }}/<plain path>", function () {
            const { brand } = brandWithMark({ src: "brand/email.png" }, { "/brand/email.png": png(56, 56) })
            for (const template of Object.values(buildAuthEmailTemplates(brand))) {
                const sources = [...template.html.matchAll(/\b(?:src|href|background)="([^"]*)"/g)].map(
                    (m) => m[1],
                )
                expect(sources).to.include("{{ .SiteURL }}/brand/email.png")
                for (const source of sources) {
                    expect(source).to.match(/^\{\{ \.(SiteURL \}\}\/brand\/email\.png|ConfirmationURL \}\})$/)
                }
            }
        })

        it("the layout renders no image for a source the platform would refuse", function () {
            for (const src of [
                "https://cdn.example.test/logo.png",
                "/logo.svg",
                "/logo.png?x=1",
                "data:image/png;base64,AA",
            ]) {
                const { html } = renderEmail(
                    { ...sampleBrand, mark: { src, width: 28, height: 28 } },
                    { headline: "h", reason: "r" },
                )
                expect(html, src).to.not.contain("<img")
                expect(html).to.contain(`>${sampleBrand.name}</span>`)
            }
        })
    })

    describe("K3: htmlToText is linear and bounded", function () {
        const hostile: Array<[string, string]> = [
            ["unclosed tags", "<div ".repeat(16_000)],
            ["unclosed links", '<a href="'.repeat(8_000)],
            ["unclosed styles", "<style>".repeat(10_000)],
            ["unclosed comments", "<!--".repeat(16_000)],
            ["unclosed hidden blocks", '<div style="display:none">x'.repeat(2_500)],
            ["bare angle brackets", "<".repeat(64_000)],
            ["links with no end", '<a href="https://x.test/">x'.repeat(2_500)],
        ]
        for (const [label, html] of hostile) {
            it(`reads 64 KB of ${label} in well under the old 2.5 s`, function () {
                const started = performance.now()
                htmlToText(html)
                // Four times the input costs about four times as much, not sixteen.
                htmlToText(html.repeat(4))
                expect(performance.now() - started).to.be.lessThan(250)
            })
        }

        it("reads at most MAX_HTML_TO_TEXT_INPUT characters, never splitting a pair", function () {
            const emoji = "\u{1F332}"
            const big = `<p>${"a".repeat(MAX_HTML_TO_TEXT_INPUT - 4)}${emoji.repeat(1000)}</p>`
            const text = htmlToText(big)
            expect(text.length).to.be.at.most(MAX_HTML_TO_TEXT_INPUT)
            expect(text).to.not.match(/[\ud800-\udbff](?![\udc00-\udfff])/)
        })

        it("still reads a message the way it did", function () {
            const html =
                `<html><head><title>T</title><style>p{color:red}</style></head><body>` +
                `<div style="display:none;max-height:0">preview</div><!-- note -->` +
                `<h2>Hello &amp; welcome</h2><p>Order <a href="https://x.test/o?a=1&amp;b=2">A&amp;B</a>, ` +
                `<a href='https://x.test/raw'>https://x.test/raw</a></p><ul><li>one</li><li>two</li></ul>` +
                `<table><tr><td>a</td><td>b</td></tr></table>a < b &amp;lt; c<br>end&nbsp;&middot;&nbsp;x</body></html>`
            expect(htmlToText(html)).to.equal(
                "Hello & welcome\n\nOrder A&B: https://x.test/o?a=1&b=2, https://x.test/raw\n\n- one\n\n- two\n\na b\n\na < b &lt; c\nend · x\n",
            )
        })
    })

    describe("K4: every outside value is made safe for where it lands", function () {
        const content = {
            headline: "Hello {{who}}",
            paragraphs: ["From {{who}}."],
            quote: "{{note}}",
            button: { label: "Open", url: "https://app.example.test/orders/{{id}}?ref={{ref}}" },
            reason: "A test.",
        }
        const render = (
            variables: Record<string, string>,
            template: object = { subject: "Order for {{who}}", content },
        ) => renderMail("sample", template as never, variables, sampleBrand)

        it("keeps the subject one clean line of at most MAX_SUBJECT_LENGTH", function () {
            const nasty = "Ann\r\nBcc: x@evil.test\u2028\u0007\u202eTXT.exe\u0085"
            const { subject } = render({ who: nasty, note: "n", id: "1", ref: "r" })
            expect(subject).to.not.match(
                // eslint-disable-next-line no-control-regex -- looking for control characters is the point.
                /[\r\n\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/,
            )
            expect(subject).to.equal("Order for Ann Bcc: x@evil.test TXT.exe")
            const long = fillSubject("{{a}} {{b}}", { a: "x".repeat(500), b: "y".repeat(500) })
            expect(long.length).to.be.at.most(MAX_SUBJECT_LENGTH)
            expect(long.endsWith("…")).to.equal(true)
        })

        it("puts no markup in the plain-text part", function () {
            const { text, html } = render({
                who: "<b>Ann</b> <script>x()</script>",
                note: "<i>hi</i> a < b",
                id: "1",
                ref: "r",
            })
            expect(text).to.contain("Hello Ann x()")
            expect(text).to.contain("> hi a < b")
            expect(text).to.not.match(/<\/?[a-z][^>]*>/i)
            expect(html).to.contain("&lt;b&gt;Ann&lt;/b&gt;")
        })

        it("encodes a value in a path or query as one component", function () {
            const { html, text } = render({ who: "A", note: "n", id: "../admin/x?y#z", ref: "a b&c=d" })
            const address = "https://app.example.test/orders/..%2Fadmin%2Fx%3Fy%23z?ref=a%20b%26c%3Dd"
            expect(text).to.contain(address)
            expect(html).to.contain(`href="${address}"`)
        })

        it("refuses a value that would make the link anything but http(s)", function () {
            const template = {
                subject: "s",
                content: { headline: "h", button: { label: "Open", url: "{{url}}" }, reason: "r" },
            }
            for (const url of [
                "javascript:alert(1)",
                "data:text/html,x",
                "vbscript:x",
                "//evil.test",
                "https://u:p@x.test/",
                "x".repeat(10),
            ]) {
                expect(() => render({ url }, template), url).to.throw(/does not make a usable address/)
            }
            expect(() => render({ url: `https://x.test/${"a".repeat(3000)}` }, template)).to.throw(
                /usable address/,
            )
            const ok = render({ url: "https://x.test/a b" }, template)
            expect(ok.html).to.contain(`href="https://x.test/a%20b"`)
        })

        it("cannot inject a header through List-Unsubscribe", function () {
            const template = {
                subject: "s",
                content: { headline: "h", reason: "r", unsubscribe: "Stop in Settings." },
                unsubscribe: { url: "https://x.test/u/{{token}}", mailto: "{{box}}" },
            }
            const { headers } = render(
                { token: "t\r\nBcc: x@evil.test>", box: "stop@example.test" },
                template,
            )
            expect(headers?.["List-Unsubscribe"]).to.equal(
                "<https://x.test/u/tBcc%3A%20x%40evil.test%3E>, <mailto:stop@example.test>",
            )
            expect(() => render({ token: "t", box: "a@b.test>, <https://evil.test" }, template)).to.throw(
                /usable address/,
            )
        })

        it("cuts a long value without splitting an entity or a surrogate pair", function () {
            const emoji = "\u{1F332}"
            const value = `${"a".repeat(MAX_VALUE_LENGTH - 2)}${emoji}&&&`
            const { html, text } = render({ who: value, note: "n", id: "1", ref: "r" })
            const heading = /<h1[^>]*>Hello ([^<]*)<\/h1>/.exec(html)![1]
            expect(heading.endsWith("…")).to.equal(true)
            expect(heading).to.not.match(/&[a-z#0-9]*…/)
            expect(heading).to.not.contain(emoji.charAt(0) + "…")
            expect(text).to.not.match(/[\ud800-\udbff](?![\udc00-\udfff])/)
        })

        it("in kernel-rendered sign-in mail: the app name and site address cannot carry markup or a header", function () {
            const template = buildAuthEmailTemplates({ ...sampleBrand, name: "" }).magicLink
            const rendered = renderAuthEmail(template, {
                ...sampleAuthVariables,
                appName: "<b>Acme</b>\r\nBcc: x@evil.test",
                siteUrl: `javascript:alert(1)//"><img src=x>`,
            })
            expect(rendered.subject).to.equal(
                `Your Acme Bcc: x@evil.test sign-in code: ${sampleAuthVariables.token}`,
            )
            expect(rendered.html).to.not.contain("javascript:")
            expect(rendered.html).to.not.contain("<b>Acme")
            expect(rendered.text).to.not.match(/<\/?[a-z][^>]*>/i)
            const html = renderAuthEmail(
                { subject: "s", html: `<a href="{{ .SiteURL }}">{{ .AppName }}</a>` },
                {
                    ...sampleAuthVariables,
                    siteUrl: `https://app.example.test/"onmouseover="x`,
                },
            ).html
            expect(html).to.equal(`<a href="https://app.example.test/%22onmouseover=%22x">Fieldnote</a>`)
        })
    })

    describe("K5: the mark's shown size is clamped in the layout", function () {
        const sizeOf = (width: unknown, height: unknown, wordmark = false): [string, string] => {
            const { html } = renderEmail(
                {
                    ...sampleBrand,
                    mark: { src: "/m.png", width: width as number, height: height as number, wordmark },
                },
                { headline: "h", reason: "r" },
            )
            const image = /<img[^>]*width="(\d+)" height="(\d+)"/.exec(html)!
            return [image[1], image[2]]
        }

        it("fits a 48 px high, 200 px wide box, keeping the shape", function () {
            expect(sizeOf(4000, 4000)).to.deep.equal(["48", "48"])
            expect(sizeOf(1000, 100, true)).to.deep.equal(["200", "20"])
            expect(sizeOf(Number.NaN, Number.POSITIVE_INFINITY)).to.deep.equal(["28", "28"])
            expect(sizeOf(-5, 40)).to.deep.equal(["40", "40"])
            expect(sizeOf(28, 28)).to.deep.equal(["28", "28"])
            expect(clampMarkSize(undefined, undefined)).to.deep.equal({ width: 28, height: 28 })
        })
    })

    describe("docs", function () {
        it("state the free-plan mark rule, the plain-text guarantee and how to theme email", function () {
            const mail = readFileSync(path.join(repoRoot, "docs/mail.md"), "utf8")
            expect(mail).to.contain("## The mark on the free plan")
            expect(mail).to.contain("## The plain-text part")
            expect(mail).to.contain("## Theming your email")
            const authEmails = readFileSync(path.join(repoRoot, "docs/auth-emails.md"), "utf8")
            expect(authEmails).to.contain("mail.md#the-mark-on-the-free-plan")
        })
    })
})
