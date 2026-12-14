// TWIN: the platform's firebase/functions/src/Services/Mail/AppEmailLayout.ts
// (repobot-starter/repobot) is a copy of this file. Change one, change the
// other; the platform's test/Mail/AppEmailLayoutParityTest.ts notices drift.

/**
 * The one email layout every message this app sends is rendered in: the
 * sign-in mail and everything in the mail kernel's registry. A message is
 * content (headline, sentences, a code or one button, why it was sent); this
 * file turns it into the HTML part and a real plain-text part.
 *
 * What the HTML is built to survive: Gmail, Apple Mail and Outlook, light and
 * dark, phone and desktop. So it is tables with inline styles (the `<style>`
 * block only adds dark mode and phone spacing where a client honours it),
 * system fonts, and no image needed to read it: the mark is optional and the
 * product's name is always there as text.
 *
 * The brand (name, accent, mark, company, and optionally the look: page,
 * card, ink, button text, card border and corners) comes from EmailBrand.ts,
 * which is generated from the repo's theme documents (docs/mail.md). No
 * postal address is ever printed: company name only.
 *
 * Pure and dependency-free on purpose: the platform keeps a copy to render
 * sign-in mail it sends for the app.
 */

export interface EmailMark {
    /**
     * A plain path on the app's own site ("/brand/email.png"): letters,
     * digits and `. _ ~ -`, ending in .png, .jpg, .jpeg or .gif. Anything else
     * (an absolute URL, a query string, SVG, a data URL) is not rendered: on
     * the free plan the platform refuses a template that loads anything but
     * this one image (markPathProblem, docs/mail.md#the-mark-on-the-free-plan).
     */
    src: string
    /** Shown size in CSS pixels; clamped by the layout (clampMarkSize). The file should be twice this for sharp screens. */
    width: number
    height: number
    /** True when the image already spells the product's name (a wordmark): the name is not repeated beside it. */
    wordmark?: boolean
}

export interface EmailBrand {
    /** The product's name as people say it. */
    name: string
    /** The button colour (hex). Text on it is chosen for contrast. */
    accent: string
    /** The button colour in dark mode (hex); defaults to a readable version of `accent`. */
    accentDark?: string
    /** The legal or trading name in the footer. Never an address. */
    company?: string
    /** The app's own address, no trailing slash; resolves a mark given as a path. */
    siteUrl?: string
    mark?: EmailMark
    /*
     * The look (docs/mail.md#the-look). All optional: a brand that sets none
     * of these renders exactly the neutral layout. Colours are #rrggbb; any
     * other value is ignored. Light mode only: see emailPalette for dark mode.
     */
    /** The page behind the card. */
    ground?: string
    /** The card's colour. A dark card makes the message dark in every client (no dark-mode swap). */
    card?: string
    /** Headlines and strong text; body and muted text are derived from it. Replaced when under 4.5:1 on the card or the page. */
    ink?: string
    /** Text on the button. Replaced when under 4.5:1 on the accent. */
    buttonText?: string
    /** The card's border colour. */
    cardBorder?: string
    /** The card's border width in px, 0 to MAX_CARD_BORDER_WIDTH. */
    cardBorderWidth?: number
    /** The card's corner radius in px, 0 to MAX_CARD_RADIUS. */
    cardRadius?: number
    /** The button's corner radius in px, 0 to MAX_BUTTON_RADIUS (a large value is a pill). */
    buttonRadius?: number
}

export interface EmailContent {
    /** The line a mail client shows after the subject. Defaults to the first paragraph. */
    preheader?: string
    headline: string
    /** Sentences before the code or button. `**bold**` and `` `code` `` are understood. */
    paragraphs?: string[]
    /** A one-time code, shown large. */
    code?: string
    /** A figure shown large (a receipt's amount). */
    amount?: string
    /** A short list. */
    list?: string[]
    /** Label and value rows (an order reference, a plan, a date). */
    details?: Array<[label: string, value: string]>
    /** Text someone else wrote, or a log excerpt, kept as written. */
    quote?: string
    /** The one primary action. */
    button?: { label: string; url: string }
    /**
     * How the button's address is repeated for clients that drop buttons:
     * "url" prints it under the button (the default with a button and no
     * code), "link" is a short text link (the default beside a code).
     */
    fallback?: "url" | "link" | "none"
    /** The words of the short text link when `fallback` is "link". */
    fallbackLabel?: string
    /** Smaller sentences after the action. */
    notes?: string[]
    /** One human sentence on why this arrived and what to do if it is unexpected. */
    reason: string
    /** How to stop non-essential mail, where the message is not strictly needed. */
    unsubscribe?: string
}

export interface RenderedEmail {
    html: string
    text: string
}

export class EmailVariableMissingError extends Error {
    constructor(readonly variable: string) {
        super(`needs variable "${variable}" but it was not supplied.`)
        this.name = "EmailVariableMissingError"
    }
}

/** A value that would make an address the message links to unusable or unsafe (not http(s), a bad mailbox, too long). */
export class EmailVariableInvalidError extends Error {
    constructor(readonly variable: string) {
        super(`variable "${variable}" does not make a usable address.`)
        this.name = "EmailVariableInvalidError"
    }
}

const VARIABLE_PATTERN = /\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g
const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/

/**
 * Limits on what a variable can put in a message. Longer values are cut
 * (with an ellipsis) before they are escaped, so a cut never splits an HTML
 * entity, and never between the two halves of a surrogate pair.
 */
export const MAX_VALUE_LENGTH = 2000
/** The whole subject line, after variables are filled. */
export const MAX_SUBJECT_LENGTH = 200
/** An address longer than this is refused, not cut: a cut address goes nowhere. */
export const MAX_URL_LENGTH = 2048
/** htmlToText reads at most this much HTML (four times the platform's 64 KiB template cap). */
export const MAX_HTML_TO_TEXT_INPUT = 256 * 1024

