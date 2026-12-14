import { style, styleVariants } from "@vanilla-extract/css"
import { vars } from "../theme/tokens.css"

export const base = style({
    display: "inline-flex",
    alignItems: "center",
    height: "22px",
    padding: `0 ${vars.space.sm}`,
    borderRadius: vars.radius.pill,
    fontSize: vars.fontSize.xs,
    fontWeight: 600,
    fontFamily: vars.fontFamily.body,
    whiteSpace: "nowrap",
})

export const tone = styleVariants({
    neutral: {
        backgroundColor: vars.color.muted,
        color: vars.color.textSecondary,
    },
    success: {
        backgroundColor: vars.color.successSurface,
        color: vars.color.success,
    },
    danger: {
        backgroundColor: vars.color.dangerSurface,
        color: vars.color.danger,
    },
    warning: {
        backgroundColor: vars.color.warningSurface,
        color: vars.color.warning,
    },
    info: {
        backgroundColor: vars.color.infoSurface,
        color: vars.color.info,
    },
    accent: {
        backgroundColor: vars.color.surfaceHover,
        // accentHover is the accent moved away from the ground (darker in light mode,
        // lighter in dark): small text on the tint stays readable (4.5:1).
        color: vars.color.accentHover,
    },
})
