import { style } from "@vanilla-extract/css"
import { atPhone, ck } from "./consoleTheme.css"

/* Search first and growing, then filter chips, then Reset when anything is set. */
export const toolbar = style({
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
    padding: "12px 16px",
    borderBottom: `1px solid ${ck.line}`,
    "@media": { [atPhone]: { padding: "10px 12px" } },
})
export const toolbarBare = style({ padding: 0, borderBottom: 0 })

export const search = style({ position: "relative", flex: "1 1 240px", maxWidth: "380px", minWidth: 0 })
export const searchIcon = style({
    position: "absolute",
    left: "10px",
    top: "50%",
    marginTop: "-8px",
    color: ck.quiet,
    pointerEvents: "none",
})
export const searchInput = style({
    width: "100%",
    height: "32px",
    padding: "0 10px 0 32px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.sm,
    background: ck.surface,
    color: ck.ink,
    font: `14px/1.4 ${ck.sans}`,
    "::placeholder": { color: ck.quiet, opacity: 0.8 },
    ":hover": { borderColor: ck.quiet },
    selectors: { "&::-webkit-search-cancel-button": { display: "none" } },
})

export const chip = style({
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    height: "32px",
    padding: "0 12px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.pill,
    background: ck.surface,
    color: ck.text,
    font: `13px/1 ${ck.sans}`,
    whiteSpace: "nowrap",
    cursor: "pointer",
    ":hover": { borderColor: ck.ink, color: ck.ink },
    selectors: {
        "&[data-active='true']": { background: ck.ink, borderColor: ck.ink, color: ck.ground },
        "&[aria-expanded='true']": { borderColor: ck.ink },
    },
})
export const chipName = style({ opacity: 0.75 })
export const chipValue = style({ fontWeight: 600 })

export const reset = style({
    padding: "0 4px",
    border: 0,
    background: "transparent",
    color: ck.ink,
    font: `600 13px/32px ${ck.sans}`,
    textDecoration: "underline",
    textDecorationColor: ck.line2,
    textUnderlineOffset: "3px",
    cursor: "pointer",
    ":hover": { textDecorationColor: ck.ink },
})
export const toolbarEnd = style({ marginLeft: "auto", display: "flex", alignItems: "center", gap: "8px" })

/* A menu or a listbox fixed to the window. */
export const popup = style({
    position: "fixed",
    zIndex: 60,
    margin: 0,
    padding: "4px",
    listStyle: "none",
    overflowY: "auto",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.md,
    background: ck.surface,
    boxShadow: ck.menuShadow,
    display: "grid",
    gap: "2px",
})
export const option = style({
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) 16px",
    alignItems: "center",
    gap: "2px 10px",
    width: "100%",
    padding: "7px 10px",
    border: 0,
    borderRadius: ck.radius.sm,
    background: "transparent",
    color: ck.ink,
    font: `14px/1.35 ${ck.sans}`,
    textAlign: "left",
    cursor: "pointer",
    selectors: {
        "&[data-active='true'], &:hover, &:focus-visible": { background: ck.band, outline: "none" },
    },
})
export const optionLabel = style({ fontWeight: 500, fontSize: "14px" })
export const optionText = style({ gridColumn: "1", fontSize: "13px", color: ck.quiet })
export const optionCheck = style({ gridRow: "1", gridColumn: "2", color: ck.ink })

export const picker = style({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    width: "100%",
    minHeight: "36px",
    padding: "6px 10px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.sm,
    background: ck.surface,
    color: ck.ink,
    font: `14px/1.4 ${ck.sans}`,
    textAlign: "left",
    cursor: "pointer",
    ":hover": { borderColor: ck.quiet },
    selectors: { "&[aria-expanded='true']": { borderColor: ck.ink } },
})
export const pickerChevron = style({ flex: "none", color: ck.quiet })