/** The mark's shown size: the default, and the box it is scaled down to fit (CSS pixels). */
export const MARK_DEFAULT_SIZE = 28
export const MARK_MAX_HEIGHT = 48
export const MARK_MAX_WIDTH = 200
/** The platform's free-plan rule for the mark's path (AuthMailTemplate.ts OWN_MARK_SRC in the platform). */
export const MARK_MAX_PATH_LENGTH = 200
const MARK_PATH = /^(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)+$/
const MARK_FILE = /\.(png|jpe?g|gif)$/i

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace"

/** The neutral palette; only the button carries the brand unless the brand sets the look (emailPalette). */
const LIGHT = {
    page: "#f4f4f2",
    card: "#ffffff",
    border: "#e7e7e3",
    panel: "#f4f4f2",
    ink: "#141416",
    body: "#3d3d42",
    // 4.8:1 on the page, 5.3:1 on the card: small footer text still reads (design:check E3).
    muted: "#6b6b73",
}
const DARK = {
    page: "#0e0e10",
    card: "#18181b",
    border: "#2a2a2f",
    panel: "#222226",
    ink: "#f4f4f5",
    body: "#c8c8ce",
    muted: "#8f8f98",
}
const FALLBACK_ACCENT = "#141416"

/** Limits on the brand's shape values (px); values outside are clamped. */
export const MAX_CARD_BORDER_WIDTH = 6
export const MAX_CARD_RADIUS = 40
export const MAX_BUTTON_RADIUS = 999
/** Text the layout prints on a colour must read at least this well (WCAG AA, normal text). */
export const MIN_TEXT_CONTRAST = 4.5

/** The light-mode colours and shapes one message is drawn with (emailPalette). */
export interface EmailPalette {
    page: string
    card: string
    /** Rules between rows and in the details table. */
    border: string
    panel: string
    ink: string
    body: string
    muted: string
    /** Text on the page (the name above the card, the footer below it). */
    pageInk: string
    pageMuted: string
    buttonText: string
    cardBorder: string
    cardBorderWidth: number
    cardRadius: number
    panelRadius: number
    buttonRadius: number
    /** True when the card is dark: the message is dark by design and keeps its colours in dark mode. */
    darkByDesign: boolean
}

/**
 * The colours and shapes the brand asks for, made readable. With none of the
 * look fields set it is exactly the neutral palette (LIGHT). Otherwise:
 *
 * - `ink` must read (>= MIN_TEXT_CONTRAST) on the card, else the better of
 *   near-black and white is used (a mid-grey card or page neither reads on
 *   is moved until one does); body and muted text are mixed from ink toward the card
 *   and pulled back toward ink until they read. The name and footer, on the
 *   page, get their own ink and muted that read there. Rules and panels are
 *   tints of ink on the card.
 * - `buttonText` must read on the accent, else the most readable of ink, the
 *   card, white and near-black is used. Unset, it is dark or white by the
 *   accent's lightness, as before.
 * - Dark mode: a light card keeps the neutral dark overrides (readers who
 *   chose dark mode get it; the brand stays on the button). A dark card
 *   (`darkByDesign`) is already a dark message: its colours are kept and only
 *   the mark's hairline is added.
 */
export function emailPalette(brand: EmailBrand): EmailPalette {
    const accent = hex(brand.accent, FALLBACK_ACCENT)
    const isSet = (value: string | undefined): boolean => value !== undefined && HEX_PATTERN.test(value)
    const custom = isSet(brand.ground) || isSet(brand.card) || isSet(brand.ink)
    const inkDrawn = isSet(brand.card) || isSet(brand.ink)
    let page = hex(brand.ground, LIGHT.page)
    let card = hex(brand.card, LIGHT.card)
    const ink = custom ? readableOn(hex(brand.ink, LIGHT.ink), [card], [NEAR_BLACK, "#ffffff"]) : LIGHT.ink
    if (worstContrast(ink, [card]) < MIN_TEXT_CONTRAST) {
        // A mid-tone card nothing reads on is moved away from the ink until it does.
        card = pullToward(card, luminance(ink) < 0.18 ? "#ffffff" : "#000000", [ink])
    }
    const body = !custom ? LIGHT.body : pullToward(inkDrawn ? mix(ink, card, 0.18) : LIGHT.body, ink, [card])
    const muted = !custom
        ? LIGHT.muted
        : pullToward(inkDrawn ? mix(ink, card, 0.42) : LIGHT.muted, ink, [card])
    // The name above the card and the footer below it sit on the page.
    const pageInk = custom ? readableOn(ink, [page], [NEAR_BLACK, "#ffffff"]) : LIGHT.ink
    if (worstContrast(pageInk, [page]) < MIN_TEXT_CONTRAST) {
        page = pullToward(page, luminance(pageInk) < 0.18 ? "#ffffff" : "#000000", [pageInk])
    }
    const pageMuted = custom ? pullToward(muted, pageInk, [page]) : LIGHT.muted
    const border = inkDrawn ? mix(ink, card, 0.82) : LIGHT.border
    const panel = inkDrawn ? mix(card, ink, 0.05) : LIGHT.panel
    const buttonText = isSet(brand.buttonText)
        ? readableOn(brand.buttonText!.toLowerCase(), [accent], [ink, card, "#ffffff", NEAR_BLACK])
        : textOn(accent)
    const cardRadius = clampPx(brand.cardRadius, 0, MAX_CARD_RADIUS) ?? 14
    return {
        page,
        card,
        border,
        panel,
        ink,
        body,
        muted,
        pageInk,
        pageMuted,
        buttonText,
        cardBorder: hex(brand.cardBorder, border),
        cardBorderWidth: clampPx(brand.cardBorderWidth, 0, MAX_CARD_BORDER_WIDTH) ?? 1,
        cardRadius,
        panelRadius: Math.min(10, cardRadius),
        buttonRadius: clampPx(brand.buttonRadius, 0, MAX_BUTTON_RADIUS) ?? 8,
        darkByDesign: luminance(card) < 0.2,
    }
}

