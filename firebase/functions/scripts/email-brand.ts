// The email brand as `npm run codegen:emails` reads it from the repo's own
// documents (generate-emails.ts writes the result). Kept apart from that
// script so tests can call it: it reads files only through `readAsset`.
//
// The mark is held to what the platform accepts on the free plan, because a
// free project's sign-in template that loads anything else is refused whole
// (the platform then sends its own default, not just without the mark): one
// image at a plain path on the app's own site, which the platform's mail
// gateway fetches from the project's platform-assigned address with no
// redirects, at most 100 KB and 1024 px a side, PNG, JPEG or GIF by its
// bytes, and embeds in the message (docs/mail.md#the-mark-on-the-free-plan).
// A source that breaks the path rule is not written at all; a file that
// breaks the size or type rule is written (paid plans send the template as
// written) with a warning that says what to change.

import { resolveSurfaceTokens } from "../../../web/design-system/src/theme/direction.mjs"
import {
    clampMarkSize,
    clampPx,
    contrastRatio,
    EmailBrand,
    emailPalette,
    EmailMark,
    MARK_DEFAULT_SIZE,
    markPathProblem,
    MAX_BUTTON_RADIUS,
    MAX_CARD_BORDER_WIDTH,
    MAX_CARD_RADIUS,
    MIN_TEXT_CONTRAST,
    normalizeMarkPath,
} from "../src/Services/Mail/EmailLayout.js"

/** The platform gateway's limits for the embedded copy (AuthMailMark.ts in the platform). */
export const MARK_MAX_BYTES = 100 * 1024
export const MARK_MAX_SIDE = 1024

const HEX = /^#[0-9a-fA-F]{6}$/
const DEFAULT_ACCENT = "#1f6feb"

type Json = Record<string, unknown>

export interface ResolvedBrand {
    brand: Omit<EmailBrand, "siteUrl">
    /** One sentence each, saying what to change. Printed by the codegen; never fatal. */
    warnings: string[]
}

/** Reads a file the site serves at `sitePath` ("/brand/icon.png"); undefined when it is not in the repo. */
export type AssetReader = (sitePath: string) => Uint8Array | undefined

export function object(value: unknown): Json {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {}
}

export function text(value: unknown): string {
    return typeof value === "string" ? value.trim() : ""
}

function hexColor(value: unknown): string | undefined {
    const color = text(value)
    return HEX.test(color) ? color.toLowerCase() : undefined
}

export interface MarkImage {
    type: "png" | "jpeg" | "gif"
    width: number
    height: number
}

/** The image's type and declared size, read from its bytes (as the gateway does); undefined when it is not a PNG, JPEG or GIF. */
export function inspectMarkImage(bytes: Uint8Array): MarkImage | undefined {
    const at = (index: number): number => bytes[index] ?? 0
    const be16 = (index: number): number => (at(index) << 8) | at(index + 1)
    const be32 = (index: number): number => be16(index) * 65536 + be16(index + 2)
    const le16 = (index: number): number => at(index) | (at(index + 1) << 8)
    const startsWith = (...signature: number[]): boolean =>
        signature.every((byte, index) => at(index) === byte)

    if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
        // IHDR is the first chunk: width and height at 16 and 20.
        return bytes.length >= 24 && be32(12) === 0x49484452
            ? { type: "png", width: be32(16), height: be32(20) }
            : undefined
    }
    if (startsWith(0x47, 0x49, 0x46, 0x38) && (at(4) === 0x37 || at(4) === 0x39) && at(5) === 0x61) {
        return bytes.length >= 10 ? { type: "gif", width: le16(6), height: le16(8) } : undefined
    }
    if (startsWith(0xff, 0xd8)) {
        // Walk the segments to the first frame header (SOF0-SOF15 but DHT, JPG and DAC).
        let offset = 2
        while (offset + 9 <= bytes.length) {
            if (at(offset) !== 0xff) {
                return undefined
            }
            const marker = at(offset + 1)
            if (marker === 0xff) {
                offset += 1
                continue
            }
            if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                return { type: "jpeg", width: be16(offset + 7), height: be16(offset + 5) }
            }
            if (marker === 0xd9 || marker === 0xda) {
                return undefined
            }
            offset += 2 + be16(offset + 2)
        }
    }
    return undefined
}

/** What the gateway would say about this file on the free plan, as sentences that say what to change. */
export function markFileProblems(sitePath: string, bytes: Uint8Array | undefined): string[] {
    if (bytes === undefined) {
        return [
            `${sitePath} is not in web/app/public/. The platform fetches the mark from your deployed site when it sends; if nothing is served there, sign-in mail goes without it. Add the file or change the path.`,
        ]
    }
    const problems: string[] = []
    if (bytes.length > MARK_MAX_BYTES) {
        problems.push(
            `${sitePath} is ${Math.ceil(bytes.length / 1024)} KB; the platform embeds at most ${MARK_MAX_BYTES / 1024} KB on the free plan. Export a smaller file (a 56 px PNG is a few KB).`,
        )
    }
    const image = inspectMarkImage(bytes)
    if (image === undefined) {
        problems.push(
            `${sitePath} is not a PNG, JPEG or GIF by its content (the platform checks the bytes, not the name). Save it as a real PNG.`,
        )
    } else if (image.width > MARK_MAX_SIDE || image.height > MARK_MAX_SIDE) {
        problems.push(
            `${sitePath} is ${image.width}x${image.height} px; the platform embeds at most ${MARK_MAX_SIDE} px a side on the free plan. Export it at twice the shown size (56 px for the default 28).`,
        )
    }
    return problems
}

