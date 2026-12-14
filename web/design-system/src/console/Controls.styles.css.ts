import { globalStyle, style, styleVariants } from "@vanilla-extract/css"
import { atDrawer, ck, reducedMotion } from "./consoleTheme.css"

export const button = style({
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
    minHeight: "44px",
    padding: "0 18px",
    borderRadius: ck.radius.button,
    font: `600 15px/1 ${ck.sans}`,
    textDecoration: "none",
    border: "1px solid transparent",
    cursor: "pointer",
    whiteSpace: "nowrap",
    transition: `color ${ck.fast}, background-color ${ck.fast}, border-color ${ck.fast}`,
    selectors: {
        "&:disabled, &[aria-disabled='true']": { opacity: 0.45, cursor: "not-allowed" },
    },
    "@media": { [reducedMotion]: { transition: "none" } },
})

export const buttonSize = styleVariants({
    md: {},
    sm: { minHeight: "36px", padding: "0 14px", fontSize: "14px" },
    xs: {
        minHeight: "28px",
        padding: "0 10px",
        borderRadius: ck.radius.sm,
        fontSize: "13px",
        fontWeight: 500,
    },
})

export const buttonVariant = styleVariants({
    primary: {
        background: ck.ink,
        color: ck.ground,
        selectors: {
            "&:hover:not(:disabled)": { background: ck.accent, color: ck.accentText },
        },
    },
    secondary: {
        background: ck.surface,
        color: ck.ink,
        borderColor: ck.line2,
        selectors: { "&:hover:not(:disabled)": { borderColor: ck.ink } },
    },
    danger: {
        background: ck.surface,
        color: ck.bad,
        borderColor: `color-mix(in srgb, ${ck.bad} 45%, transparent)`,
        selectors: { "&:hover:not(:disabled)": { borderColor: ck.bad } },
    },
    plain: {
        minHeight: 0,
        padding: 0,
        border: 0,
        background: "transparent",
        color: ck.ink,
        fontWeight: 500,
        textDecoration: "underline",
        textDecorationColor: ck.line2,
        textUnderlineOffset: "3px",
        selectors: { "&:hover:not(:disabled)": { textDecorationColor: ck.ink } },
    },
})

export const input = style({
    minWidth: 0,
    width: "100%",
    minHeight: "36px",
    padding: "7px 10px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.sm,
    background: ck.surface,
    color: ck.ink,
    font: `14px/1.4 ${ck.sans}`,
    "::placeholder": { color: ck.quiet, opacity: 0.8 },
    selectors: {
        "&:hover": { borderColor: ck.quiet },
        "&[aria-invalid='true']": { borderColor: ck.bad },
        "&:disabled": { opacity: 0.6, cursor: "not-allowed" },
    },
})

export const inputMono = style({ fontFamily: ck.mono, fontSize: "13px" })
export const textArea = style({ resize: "vertical", minHeight: "88px" })

/** A native select with a chevron 12 px from its edge, drawn in the text colour. */
export const selectWrap = style({ position: "relative", display: "block", minWidth: 0, width: "100%" })
export const select = style({
    appearance: "none",
    WebkitAppearance: "none",
    paddingRight: "34px",
    cursor: "pointer",
})
export const selectChevron = style({
    position: "absolute",
    right: "12px",
    top: "50%",
    width: "12px",
    height: "12px",
    marginTop: "-6px",
    color: ck.quiet,
    pointerEvents: "none",
})

export const field = style({ display: "grid", gap: "6px", minWidth: 0, alignContent: "start" })
export const fieldWide = style({ gridColumn: "1 / -1" })
export const fieldLabel = style({ fontSize: "13px", fontWeight: 600, color: ck.ink })
export const fieldHint = style({ fontSize: "12px", color: ck.quiet })
export const fieldError = style({ fontSize: "12px", color: ck.bad })
export const fieldValue = style({
    minHeight: "36px",
    display: "flex",
    alignItems: "center",
    fontSize: "14px",
    color: ck.ink,
})

/** A column of fields at most 440 px wide, or (`grid`) two to a row. */
export const form = style({ display: "grid", gap: "14px", justifyItems: "stretch" })
globalStyle(`${form} > ${field}`, { width: "100%", maxWidth: "440px" })
export const formGrid = style({
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    alignItems: "start",
    "@media": { [atDrawer]: { gridTemplateColumns: "minmax(0, 1fr)" } },
})
globalStyle(`${formGrid} > ${field}`, { maxWidth: "none" })
export const formRow = style({
    display: "flex",
    flexWrap: "wrap",
    alignItems: "flex-end",
    gap: "10px",
    "@media": { [atDrawer]: { flexDirection: "column", alignItems: "stretch" } },
})
globalStyle(`${formRow} > ${field}`, { flex: "1 1 200px", maxWidth: "320px" })
globalStyle(`${formRow} > ${field}`, {
    "@media": { [atDrawer]: { flex: "none", maxWidth: "none" } },
})

export const formGroup = style({
    display: "grid",
    gap: "10px",
    minWidth: 0,
    selectors: {
        "& + &": { marginTop: "4px", paddingTop: "14px", borderTop: `1px solid ${ck.line}` },
    },
})

export const switchRoot = style({
    position: "relative",
    display: "inline-block",
    flex: "none",
    width: "36px",
    height: "20px",
    padding: 0,
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.pill,
    background: ck.band,
    cursor: "pointer",
    "::after": {
        content: "",
        position: "absolute",
        top: "2px",
        left: "2px",
        width: "14px",
        height: "14px",
        borderRadius: "50%",
        background: ck.surface,
        boxShadow: `0 0 0 1px ${ck.line2}`,
        transition: `transform ${ck.fast}`,
    },
    selectors: {
        "&[aria-checked='true']": { background: ck.ink, borderColor: ck.ink },
        "&[aria-checked='true']::after": { transform: "translateX(16px)", boxShadow: "none" },
        "&:disabled": { opacity: 0.5, cursor: "not-allowed" },
    },
})

export const check = style({
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "14px",
    cursor: "pointer",
})
globalStyle(`${check} input`, { width: "16px", height: "16px", margin: 0, accentColor: ck.ink })

/** A setting: what it is on the left, its switch on the right. */
export const setting = style({
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    alignItems: "start",
    gap: "4px 16px",
    padding: "12px 0",
    borderBottom: `1px solid ${ck.line}`,
    selectors: { "&:last-child": { borderBottom: 0 } },
})
export const settingLabel = style({ fontSize: "14px", fontWeight: 600, color: ck.ink })
export const settingText = style({ margin: "2px 0 0", fontSize: "13px", color: ck.quiet })
export const settingControl = style({
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "13px",
})