/**
 * Renders one message. `variables` fills `{{name}}` placeholders in the
 * content; every value is escaped in the HTML part, and a placeholder with no
 * value throws EmailVariableMissingError rather than sending a broken email.
 * Anything else in double braces (the sign-in templates' `{{ .Token }}`) is
 * left as written.
 */
export function renderEmail(
    brand: EmailBrand,
    content: EmailContent,
    variables: Record<string, string> = {},
): RenderedEmail {
    return { html: renderHtml(brand, content, variables), text: renderText(brand, content, variables) }
}

/**
 * Fills `{{name}}` placeholders in a subject line. A subject is a header, not
 * HTML: no value is escaped, but no line break, control character or
 * direction override survives (cleanSubject), and the line is cut at
 * MAX_SUBJECT_LENGTH.
 */
export function fillSubject(subject: string, variables: Record<string, string>): string {
    return cleanSubject(fill(subject, variables, (value) => cleanValue(value, MAX_SUBJECT_LENGTH)))
}

/** A subject (or any one-line header value) as sent: one line, no control characters, at most MAX_SUBJECT_LENGTH. */
export function cleanSubject(subject: string): string {
    return truncate(cleanValue(subject, Infinity).replace(/\s+/g, " ").trim(), MAX_SUBJECT_LENGTH)
}

/* ------------------------------------------------------------------ html */

