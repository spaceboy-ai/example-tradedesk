import { globalStyle, style } from "@vanilla-extract/css"
import { atPhone, ck } from "./consoleTheme.css"
import { field, form } from "./Controls.styles.css"

export const backdrop = style({
    position: "fixed",
    inset: 0,
    zIndex: 100,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "16px",
    background: ck.overlay,
})

export const card = style({
    width: "min(480px, 100%)",
    maxHeight: "calc(100dvh - 32px)",
    overflowY: "auto",
    display: "grid",
    gap: "14px",
    padding: "22px",
    border: `1px solid ${ck.line2}`,
    borderRadius: ck.radius.lg,
    background: ck.surface,
    boxShadow: ck.dialogShadow,
    "@media": { [atPhone]: { padding: "18px 16px" } },
})
export const cardWide = style({ width: "min(640px, 100%)" })
export const title = style({ margin: 0, fontSize: "17px", lineHeight: 1.35, fontWeight: 650, color: ck.ink })
export const body = style({ margin: 0, color: ck.text })
export const actions = style({
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: "8px",
    marginTop: "4px",
})
globalStyle(`${card} ${form} > ${field}`, { maxWidth: "none" })

/* A sheet: the full height of the window at the right, its head and foot pinned. */
export const sheetBackdrop = style({ justifyContent: "flex-end", alignItems: "stretch", padding: 0 })
export const sheet = style({
    display: "flex",
    flexDirection: "column",
    width: "min(var(--ck-sheet, 720px), 100vw)",
    height: "100dvh",
    borderLeft: `1px solid ${ck.line2}`,
    background: ck.surface,
    boxShadow: ck.dialogShadow,
})
export const sheetHead = style({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    padding: "14px 24px",
    borderBottom: `1px solid ${ck.line}`,
    "@media": { [atPhone]: { padding: "12px 16px" } },
})
export const sheetBody = style({
    flex: 1,
    overflowY: "auto",
    padding: "20px 24px 24px",
    display: "grid",
    gap: "16px",
    alignContent: "start",
    "@media": { [atPhone]: { padding: "16px" } },
})
export const sheetFoot = style({
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: "8px",
    padding: "12px 24px",
    borderTop: `1px solid ${ck.line}`,
    "@media": { [atPhone]: { padding: "12px 16px" } },
})
export const close = style({
    display: "grid",
    placeItems: "center",
    width: "32px",
    height: "32px",
    padding: 0,
    border: 0,
    borderRadius: ck.radius.sm,
    background: "transparent",
    color: ck.quiet,
    cursor: "pointer",
    ":hover": { background: ck.band, color: ck.ink },
})

/* A value shown once (a new key's secret, a share link). */
export const once = style({
    padding: "14px 16px",
    border: `1px solid ${ck.line2}`,
    borderLeft: `3px solid ${ck.accent}`,
    borderRadius: ck.radius.md,
    background: ck.band,
    display: "grid",
    gap: "10px",
})
globalStyle(`${once} p`, { margin: 0, fontSize: "13px", color: ck.text })
export const onceHead = style({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
})
