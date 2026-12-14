import { globalStyle, style } from "@vanilla-extract/css"
import { marketing } from "./theme/marketingTheme.css"
import { scaledSpace } from "./theme/feelBridge"
import {
    ATOMIC_ROOT,
    MIRRORBALL_ROOT,
    ctaPrimary,
    section,
    sectionHeaderCentered,
    sectionKicker,
    sectionTitle,
    spot1,
} from "./shared.css"

export const wrap = style([section, sectionHeaderCentered])

export const kicker = sectionKicker

export const title = sectionTitle

export const form = style({
    display: "flex",
    gap: 10,
    justifyContent: "center",
    flexWrap: "wrap",
})

export const input = style({
    width: "min(320px, 100%)",
    fontSize: 15,
    fontFamily: "inherit",
    color: marketing.color.text,
    background: marketing.color.surface,
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusControl,
    padding: "13px 16px",
    outline: "none",
    selectors: {
        "&:focus": { borderColor: marketing.color.accent },
        "&::placeholder": { color: marketing.color.subtle },
    },
})

export const button = style([
    ctaPrimary,
    {
        fontFamily: "inherit",
    },
])

// The honeypot input: present in the DOM for bots to fill, invisible and
// unreachable for humans (off-screen, untabbable, hidden from readers).
// display:none would work too, but many bots skip display:none fields.
export const trap = style({
    position: "absolute",
    left: "-9999px",
    width: 1,
    height: 1,
    opacity: 0,
    pointerEvents: "none",
})

export const confirmation = style({
    marginTop: 14,
    fontSize: 14,
    fontWeight: 600,
    color: marketing.color.accent,
})

// ------------------------------------------------------------ intake card

/**
 * The intake card: a surface plate that asks the one question, offers the
 * answers as icon tiles, and takes a callback. It carries the page's own
 * surface and ink, so it reads the same over a photograph or the paper.
 */
export const intake = style({
    width: "100%",
    maxWidth: 400,
    textAlign: "left",
    color: marketing.color.text,
    background: marketing.color.surface,
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusCard,
    boxShadow: marketing.shape.shadowCard,
    padding: "22px 22px 20px",
})

export const intakeHeading = style({
    fontFamily: marketing.font.display,
    fontWeight: marketing.display.weight,
    fontSize: 24,
    lineHeight: 1.15,
    letterSpacing: marketing.display.tracking,
    margin: "0 0 16px",
})

export const intakeForm = style({
    display: "grid",
    gap: 10,
})

export const intakeChoices = style({
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(54px, 1fr))",
    gap: 6,
    border: 0,
    margin: "0 0 4px",
    padding: 0,
    minWidth: 0,
})

export const intakeLegend = style({
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
})

export const intakeChoice = style({
    position: "relative",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 6,
    padding: "12px 6px 10px",
    fontSize: 13,
    fontWeight: 600,
    color: marketing.color.subtle,
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusControl,
    cursor: "pointer",
    transition: "border-color 160ms ease, color 160ms ease",
    selectors: {
        "&:hover": { color: marketing.color.text },
        "&:focus-within": { outline: `2px solid ${marketing.color.accent}`, outlineOffset: 2 },
    },
})

export const intakeChoiceOn = style({
    color: marketing.color.text,
    borderColor: marketing.color.accent,
    boxShadow: `inset 0 0 0 1px ${marketing.color.accent}`,
})

export const intakeRadio = style({
    position: "absolute",
    opacity: 0,
    pointerEvents: "none",
})

export const intakeInput = style([input, { width: "100%", boxSizing: "border-box" }])

export const intakeButton = style([button, { width: "100%", justifyContent: "center" }])

export const body = style({
    fontSize: 16,
    lineHeight: 1.6,
    color: marketing.color.subtle,
    maxWidth: 560,
    margin: "0 auto 30px",
})

export const channels = style({
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: `${scaledSpace(22)} ${scaledSpace(48)}`,
})

/**
 * The channels trailer under the detail-form card. Without its own top
 * margin the phone/email/office columns sat flush against the card's
 * bottom border (`channels` alone carries no outer spacing — in
 * `contact-block` the body copy above provides it).
 */
export const channelsTrailer = style([
    channels,
    {
        marginTop: scaledSpace(34),
    },
])

export const channel = style({
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 4,
})

export const channelLabel = style({
    fontSize: 11.5,
    fontWeight: 700,
    letterSpacing: "0.12em",
    textTransform: "uppercase",
    color: marketing.color.subtle,
})

export const channelValue = style({
    fontSize: 15.5,
    fontWeight: 600,
    color: marketing.color.text,
})

export const channelLink = style([
    channelValue,
    {
        color: marketing.color.accent,
        textDecoration: "none",
        selectors: {
            "&:hover": { textDecoration: "underline" },
        },
    },
])

// -------------------------------------------------------------- detail form

/** The multi-field card: a bordered surface so the form reads as a place. */
export const detailForm = style({
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: 14,
    width: "min(640px, 100%)",
    margin: "0 auto",
    padding: scaledSpace(26),
    textAlign: "left",
    background: marketing.color.surface,
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusCard,
    boxShadow: marketing.shape.shadowCard,
    "@media": {
        "screen and (max-width: 560px)": {
            gridTemplateColumns: "minmax(0, 1fr)",
        },
    },
})

export const detailField = style({
    display: "grid",
    gap: 6,
})

export const detailFieldFull = style({
    gridColumn: "1 / -1",
})

export const detailLabel = style({
    fontSize: 12.5,
    fontWeight: 700,
    letterSpacing: "0.04em",
    color: marketing.color.text,
})

export const detailInput = style([
    input,
    {
        width: "100%",
        boxSizing: "border-box",
        padding: "11px 14px",
    },
])

