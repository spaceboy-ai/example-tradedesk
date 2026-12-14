import { globalStyle } from "@vanilla-extract/css"

/*
 * A section's CTA pair sits in a stretching flex row, so a register that
 * enlarges one button (heavier, bigger, more padded) stretches its partner
 * to the same height with the label left at the top. The pair's buttons
 * center their labels in whatever height the row gives them.
 */
globalStyle(
    `[data-rb-section] :has(> a[data-rb-text-field="primaryCta.label"] + a[data-rb-text-field="secondaryCta.label"]) > a[data-rb-text-field$="Cta.label"]`,
    {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
    },
)
