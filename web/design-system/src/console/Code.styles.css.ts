import { globalStyle, style, styleVariants } from "@vanilla-extract/css"
import { atPhone, ck, code } from "./consoleTheme.css"

export const copy = style({
    flex: "none",
    padding: "4px 10px",
    border: `1px solid ${code.line}`,
    borderRadius: ck.radius.sm,
    background: "transparent",
    color: code.text,
    font: `500 12px/1.4 ${ck.sans}`,
    cursor: "pointer",
    ":hover": { borderColor: code.dim },
})
export const copyLight = style({
    color: ck.ink,
    borderColor: ck.line2,
    background: ck.surface,
    ":hover": { borderColor: ck.ink },
})

export const box = style({
    minWidth: 0,
    borderRadius: ck.radius.lg,
    overflow: "hidden",
    background: code.bg,
    color: code.text,
    boxShadow: `0 0 0 1px ${code.line}`,
})
export const bar = style({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    minHeight: "40px",
    padding: "6px 10px 6px 16px",
    background: code.bar,
    borderBottom: `1px solid ${code.line}`,
})
export const title = style({
    font: `12px/1.3 ${ck.mono}`,
    color: code.dim,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
})
export const tabs = style({ display: "flex", gap: "2px", minWidth: 0, overflowX: "auto" })
export const tab = style({
    whiteSpace: "nowrap",
    padding: "4px 8px",
    border: 0,
    borderRadius: "5px",
    background: "transparent",
    color: code.dim,
    font: `12px/1.3 ${ck.mono}`,
    cursor: "pointer",
    ":hover": { color: code.text },
    selectors: { "&[aria-selected='true']": { background: code.line, color: code.text } },
})
export const pre = style({
    margin: 0,
    padding: "14px 16px 16px",
    overflow: "auto",
    font: `13px/1.7 ${ck.mono}`,
    whiteSpace: "pre",
    tabSize: 2,
    "@media": { [atPhone]: { fontSize: "12px" } },
})
export const wrapLines = style({})
globalStyle(`${wrapLines} ${pre}`, {
    "@media": { [atPhone]: { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } },
})
export const after = style({
    padding: "8px 16px",
    borderTop: `1px solid ${code.line}`,
    borderBottom: `1px solid ${code.line}`,
    background: code.bar,
    font: `12px/1.3 ${ck.mono}`,
    color: code.dim,
})
export const line = style({ display: "block", minHeight: "1.7em" })
export const lineMark = style({
    margin: "0 -16px",
    padding: "0 16px 0 13px",
    borderLeft: `3px solid ${code.str}`,
    background: `color-mix(in srgb, ${code.str} 12%, transparent)`,
})
export const prompt = style({ color: code.dim, userSelect: "none" })
export const token = styleVariants({
    comment: { color: code.dim, fontStyle: "italic" },
    dim: { color: code.dim },
    ok: { color: code.ok },
    num: { color: code.ok },
    str: { color: code.str },
    key: { color: code.key },
})

/* A short command inside text or a card, on the dark ground. */
export const cmd = style({
    display: "block",
    padding: "8px 10px",
    borderRadius: ck.radius.sm,
    background: code.bg,
    color: code.text,
    boxShadow: `0 0 0 1px ${code.line}`,
    font: `12px/1.5 ${ck.mono}`,
    overflowWrap: "anywhere",
})

/* The one thing to copy and hand to an agent; `lead` on the dark ground. */
export const card = style({
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.lg,
    padding: "14px 16px 16px",
    background: ck.band,
})
export const cardLead = style({
    padding: "16px 14px 16px 20px",
    border: 0,
    background: code.bg,
    boxShadow: `0 0 0 1px ${code.line}, 0 12px 32px -16px color-mix(in srgb, black 45%, transparent)`,
})
export const callCard = style({ width: "100%", maxWidth: "720px", background: ck.surface })
export const cardHead = style({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    marginBottom: "8px",
})
export const cardLabel = style({
    font: `600 12px/1.3 ${ck.mono}`,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: ck.quiet,
})
globalStyle(`${cardLead} ${cardLabel}`, { color: code.dim })
export const cardText = style({
    margin: 0,
    font: `500 15px/1.55 ${ck.mono}`,
    color: ck.ink,
    overflowWrap: "anywhere",
})
globalStyle(`${cardLead} ${cardText}`, { color: code.text, fontSize: "16px", lineHeight: 1.5 })
globalStyle(`${cardLead} ${copy}`, {
    padding: "7px 14px",
    fontSize: "13px",
    fontWeight: 600,
    background: code.text,
    color: code.bg,
    borderColor: code.text,
})
export const callText = style({
    margin: 0,
    font: `13px/1.6 ${ck.mono}`,
    color: ck.ink,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
})
export const note = style({ margin: "10px 0 0", fontSize: "13px", lineHeight: 1.5, color: ck.quiet })

/* A secret on one line: cut in the middle, revealed only on request, copied without showing. */
export const secret = style({
    display: "flex",
    alignItems: "center",
    gap: "4px",
    minWidth: 0,
    minHeight: "36px",
    padding: "0 4px 0 12px",
    border: `1px solid ${ck.line}`,
    borderRadius: ck.radius.sm,
    background: ck.band,
})
export const secretValue = style({
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    font: `13px/1.4 ${ck.mono}`,
    color: ck.ink,
})
export const iconButton = style({
    display: "inline-grid",
    placeItems: "center",
    flex: "none",
    width: "28px",
    height: "28px",
    padding: 0,
    border: "1px solid transparent",
    borderRadius: ck.radius.sm,
    background: "transparent",
    color: ck.quiet,
    cursor: "pointer",
    ":hover": { background: ck.surface, borderColor: ck.line, color: ck.ink },
})
export const iconButtonDone = style({ color: ck.ok })