/**
 * The mark: `email.mark` when set, else the app icon (`marketing.brand.icon`).
 * Only a source the platform accepts is returned. The shown size is clamped
 * (clampMarkSize); when none is given it is MARK_DEFAULT_SIZE high in the
 * file's own shape. The file should be twice the shown size for 2x screens.
 */
export function resolveMark(
    email: Json,
    marketingBrand: Json,
    readAsset: AssetReader,
): { mark?: EmailMark; warnings: string[] } {
    const explicit = object(email.mark)
    const explicitSrc = text(explicit.src)
    const fromIcon = explicitSrc === ""
    if (fromIcon && email.mark === false) {
        return { warnings: [] }
    }
    const src = fromIcon ? text(marketingBrand.icon) : explicitSrc
    const setting = fromIcon ? "marketing.brand.icon" : "email.mark.src"
    if (src === "") {
        return { warnings: [] }
    }
    const pathProblem = markPathProblem(src)
    if (pathProblem !== undefined) {
        return {
            warnings: [
                `${setting} "${src}" is not used as the email mark: ${pathProblem}${fromIcon ? ' Or set "email": { "mark": { "src": ... } } in repobot.project.json.' : ""}`,
            ],
        }
    }
    const sitePath = normalizeMarkPath(src)
    const bytes = readAsset(sitePath)
    const warnings = markFileProblems(sitePath, bytes).map(
        (problem) => `The email mark (${setting}) would be left out of free-plan sign-in mail: ${problem}`,
    )
    const image = bytes !== undefined ? inspectMarkImage(bytes) : undefined
    // No size given: the default height, the file's own shape (a wordmark is wide).
    const explicitSize = !fromIcon && (explicit.width !== undefined || explicit.height !== undefined)
    const size = explicitSize
        ? clampMarkSize(explicit.width, explicit.height)
        : image !== undefined && image.width > 0 && image.height > 0
          ? clampMarkSize((MARK_DEFAULT_SIZE * image.width) / image.height, MARK_DEFAULT_SIZE)
          : clampMarkSize(MARK_DEFAULT_SIZE, MARK_DEFAULT_SIZE)
    return {
        mark: {
            src: sitePath,
            ...size,
            ...(!fromIcon && explicit.wordmark === true ? { wordmark: true } : {}),
        },
        warnings,
    }
}

/** The look fields of EmailBrand that `repobot.project.json` `email.*` sets (docs/mail.md#the-look). */
export type EmailLook = Pick<
    EmailBrand,
    | "ground"
    | "card"
    | "ink"
    | "buttonText"
    | "cardBorder"
    | "cardBorderWidth"
    | "cardRadius"
    | "buttonRadius"
>

const LOOK_COLOURS = ["ground", "card", "ink", "buttonText", "cardBorder"] as const
const LOOK_SIZES = [
    ["cardBorderWidth", MAX_CARD_BORDER_WIDTH],
    ["cardRadius", MAX_CARD_RADIUS],
    ["buttonRadius", MAX_BUTTON_RADIUS],
] as const

/**
 * The look: each `email.<key>` when set, else the design direction's email
 * tokens (`resolveSurfaceTokens(theme, "email")`: repobot.theme.json
 * `direction` with `surfaces.email` over it), else nothing (the neutral
 * layout). A colour that would not read is replaced, with a warning, so the
 * generated file holds what is actually sent.
 */
function round(ratio: number): number {
    return Math.round(ratio * 10) / 10
}