export const detailTextarea = style([
    detailInput,
    {
        minHeight: 120,
        resize: "vertical",
        lineHeight: 1.5,
    },
])

export const detailSelect = style([
    detailInput,
    {
        // The native chrome would ignore the register's radius and border;
        // restyling as an input keeps selects in the same voice, with a
        // hand-drawn chevron so the affordance survives appearance: none.
        appearance: "none",
        backgroundImage:
            "linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%)",
        backgroundPosition: "calc(100% - 19px) 50%, calc(100% - 14px) 50%",
        backgroundSize: "5px 5px, 5px 5px",
        backgroundRepeat: "no-repeat",
        paddingRight: 36,
        cursor: "pointer",
    },
])

export const detailSubmitRow = style({
    gridColumn: "1 / -1",
    display: "flex",
    justifyContent: "flex-start",
    marginTop: 4,
})

/*
 * `atomic` (midcentury): the order card — hung from an ink rule, labels in
 * tracked geometric caps, and the channel links and confirmation in the
 * burnt-orange ink (the mustard is for fields of color, not small type).
 */
globalStyle(`${ATOMIC_ROOT} ${detailForm}`, {
    borderTop: `2px solid ${marketing.color.text}`,
})

globalStyle(`${ATOMIC_ROOT} ${detailLabel}`, {
    fontSize: 11.5,
    fontWeight: 600,
    letterSpacing: "0.16em",
    textTransform: "uppercase",
})

globalStyle(`${ATOMIC_ROOT} ${channelLink}, ${ATOMIC_ROOT} ${confirmation}`, {
    color: spot1,
})

// mirrorball: pill controls, but the message box keeps soft corners — a
// fully round textarea reads as a stretched button.
globalStyle(`${MIRRORBALL_ROOT} ${detailTextarea}`, { borderRadius: 18 })

// ------------------------------------------------------------ quote list
// `quote-list`: the request-a-quote desk — the list panel beside the form.

const QUOTE_MONO = "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"

export const wrapQuote = style({ textAlign: "left" })

export const quoteGrid = style({
    display: "grid",
    gridTemplateColumns: "minmax(0, 0.9fr) minmax(0, 1.1fr)",
    gap: scaledSpace(40),
    alignItems: "start",
    "@media": { "(max-width: 900px)": { gridTemplateColumns: "1fr", gap: scaledSpace(28) } },
})

globalStyle(`${quoteGrid} ${detailForm}`, { width: "100%", margin: 0, boxSizing: "border-box" })
globalStyle(`${quoteGrid} ${body}`, { margin: "0 0 18px", maxWidth: "none" })

export const quotePanel = style({ minWidth: 0 })

export const quoteTitle = style({
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
    fontFamily: marketing.font.display,
    fontWeight: marketing.display.weight,
    fontSize: 22,
    color: marketing.color.text,
    margin: 0,
    paddingBottom: 12,
    borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
})

export const quoteCount = style({ fontFamily: QUOTE_MONO, fontSize: 13, color: marketing.color.accent })

export const quoteEmpty = style({
    padding: `${scaledSpace(20)} 0`,
    fontSize: 15,
    lineHeight: 1.6,
    color: marketing.color.subtle,
    borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
})

globalStyle(`${quoteEmpty} p`, { margin: "0 0 10px" })

export const quoteBrowse = style({
    fontWeight: 700,
    color: marketing.color.text,
    textDecoration: "none",
    selectors: { "&:hover": { color: marketing.color.accent } },
})

export const quoteLines = style({ listStyle: "none", margin: 0, padding: 0 })

export const quoteLine = style({
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) 92px 32px",
    alignItems: "center",
    gap: 12,
    padding: "12px 0",
    borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
})

export const quoteLineText = style({ display: "grid", gap: 3, minWidth: 0 })

export const quoteLineLabel = style({ fontSize: 14, lineHeight: 1.4, color: marketing.color.text })

export const quotePart = style({ fontFamily: QUOTE_MONO, fontSize: 12, color: marketing.color.subtle })

export const quoteQty = style({ display: "grid", gap: 2 })

export const quoteQtyLabel = style({ fontFamily: QUOTE_MONO, fontSize: 10.5, color: marketing.color.subtle })

export const quoteQtyInput = style({
    width: "100%",
    boxSizing: "border-box",
    fontFamily: "inherit",
    fontSize: 14,
    color: marketing.color.text,
    background: marketing.color.surface,
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusControl,
    padding: "7px 8px",
    selectors: { "&:focus": { outline: `2px solid ${marketing.color.accent}`, outlineOffset: 1 } },
})

export const quoteRemove = style({
    width: 32,
    height: 32,
    fontSize: 18,
    lineHeight: 1,
    color: marketing.color.subtle,
    background: "transparent",
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusControl,
    cursor: "pointer",
    selectors: { "&:hover": { color: marketing.color.text, borderColor: marketing.color.text } },
})

export const quoteChannels = style({
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: scaledSpace(20),
    marginTop: scaledSpace(28),
})

globalStyle(`${quoteChannels} ${channel}`, { alignItems: "flex-start" })

export const quoteSent = style({
    padding: scaledSpace(26),
    background: marketing.color.surface,
    border: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: marketing.shape.radiusCard,
})

export const quoteSentLines = style({
    listStyle: "none",
    margin: "16px 0",
    padding: 0,
    display: "grid",
    gap: 6,
    fontSize: 14,
    color: marketing.color.text,
})

globalStyle(`${quoteSentLines} li`, {
    display: "flex",
    justifyContent: "space-between",
    gap: 12,
    paddingBottom: 6,
    borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
})

export const quoteRestart = style([ctaPrimary, { fontFamily: "inherit" }])