function renderHtml(
    brand: EmailBrand,
    content: EmailContent,
    variables: Record<string, string>,
    /** A body already written as HTML (renderEmailAroundHtml): replaces everything between the mark and the reason. */
    rawBody?: string,
): string {
    const accent = hex(brand.accent, FALLBACK_ACCENT)
    const accentDark = hex(brand.accentDark, readableOnDark(accent))
    const p = emailPalette(brand)
    const onAccent = p.buttonText
    // A dark-mode button that kept the light accent keeps the light label too.
    const onAccentDark = accentDark === accent ? onAccent : textOn(accentDark)
    const rich = (value: string): string => richHtml(value, variables, p)
    const plain = (value: string): string => fill(escapeHtml(value), variables, htmlValue)
    const name = plain(brand.name)

    const rows: string[] = []
    const row = (html: string, padding: string): void => {
        rows.push(`<tr><td style="padding:${padding}">${html}</td></tr>`)
    }

    if (rawBody !== undefined) {
        rows.push(
            `<tr><td class="em-body" style="font-family:${FONT};font-size:15px;line-height:1.6;color:${p.body}">${rawBody}</td></tr>`,
        )
    } else {
        row(
            `<h1 class="em-ink" style="margin:0;font-family:${FONT};font-size:22px;line-height:1.3;font-weight:600;letter-spacing:-0.01em;color:${p.ink}">${rich(content.headline)}</h1>`,
            "0 0 12px",
        )
    }
    for (const paragraph of content.paragraphs ?? []) {
        row(
            `<p class="em-body" style="margin:0;font-family:${FONT};font-size:15px;line-height:1.6;color:${p.body}">${rich(paragraph)}</p>`,
            "0 0 12px",
        )
    }
    if (content.code !== undefined) {
        // One element, no spaces: a double-click or long-press selects the whole code.
        row(
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
                `<td class="em-panel" align="center" bgcolor="${p.panel}" style="background:${p.panel};border-radius:${p.panelRadius}px;padding:20px 12px">` +
                `<span class="em-ink em-code" style="font-family:${MONO};font-size:34px;line-height:1.2;font-weight:600;letter-spacing:6px;padding-left:6px;color:${p.ink}">${plain(content.code)}</span>` +
                `</td></tr></table>`,
            "12px 0 16px",
        )
    }
    if (content.amount !== undefined) {
        row(
            `<p class="em-ink" style="margin:0;font-family:${FONT};font-size:30px;line-height:1.2;font-weight:600;letter-spacing:-0.02em;color:${p.ink}">${plain(content.amount)}</p>`,
            "8px 0 16px",
        )
    }
    if (content.list !== undefined && content.list.length > 0) {
        const items = content.list
            .map(
                (item) =>
                    `<tr><td class="em-muted" width="18" valign="top" style="font-family:${FONT};font-size:15px;line-height:1.6;color:${p.muted}">&bull;</td>` +
                    `<td class="em-body" style="font-family:${FONT};font-size:15px;line-height:1.6;color:${p.body};padding:0 0 4px">${rich(item)}</td></tr>`,
            )
            .join("")
        row(
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${items}</table>`,
            "0 0 12px",
        )
    }
    if (content.details !== undefined && content.details.length > 0) {
        const last = content.details.length - 1
        const items = content.details
            .map(([label, value], index) => {
                const rule = index === last ? "" : `border-bottom:1px solid ${p.border};`
                return (
                    // Values start on one line down the page, so a long one wraps as a tidy block.
                    `<tr><td class="em-muted em-rule" width="34%" valign="top" style="${rule}font-family:${FONT};font-size:13px;line-height:1.5;color:${p.muted};padding:9px 16px 9px 0">${plain(label)}</td>` +
                    `<td class="em-ink em-rule" valign="top" align="left" style="${rule}font-family:${FONT};font-size:13px;line-height:1.5;color:${p.ink};padding:9px 0;word-break:break-word">${rich(value)}</td></tr>`
                )
            })
            .join("")
        row(
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="em-rule" style="border-top:1px solid ${p.border}">${items}</table>`,
            "8px 0 8px",
        )
    }
    if (content.quote !== undefined) {
        row(
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
                `<td class="em-panel em-body" bgcolor="${p.panel}" style="background:${p.panel};border-radius:${p.panelRadius}px;padding:14px 16px;font-family:${FONT};font-size:14px;line-height:1.6;color:${p.body};white-space:pre-wrap;word-break:break-word">${plain(content.quote)}</td>` +
                `</tr></table>`,
            "4px 0 16px",
        )
    }
    const fallback = content.fallback ?? (content.code !== undefined ? "link" : "url")
    if (content.button !== undefined) {
        const url = escapeHtml(fillUrl(content.button.url, variables))
        if (content.code === undefined) {
            // The cell carries the colour (Outlook ignores padding on links), the link fills it.
            row(
                `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
                    `<td class="em-button" align="center" bgcolor="${accent}" style="background:${accent};border-radius:${p.buttonRadius}px">` +
                    `<a class="em-button-label" href="${url}" target="_blank" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:15px;line-height:1.2;font-weight:600;color:${onAccent};text-decoration:none;border-radius:${p.buttonRadius}px">${plain(content.button.label)}</a>` +
                    `</td></tr></table>`,
                "8px 0 16px",
            )
        }
        if (content.code !== undefined || fallback === "link") {
            const label =
                content.code !== undefined
                    ? (content.fallbackLabel ?? content.button.label)
                    : content.fallbackLabel
            if (label !== undefined) {
                row(
                    `<p class="em-body" style="margin:0;font-family:${FONT};font-size:14px;line-height:1.6;color:${p.body}"><a class="em-ink" href="${url}" target="_blank" style="color:${p.ink};text-decoration:underline">${plain(label)}</a></p>`,
                    "0 0 12px",
                )
            }
        } else if (fallback === "url" && !printableUrl(content.button.url, variables)) {
            // A long address (a sign-in link with its token) printed as text reads as
            // suspicious and wraps into noise: a short link instead, the full address
            // is in the plain-text part.
            row(
                `<p class="em-muted" style="margin:0;font-family:${FONT};font-size:12px;line-height:1.6;color:${p.muted}">If the button does not work, <a class="em-muted" href="${url}" target="_blank" style="color:${p.muted};text-decoration:underline">use this link</a>.</p>`,
                "0 0 12px",
            )
        } else if (fallback === "url") {
            row(
                `<p class="em-muted" style="margin:0;font-family:${FONT};font-size:12px;line-height:1.6;color:${p.muted}">If the button does not work, paste this link into your browser:<br>` +
                    `<a class="em-muted" href="${url}" target="_blank" style="color:${p.muted};text-decoration:underline;word-break:break-all">${url}</a></p>`,
                "0 0 12px",
            )
        }
    }
    for (const note of content.notes ?? []) {
        row(
            `<p class="em-muted" style="margin:0;font-family:${FONT};font-size:13px;line-height:1.6;color:${p.muted}">${rich(note)}</p>`,
            "0 0 10px",
        )
    }
    if (content.reason !== "") {
        rows.push(
            `<tr><td style="padding:12px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
                `<td class="em-rule em-muted" style="border-top:1px solid ${p.border};padding:16px 0 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${p.muted}">${rich(content.reason)}</td>` +
                `</tr></table></td></tr>`,
        )
    }

    const footerLines = [footerIdentity(brand).map(plain).join(" &middot; ")]
    if (content.unsubscribe !== undefined) {
        footerLines.push(richHtml(content.unsubscribe, variables, { ...p, ink: p.pageInk }))
    }
    const preheader = plain(stripMarks(content.preheader ?? content.paragraphs?.[0] ?? content.headline))

    return [
        `<!doctype html>`,
        `<html lang="en">`,
        `<head>`,
        `<meta charset="utf-8">`,
        `<meta name="viewport" content="width=device-width,initial-scale=1">`,
        `<meta name="color-scheme" content="light dark">`,
        `<meta name="supported-color-schemes" content="light dark">`,
        `<title>${stripTags(rich(content.headline))}</title>`,
        `<style>`,
        `:root{color-scheme:light dark;supported-color-schemes:light dark}`,
        `@media (prefers-color-scheme:dark){`,
        // A dark card is a dark message by design: its own colours stay.
        ...(p.darkByDesign
            ? []
            : [
                  ` .em-page{background:${DARK.page}!important}`,
                  ` .em-card{background:${DARK.card}!important;border-color:${DARK.border}!important}`,
                  ` .em-panel{background:${DARK.panel}!important}`,
                  ` .em-rule{border-color:${DARK.border}!important}`,
                  ` .em-ink{color:${DARK.ink}!important}`,
                  ` .em-body{color:${DARK.body}!important}`,
                  ` .em-muted{color:${DARK.muted}!important}`,
                  ` .em-button{background:${accentDark}!important}`,
                  ` .em-button-label{color:${onAccentDark}!important}`,
              ]),
        // A dark app icon would melt into the dark page: a hairline keeps its tile.
        ` .em-mark{outline:1px solid #3a3a41!important}`,
        `}`,
        `@media (max-width:480px){`,
        ` .em-outer{padding:20px 12px 32px!important}`,
        ` .em-card{padding:24px 20px!important}`,
        ` .em-code{font-size:30px!important;letter-spacing:5px!important;padding-left:5px!important}`,
        `}`,
        `</style>`,
        `</head>`,
        `<body class="em-page" style="margin:0;padding:0;background:${p.page};-webkit-text-size-adjust:100%">`,
        // Shown beside the subject in the inbox, hidden in the message.
        `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${p.page};mso-hide:all">${preheader}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>`,
        `<table role="presentation" class="em-page" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${p.page}" style="background:${p.page}">`,
        `<tr><td class="em-outer" align="center" style="padding:36px 16px 44px">`,
        `<!--[if mso]><table role="presentation" width="520" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`,
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;margin:0 auto">`,
        `<tr><td style="padding:0 4px 18px">${markHtml(brand, name, p)}</td></tr>`,
        `<tr><td class="em-card" bgcolor="${p.card}" style="background:${p.card};border:${p.cardBorderWidth}px solid ${p.cardBorder};border-radius:${p.cardRadius}px;padding:32px">`,
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">`,
        ...rows,
        `</table>`,
        `</td></tr>`,
        `<tr><td class="em-muted" style="padding:18px 4px 0;font-family:${FONT};font-size:12px;line-height:1.7;color:${p.pageMuted}">${footerLines.join("<br>")}</td></tr>`,
        `</table>`,
        `<!--[if mso]></td></tr></table><![endif]-->`,
        `</td></tr>`,
        `</table>`,
        `</body>`,
        `</html>`,
    ].join("\n")
}

/** The mark and the name. With no image, or with images off, the name alone still reads as the product. */
function markHtml(brand: EmailBrand, escapedName: string, p: EmailPalette): string {
    const nameHtml = `<span class="em-ink" style="font-family:${FONT};font-size:16px;line-height:28px;font-weight:600;letter-spacing:-0.01em;color:${p.pageInk}">${escapedName}</span>`
    const src = markSource(brand)
    if (brand.mark === undefined || src === undefined) {
        return nameHtml
    }
    // Whatever the brand says, the mark stays a small row above the card: an
    // oversized or nonsense size cannot push the message down.
    const { width, height } = clampMarkSize(brand.mark.width, brand.mark.height)
    const image = `<img${brand.mark.wordmark === true ? "" : ` class="em-mark"`} src="${escapeHtml(src)}" width="${width}" height="${height}" alt="${escapedName}" style="display:block;border:0;outline:none;width:${width}px;height:${height}px;border-radius:${brand.mark.wordmark === true ? 0 : Math.round(Math.min(width, height) * 0.22)}px;font-family:${FONT};font-size:16px;font-weight:600;color:${p.pageInk}">`
    if (brand.mark.wordmark === true) {
        return image
    }
    return (
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
        `<td valign="middle" style="padding:0 10px 0 0">${image.replace(`alt="${escapedName}"`, `alt=""`)}</td>` +
        `<td valign="middle">${nameHtml}</td>` +
        `</tr></table>`
    )
}

/**
 * `{{ .SiteURL }}/brand/icon.png` for sign-in mail, the app's address plus
 * the path otherwise. Only a path the platform accepts on the free plan is
 * used; any other source renders no image (the name is always there as text).
 */
function markSource(brand: EmailBrand): string | undefined {
    const src = brand.mark?.src
    if (src === undefined || markPathProblem(src) !== undefined) {
        return undefined
    }
    if (brand.siteUrl === undefined || brand.siteUrl === "") {
        return undefined
    }
    return `${brand.siteUrl.replace(/\/+$/, "")}${normalizeMarkPath(src)}`
}

/** "brand/icon.png" and "/brand/icon.png" are the same path. */
export function normalizeMarkPath(src: string): string {
    return `/${src.trim().replace(/^\/+/, "")}`
}

/**
 * Why the platform would refuse this mark on the free plan, as a sentence
 * that says what to change; undefined when it is accepted. The rule: one
 * image at a plain path on the app's own site (letters, digits, `. _ ~ -`,
 * no segment starting with a dot), ending in .png, .jpg, .jpeg or .gif, at
 * most MARK_MAX_PATH_LENGTH characters. The platform fetches that file from
 * the project's platform-assigned address and embeds its own copy.
 */
export function markPathProblem(src: string): string | undefined {
    const trimmed = src.trim()
    if (trimmed === "") {
        return "it is empty. Set it to a path on your own site, such as /brand/email.png."
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("//")) {
        return /^data:/i.test(trimmed)
            ? "it is a data: URL, which mail clients block. Put the image in web/app/public/ and use its path, such as /brand/email.png."
            : "it is a full address. The mark must be a path on your own site, such as /brand/email.png (put the file in web/app/public/); the platform does not load images from other hosts."
    }
    if (/[?#]/.test(trimmed)) {
        return "it has a query string or fragment. Use the file's plain path, such as /brand/email.png."
    }
    const path = normalizeMarkPath(trimmed)
    if (/\.svg$/i.test(path)) {
        return "it is an SVG, which Gmail and Outlook do not show and the platform refuses. Export a PNG (twice the shown size, such as 56 px for 28) and use its path."
    }
    if (!MARK_FILE.test(path)) {
        return "it is not a .png, .jpg, .jpeg or .gif file. Use a PNG, JPEG or GIF and its path."
    }
    if (path.length > MARK_MAX_PATH_LENGTH) {
        return `its path is longer than ${MARK_MAX_PATH_LENGTH} characters. Move the file to a shorter path.`
    }
    if (path.includes("..") || !MARK_PATH.test(path)) {
        return "its path has characters the platform does not accept (only letters, digits and . _ ~ -, no part starting with a dot). Rename the file or folder."
    }
    return undefined
}

/**
 * The size the mark is shown at, in CSS pixels: a missing, zero, negative or
 * non-numeric side becomes the other side (a square) or MARK_DEFAULT_SIZE,
 * and the result is scaled down, keeping its shape, to fit
 * MARK_MAX_WIDTH x MARK_MAX_HEIGHT.
 */
export function clampMarkSize(width: unknown, height: unknown): { width: number; height: number } {
    const side = (value: unknown): number | undefined =>
        typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined
    let w = side(width)
    let h = side(height)
    if (w === undefined && h === undefined) {
        w = MARK_DEFAULT_SIZE
        h = MARK_DEFAULT_SIZE
    }
    w ??= h!
    h ??= w
    const scale = Math.min(1, MARK_MAX_WIDTH / w, MARK_MAX_HEIGHT / h)
    return {
        width: Math.min(MARK_MAX_WIDTH, Math.max(1, Math.round(w * scale))),
        height: Math.min(MARK_MAX_HEIGHT, Math.max(1, Math.round(h * scale))),
    }
}

/** "Product · Company", without saying the same name twice. */
function footerIdentity(brand: EmailBrand): string[] {
    const company = brand.company?.trim() ?? ""
    if (company === "") {
        return [brand.name]
    }
    const bare = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, "")
    return bare(company).startsWith(bare(brand.name)) ? [company] : [brand.name, company]
}

/** Escapes the sentence, turns `**bold**` and `` `code` `` into markup, then fills variables with escaped values. */
function richHtml(value: string, variables: Record<string, string>, p: EmailPalette): string {
    const marked = escapeHtml(value)
        .replace(
            /\*\*([^*]+)\*\*/g,
            `<strong class="em-ink" style="font-weight:600;color:${p.ink}">$1</strong>`,
        )
        .replace(/`([^`]+)`/g, `<span style="font-family:${MONO};font-size:0.92em">$1</span>`)
    // A value can never open or close a mark: marks were resolved before it went in.
    return fill(marked, variables, htmlValue)
}

/* ------------------------------------------------------------------ text */

function renderText(brand: EmailBrand, content: EmailContent, variables: Record<string, string>): string {
    const plain = (value: string): string => fill(stripMarks(value), variables, textValue)
    const blocks: string[] = [plain(content.headline)]
    for (const paragraph of content.paragraphs ?? []) {
        blocks.push(plain(paragraph))
    }
    if (content.code !== undefined) {
        blocks.push(`    ${plain(content.code)}`)
    }
    if (content.amount !== undefined) {
        blocks.push(`    ${plain(content.amount)}`)
    }
    if (content.list !== undefined && content.list.length > 0) {
        blocks.push(content.list.map((item) => `- ${plain(item)}`).join("\n"))
    }
    if (content.details !== undefined && content.details.length > 0) {
        blocks.push(content.details.map(([label, value]) => `${plain(label)}: ${plain(value)}`).join("\n"))
    }
    if (content.quote !== undefined) {
        blocks.push(
            plain(content.quote)
                .split("\n")
                .map((line) => `> ${line}`)
                .join("\n"),
        )
    }
    if (content.button !== undefined) {
        const label =
            content.code !== undefined
                ? (content.fallbackLabel ?? content.button.label)
                : content.button.label
        blocks.push(`${plain(label)}:\n${fillUrl(content.button.url, variables)}`)
    }
    for (const note of content.notes ?? []) {
        blocks.push(plain(note))
    }
    const footer = [plain(content.reason), footerIdentity(brand).map(plain).join(" · ")]
    if (content.unsubscribe !== undefined) {
        footer.push(plain(content.unsubscribe))
    }
    blocks.push(`--\n${footer.join("\n")}`)
    return `${blocks.join("\n\n")}\n`
}

/* --------------------------------------------------------------- helpers */

function fill(value: string, variables: Record<string, string>, encode: (filled: string) => string): string {
    return value.replace(VARIABLE_PATTERN, (_match, name: string) => {
        const replacement = variables[name]
        if (replacement === undefined) {
            throw new EmailVariableMissingError(name)
        }
        return encode(replacement)
    })
}

/**
 * Longest address printed as link text (design:check E4 measures the same).
 * An address only known when the platform sends (`{{ .ConfirmationURL }}`)
 * is never printed: it carries a token.
 */
const MAX_PRINTED_URL = 60

function printableUrl(url: string, variables: Record<string, string>): boolean {
    if (/\{\{\s*\./.test(url)) {
        return false
    }
    return fill(url, variables, (value) => value).length <= MAX_PRINTED_URL
}

/**
 * Control characters (C0 but tab and line feed, DEL, C1), the Unicode line
 * and paragraph separators, and direction overrides that can make text read
 * differently from what it says. A carriage return becomes a line feed.
 */
const UNSAFE_CHARACTERS = new RegExp(
    // eslint-disable-next-line no-control-regex -- finding control characters is the point.
    "\\r\\n?|[\\x00-\\x08\\x0b-\\x1f\\x7f-\\x9f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069]",
    "g",
)
/** Carriage returns and the Unicode line and paragraph separators become line feeds. */
const LINE_BREAKS = new Set([0x0d, 0x2028, 0x2029])

/** A value with nothing that could break the line or the reading order, cut to `max` characters. */
export function cleanValue(value: string, max: number = MAX_VALUE_LENGTH): string {
    return truncate(
        value.replace(UNSAFE_CHARACTERS, (char) => (LINE_BREAKS.has(char.charCodeAt(0)) ? "\n" : "")),
        max,
    )
}

/**
 * Cuts to at most `max` UTF-16 units with a trailing ellipsis, never between
 * the halves of a surrogate pair. Applied to raw values, before escaping, so
 * it never cuts an HTML entity either.
 */
export function truncate(value: string, max: number): string {
    if (value.length <= max) {
        return value
    }
    let cut = Math.max(0, max - 1)
    const last = value.charCodeAt(cut - 1)
    if (cut > 0 && last >= 0xd800 && last <= 0xdbff) {
        cut -= 1
    }
    return `${value.slice(0, cut)}…`
}

/** A variable's value in the HTML part. */
function htmlValue(value: string): string {
    return escapeHtml(cleanValue(value))
}

/** A variable's value in the plain-text part: no markup, no control characters. */
function textValue(value: string): string {
    return plainTextValue(value)
}

/** A value for a plain-text part: tags removed (`<b>Acme</b>` reads `Acme`, `a < b` stays), cleaned and cut to `max`. */
export function plainTextValue(value: string, max: number = MAX_VALUE_LENGTH): string {
    return stripTags(cleanValue(value, max))
}

/** Percent-encodes everything that is not already legal in a URL (keeps existing `%XX`). */
function encodeUrlCharacters(value: string): string {
    return value.replace(/[^A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]/gu, encodeComponent)
}

function encodeComponent(value: string): string {
    // A lone surrogate cannot be encoded: it becomes U+FFFD.
    return encodeURIComponent(value.replace(/[\ud800-\udfff]/gu, String.fromCharCode(0xfffd)))
}

function isWebAddress(value: string): boolean {
    try {
        const url = new URL(value)
        return (
            (url.protocol === "https:" || url.protocol === "http:") &&
            url.username === "" &&
            url.password === ""
        )
    } catch {
        return false
    }
}

/**
 * Fills `{{name}}` placeholders in an address the message links to. A value
 * that starts the address is the address (or its start): it must be an
 * http(s) URL, and characters not legal in a URL are percent-encoded. A value
 * anywhere later (a path segment, a query value) is one encoded component, so
 * it cannot add a path, a query or a fragment. The filled address must be an
 * http(s) URL of at most MAX_URL_LENGTH; otherwise EmailVariableInvalidError.
 * A Go-template placeholder (`{{ .ConfirmationURL }}`) is left for the sender.
 */
export function fillUrl(template: string, variables: Record<string, string>): string {
    let first: string | undefined
    const filled = template.trim().replace(VARIABLE_PATTERN, (_match, name: string, offset: number) => {
        first ??= name
        const replacement = variables[name]
        if (replacement === undefined) {
            throw new EmailVariableMissingError(name)
        }
        // No line breaks in an address; other spaces are encoded.
        const value = cleanValue(replacement, Infinity).replace(/\n/g, "")
        if (offset === 0) {
            if (!isWebAddress(value.trim())) {
                throw new EmailVariableInvalidError(name)
            }
            return encodeUrlCharacters(value.trim())
        }
        return encodeComponent(value)
    })
    if (/\{\{\s*\./.test(filled)) {
        return filled
    }
    if (filled.length > MAX_URL_LENGTH || !isWebAddress(filled)) {
        throw new EmailVariableInvalidError(first ?? "address")
    }
    return filled
}

/** Fills a mailbox for a `mailto:` header target: the result must be one plain address. */
export function fillMailbox(template: string, variables: Record<string, string>): string {
    const filled = fill(template.trim(), variables, (value) => cleanValue(value, Infinity).trim())
    if (
        filled.length > 254 ||
        !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(filled)
    ) {
        throw new EmailVariableInvalidError(
            /\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/.exec(template)?.[1] ?? "mailto",
        )
    }
    return filled
}

function stripMarks(value: string): string {
    return value.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1")
}

/**
 * Removes tags (`<` followed by a letter, `/`, `!` or `?`, up to the next
 * `>`); a `<` that starts no tag ("a < b") is kept. One pass: an unclosed
 * tag drops the rest instead of being rescanned at every `<`.
 */
function stripTags(value: string): string {
    let out = ""
    let pos = 0
    while (pos < value.length) {
        const lt = value.indexOf("<", pos)
        if (lt === -1) {
            out += value.slice(pos)
            break
        }
        out += value.slice(pos, lt)
        if (!/[A-Za-z/!?]/.test(value.charAt(lt + 1))) {
            out += "<"
            pos = lt + 1
            continue
        }
        const gt = value.indexOf(">", lt)
        if (gt === -1) {
            break
        }
        pos = gt + 1
    }
    return out
}

export function escapeHtml(value: string): string {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;")
}

function hex(value: string | undefined, fallback: string): string {
    return value !== undefined && HEX_PATTERN.test(value) ? value.toLowerCase() : fallback
}

function luminance(color: string): number {
    const channel = (offset: number): number => {
        const scaled = parseInt(color.slice(offset, offset + 2), 16) / 255
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

const NEAR_BLACK = "#141416"

/** WCAG contrast ratio of two #rrggbb colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
    const la = luminance(a)
    const lb = luminance(b)
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** `color` blended toward `target` by `amount` (0 to 1). */
function mix(color: string, target: string, amount: number): string {
    const channel = (value: string, offset: number): number => parseInt(value.slice(offset, offset + 2), 16)
    return `#${[1, 3, 5]
        .map((offset) =>
            Math.round(channel(color, offset) + (channel(target, offset) - channel(color, offset)) * amount)
                .toString(16)
                .padStart(2, "0"),
        )
        .join("")}`
}

/** The worst contrast of `color` on any of `backgrounds`. */
function worstContrast(color: string, backgrounds: string[]): number {
    return Math.min(...backgrounds.map((background) => contrastRatio(color, background)))
}

/** `wanted` when it reads on every background, else the candidate that reads best on all of them. */
function readableOn(wanted: string, backgrounds: string[], candidates: string[]): string {
    if (worstContrast(wanted, backgrounds) >= MIN_TEXT_CONTRAST) {
        return wanted
    }
    return [wanted, ...candidates].reduce((best, candidate) =>
        worstContrast(candidate, backgrounds) > worstContrast(best, backgrounds) ? candidate : best,
    )
}

/** `color` moved toward `ink` in steps until it reads on every background (ink itself at worst). */
function pullToward(color: string, ink: string, backgrounds: string[]): string {
    for (let step = 0; step < 10; step += 1) {
        const candidate = mix(color, ink, step / 10)
        if (worstContrast(candidate, backgrounds) >= MIN_TEXT_CONTRAST) {
            return candidate
        }
    }
    return ink
}

/** A whole number of px within [min, max]; undefined for anything not a finite number. */
export function clampPx(value: unknown, min: number, max: number): number | undefined {
    return typeof value === "number" && Number.isFinite(value)
        ? Math.min(max, Math.max(min, Math.round(value)))
        : undefined
}

/** Dark or light text, whichever reads better on the colour. */
function textOn(background: string): string {
    return luminance(background) > 0.36 ? "#141416" : "#ffffff"
}

/** An accent too dark to see on a dark card becomes near-white; any other accent is kept. */
function readableOnDark(accent: string): string {
    return luminance(accent) < 0.12 ? "#f4f4f5" : accent
}

const ENTITIES: Record<string, string> = {
    "&nbsp;": " ",
    "&zwnj;": "",
    "&#847;": "",
    "&middot;": "·",
    "&bull;": "-",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&amp;": "&",
}

/** One pass, so `&amp;lt;` reads as `&lt;`, never `<`. */
function decodeEntities(value: string): string {
    return value.replace(
        /&(?:nbsp|zwnj|#847|middot|bull|lt|gt|quot|#39|amp);/g,
        (entity) => ENTITIES[entity] ?? entity,
    )
}

/** Elements dropped with everything in them. */
const DROPPED_ELEMENTS = new Set(["style", "script", "head", "title"])
/** Elements whose end starts a new paragraph. */
const BLOCK_ELEMENTS = new Set([
    "p",
    "div",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "li",
    "tr",
    "table",
    "ul",
    "ol",
    "pre",
])

/** `MAX_HTML_TO_TEXT_INPUT` characters at most, cut before a tag or entity it would split and never inside a surrogate pair. */
function boundHtml(html: string): string {
    if (html.length <= MAX_HTML_TO_TEXT_INPUT) {
        return html
    }
    let cut = MAX_HTML_TO_TEXT_INPUT
    const high = html.charCodeAt(cut - 1)
    if (high >= 0xd800 && high <= 0xdbff) {
        cut -= 1
    }
    let bounded = html.slice(0, cut)
    const openTag = bounded.lastIndexOf("<")
    if (openTag > bounded.lastIndexOf(">")) {
        bounded = bounded.slice(0, openTag)
    }
    const openEntity = bounded.lastIndexOf("&")
    if (openEntity > bounded.lastIndexOf(";") && bounded.length - openEntity <= 10) {
        bounded = bounded.slice(0, openEntity)
    }
    return bounded
}

/**
 * A plain-text reading of an HTML body, for a message that only has HTML (a
 * customized sign-in template, a registry entry still written as HTML): links
 * keep their address, blocks become lines, tags and styles go.
 *
 * Linear in its input, which is bounded (MAX_HTML_TO_TEXT_INPUT): one scan,
 * and every search for a closing token (`>`, `-->`, `</style`, `</div`)
 * remembers where it found the next one or that there is none, so hostile
 * markup (thousands of unclosed tags) costs no more than its length.
 */
export function htmlToText(html: string): string {
    const source = boundHtml(html)
    // ASCII only, so every index in `lower` is the same character in `source`.
    const lower = source.replace(/[A-Z]+/g, (letters) => letters.toLowerCase())
    const end = source.length
    // needle -> index of its next occurrence at or after the last search, or -1 for none left.
    const found = new Map<string, number>()
    const next = (needle: string, from: number): number => {
        const known = found.get(needle)
        if (known === -1 || (known !== undefined && known >= from)) {
            return known
        }
        const index = lower.indexOf(needle, from)
        found.set(needle, index)
        return index
    }
    /** Index just past the `>` that closes a tag starting at or after `from`, or the end. */
    const pastTag = (from: number): number => {
        const gt = next(">", from)
        return gt === -1 ? end : gt + 1
    }

    const out: string[] = []
    let link: { href: string; start: number } | undefined
    let pos = 0
    while (pos < end) {
        const lt = source.indexOf("<", pos)
        if (lt === -1) {
            out.push(decodeEntities(source.slice(pos)))
            break
        }
        if (lt > pos) {
            out.push(decodeEntities(source.slice(pos, lt)))
        }
        if (lower.startsWith("<!--", lt)) {
            const close = next("-->", lt + 4)
            pos = close === -1 ? end : close + 3
            continue
        }
        if (!/[a-z/!?]/.test(lower.charAt(lt + 1))) {
            // "a < b": not a tag.
            out.push("<")
            pos = lt + 1
            continue
        }
        const gt = next(">", lt)
        if (gt === -1) {
            // An unclosed tag runs to the end: nothing after it is text.
            break
        }
        const tag = source.slice(lt + 1, gt)
        pos = gt + 1
        const closing = tag.startsWith("/")
        const name = /^\/?([a-z][a-z0-9]*)/i.exec(tag)?.[1]?.toLowerCase() ?? ""

        if (closing) {
            if (name === "a" && link !== undefined) {
                const words = out.splice(link.start).join("").replace(/\s+/g, " ").trim()
                out.push(words === "" || words === link.href ? link.href : `${words}: ${link.href}`)
                link = undefined
            } else if (BLOCK_ELEMENTS.has(name)) {
                out.push("\n\n")
            } else if (name === "td") {
                out.push(" ")
            }
            continue
        }
        if (DROPPED_ELEMENTS.has(name) || (name === "div" && /display:\s*none/i.test(tag))) {
            const close = next(`</${name}`, pos)
            if (close !== -1) {
                pos = pastTag(close)
            }
            continue
        }
        if (name === "a") {
            const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag)
            if (href !== null) {
                link = { href: decodeEntities(href[1] ?? href[2] ?? ""), start: out.length }
            }
        } else if (name === "br") {
            out.push("\n")
        } else if (name === "li") {
            out.push("- ")
        }
    }

    const lines: string[] = []
    let blank = 0
    for (const raw of out
        .join("")
        .replace(/[ \t]+/g, " ")
        .split("\n")) {
        const line = raw.replace(/^ /, "").replace(/ $/, "")
        blank = line === "" ? blank + 1 : 0
        if (blank < 2) {
            lines.push(line)
        }
    }
    return `${lines.join("\n").trim()}\n`
}

/**
 * Wraps a body already written as HTML in the same shell (mark, card, footer),
 * for registry entries that predate structured content. New messages use
 * renderEmail.
 */
export function renderEmailAroundHtml(
    brand: EmailBrand,
    bodyHtml: string,
    options: { title: string; reason?: string },
): RenderedEmail {
    const reason = options.reason ?? ""
    const html = renderHtml(
        brand,
        { headline: options.title, preheader: options.title, reason },
        {},
        bodyHtml,
    )
    const footer = [reason, footerIdentity(brand).join(" · ")].filter((line) => line !== "")
    return { html, text: `${htmlToText(bodyHtml)}\n--\n${footer.join("\n")}\n` }
}
