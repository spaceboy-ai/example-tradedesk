import { style } from "@vanilla-extract/css"
import { vars } from "../theme/tokens.css"

export const container = style({
    display: "flex",
    flexDirection: "column",
    gap: vars.space.lg,
})

export const toolbar = style({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: vars.space.md,
    flexWrap: "wrap",
})

export const title = style({
    margin: 0,
    fontSize: vars.fontSize.xl,
    fontWeight: 800,
    color: vars.color.textPrimary,
})

export const toolbarActions = style({
    display: "flex",
    alignItems: "center",
    gap: vars.space.sm,
    // On a phone the search shrinks, then the action wraps, instead of running off the screen.
    flexWrap: "wrap",
    maxWidth: "100%",
})

export const searchBox = style({
    flex: "0 1 260px",
    minWidth: 0,
})

export const skeletonTable = style({
    display: "flex",
    flexDirection: "column",
    gap: vars.space.sm,
    padding: vars.space.lg,
    backgroundColor: vars.color.surface,
    border: `1px solid ${vars.color.border}`,
    borderRadius: vars.radius.md,
})

export const footer = style({
    display: "flex",
    justifyContent: "center",
    padding: `${vars.space.sm} 0`,
})