export function resolveLook(
    email: Json,
    theme: Json,
    accent: string,
): { look: EmailLook; warnings: string[] } {
    const tokens = resolveSurfaceTokens(theme, "email")
    const fromDirection: Record<string, string | number | undefined> = tokens
        ? {
              ground: tokens.ground,
              card: tokens.surface,
              ink: tokens.ink,
              buttonText: tokens.accentInk,
              cardBorder: tokens.outlineColor,
              cardBorderWidth: tokens.outline,
              cardRadius: tokens.radius.lg,
              buttonRadius: tokens.radius.control,
          }
        : {}
    const warnings: string[] = []
    const look: Record<string, string | number> = {}
    for (const key of LOOK_COLOURS) {
        const raw = email[key]
        const own = hexColor(raw)
        if (raw !== undefined && own === undefined) {
            warnings.push(
                `email.${key} ${JSON.stringify(raw)} is not a colour like "#0f766e"; it is ignored.`,
            )
        }
        const value = own ?? fromDirection[key]
        if (typeof value === "string") {
            look[key] = value
        }
    }
    for (const [key, max] of LOOK_SIZES) {
        const raw = email[key]
        if (raw !== undefined && typeof raw !== "number") {
            warnings.push(`email.${key} ${JSON.stringify(raw)} is not a number of px; it is ignored.`)
        }
        const value = clampPx(typeof raw === "number" ? raw : fromDirection[key], 0, max)
        if (value !== undefined) {
            look[key] = value
        }
    }
    // Hold the colours to what the layout would draw (emailPalette), and say so.
    const palette = emailPalette({ name: "", accent, ...look })
    const drawn: Record<string, string> = {
        ground: palette.page,
        card: palette.card,
        ink: palette.ink,
        buttonText: palette.buttonText,
    }
    const directionName: Record<string, string> = {
        ground: "ground",
        card: "surface",
        ink: "ink",
        buttonText: "accentInk",
    }
    for (const key of ["ground", "card", "ink", "buttonText"]) {
        const wanted = look[key]
        if (typeof wanted === "string" && wanted !== drawn[key]) {
            const source = key in email ? `email.${key}` : `the design direction's ${directionName[key]}`
            const why =
                key === "buttonText"
                    ? `${wanted} does not read on the accent (${round(contrastRatio(wanted, accent))}:1, under ${MIN_TEXT_CONTRAST}:1)`
                    : key === "ink"
                      ? `${wanted} does not read on the card (${round(contrastRatio(wanted, palette.card))}:1, under ${MIN_TEXT_CONTRAST}:1)`
                      : `${wanted} is a mid-tone no text reads on (under ${MIN_TEXT_CONTRAST}:1)`
            warnings.push(`${source} ${why}; email uses ${drawn[key]}.`)
            look[key] = drawn[key]!
        }
    }
    return { look: look as EmailLook, warnings }
}

export function resolveBrand(
    project: Json,
    theme: Json,
    readAsset: AssetReader = () => undefined,
): ResolvedBrand {
    const marketing = object(project.marketing)
    const email = object(project.email)
    const themeBrand = object(theme.brand)
    const directionAccent = resolveSurfaceTokens(theme, "email")?.accent
    const accent = hexColor(email.accent) ?? directionAccent ?? hexColor(themeBrand.primary) ?? DEFAULT_ACCENT
    // brand.primaryDark is the dark twin of brand.primary: not of a direction's other accent.
    const accentFromDirection = hexColor(email.accent) === undefined && directionAccent !== undefined
    const accentDark =
        hexColor(email.accentDark) ??
        (accentFromDirection && directionAccent !== hexColor(themeBrand.primary)
            ? undefined
            : hexColor(themeBrand.primaryDark))
    const company = text(email.company)
    const { mark, warnings } = resolveMark(email, object(marketing.brand), readAsset)
    const { look, warnings: lookWarnings } = resolveLook(email, theme, accent)
    return {
        brand: {
            name: text(marketing.siteName),
            accent,
            ...(accentDark !== undefined ? { accentDark } : {}),
            ...(company !== "" ? { company } : {}),
            ...(mark !== undefined ? { mark } : {}),
            ...look,
        },
        warnings: [...warnings, ...lookWarnings],
    }
}

export function brandSource(brand: Omit<EmailBrand, "siteUrl">): string {
    const lines = [
        `// GENERATED by \`npm run codegen:emails\` from repobot.project.json and`,
        `// repobot.theme.json (docs/mail.md#the-brand). Do not edit: change those`,
        `// documents and run the command.`,
        `import type { EmailBrand } from "./EmailLayout.js"`,
        ``,
        `export const generatedEmailBrand: Omit<EmailBrand, "siteUrl"> = {`,
        `    name: ${JSON.stringify(brand.name)},`,
        `    accent: ${JSON.stringify(brand.accent)},`,
    ]
    if (brand.accentDark !== undefined) {
        lines.push(`    accentDark: ${JSON.stringify(brand.accentDark)},`)
    }
    if (brand.company !== undefined) {
        lines.push(`    company: ${JSON.stringify(brand.company)},`)
    }
    if (brand.mark !== undefined) {
        const { src, width, height, wordmark } = brand.mark
        const fields = [`src: ${JSON.stringify(src)}`, `width: ${width}`, `height: ${height}`]
        if (wordmark === true) {
            fields.push(`wordmark: true`)
        }
        lines.push(`    mark: { ${fields.join(", ")} },`)
    }
    for (const key of [...LOOK_COLOURS, ...LOOK_SIZES.map(([size]) => size)]) {
        const value = brand[key]
        if (value !== undefined) {
            lines.push(`    ${key}: ${JSON.stringify(value)},`)
        }
    }
    lines.push(`}`, ``)
    return lines.join("\n")
}
