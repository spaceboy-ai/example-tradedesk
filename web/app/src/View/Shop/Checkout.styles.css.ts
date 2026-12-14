import { style } from "@vanilla-extract/css"

/**
 * Shared styles for the checkout journey pages (test, success, cancelled,
 * subscribe, test billing). The base classes are the look a theme WITHOUT a
 * direction has always had (accent/body font follow the brand overlay).
 * The `*Directed` classes are added by CheckoutLayout only when
 * repobot.theme.json declares a direction (`useSurfaceProps("checkout")`
 * returns tokens): they paint from the `--sb-*` custom properties the
 * layout's root sets — ground, surface, ink, card outline/shadow/radius,
 * display font for headings, accent + accent ink for the primary action.
 * See docs/payments.md "Checkout journey pages".
 */

const paper = "#f7f2e9"
const ink = "#231c14"
const accent = "var(--pack-accent, #1d4e56)"

const serif = '"Fraunces", Georgia, "Times New Roman", serif'
const sans = "var(--pack-font, Sora, system-ui, sans-serif)"

export const page = style({
    minHeight: "100vh",
    display: "grid",
    placeContent: "center",
    padding: "2rem 1rem",
    background: paper,
    color: ink,
    fontFamily: sans,
    boxSizing: "border-box",
})

export const card = style({
    // Padding inside the width, and never wider than the screen less the page's gutters.
    boxSizing: "border-box",
    width: "min(26rem, calc(100vw - 2rem))",
    background: "#fffdf8",
    border: "1px solid rgba(35, 28, 20, 0.1)",
    borderRadius: "16px",
    padding: "clamp(1.25rem, 6vw, 2.2rem)",
    display: "grid",
    gap: "1.4rem",
    boxShadow: "0 24px 60px rgba(35, 28, 20, 0.14)",
})

export const testBanner = style({
    margin: 0,
    padding: "0.65rem 0.9rem",
    borderRadius: "8px",
    background: "#fdf3dc",
    border: "1px solid #e5c882",
    color: "#7a5a17",
    fontSize: "0.8rem",
    fontWeight: 600,
    letterSpacing: "0.02em",
    textAlign: "center",
})

export const heading = style({
    margin: 0,
    fontFamily: serif,
    fontSize: "1.7rem",
    fontWeight: 500,
    letterSpacing: "-0.01em",
})

export const subtext = style({
    margin: 0,
    fontSize: "0.92rem",
    lineHeight: 1.6,
    color: "rgba(35, 28, 20, 0.7)",
})

export const summary = style({
    display: "grid",
    gap: "0.55rem",
    padding: "1.1rem 1.2rem",
    borderRadius: "10px",
    background: "rgba(29, 78, 86, 0.06)",
    border: "1px solid rgba(29, 78, 86, 0.14)",
})

export const summaryRow = style({
    display: "flex",
    justifyContent: "space-between",
    gap: "1rem",
    fontSize: "0.92rem",
})

export const summaryLabel = style({
    color: "rgba(35, 28, 20, 0.6)",
})

export const summaryValue = style({
    fontWeight: 600,
})

export const mockField = style({
    display: "grid",
    gap: "0.35rem",
})

export const mockFieldLabel = style({
    fontSize: "0.72rem",
    fontWeight: 600,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: "rgba(35, 28, 20, 0.55)",
})

export const mockInput = style({
    fontFamily: "IBM Plex Mono, monospace",
    fontSize: "0.95rem",
    padding: "0.7rem 0.85rem",
    borderRadius: "8px",
    border: "1px dashed rgba(35, 28, 20, 0.3)",
    background: "rgba(35, 28, 20, 0.03)",
    color: "rgba(35, 28, 20, 0.65)",
})

export const payButton = style({
    appearance: "none",
    border: "none",
    cursor: "pointer",
    background: accent,
    color: paper,
    fontFamily: sans,
    fontSize: "0.98rem",
    fontWeight: 600,
    padding: "0.9rem 1.4rem",
    borderRadius: "999px",
    // Also used on links (download, "Back to <app>"): read as a button.
    textAlign: "center",
    textDecoration: "none",
    transition: "transform 120ms ease",
    ":hover": { transform: "translateY(-1px)" },
    ":disabled": { opacity: 0.6, cursor: "wait", transform: "none" },
})

export const successMark = style({
    width: "3.4rem",
    height: "3.4rem",
    borderRadius: "50%",
    display: "grid",
    placeContent: "center",
    background: "rgba(29, 78, 86, 0.1)",
    color: accent,
    fontSize: "1.5rem",
})

export const orderRef = style({
    margin: 0,
    fontFamily: "IBM Plex Mono, monospace",
    fontSize: "0.78rem",
    color: "rgba(35, 28, 20, 0.55)",
    overflowWrap: "anywhere",
})

export const backLink = style({
    // A full-height tap target on a phone.
    display: "inline-flex",
    alignItems: "center",
    minHeight: "44px",
    fontSize: "0.88rem",
    fontWeight: 600,
    color: accent,
    textDecoration: "none",
    ":hover": { textDecoration: "underline" },
})

export const errorText = style({
    margin: 0,
    fontSize: "0.88rem",
    color: "#8c2f22",
})

// ── Direction (only applied when the theme declares one) ────────────────────

export const pageDirected = style({
    background: "var(--sb-ground)",
    color: "var(--sb-ink)",
    fontFamily: "var(--sb-body-font)",
})

export const cardDirected = style({
    background: "var(--sb-surface)",
    border: "var(--sb-outline)",
    borderRadius: "var(--sb-radius-lg)",
    boxShadow: "var(--sb-shadow)",
})

export const testBannerDirected = style({
    borderRadius: "var(--sb-radius-sm)",
})

export const headingDirected = style({
    fontFamily: "var(--sb-display-font)",
    color: "var(--sb-ink)",
})

export const mutedDirected = style({
    color: "var(--sb-ink-muted)",
})

export const summaryDirected = style({
    background: "var(--sb-ground)",
    border: "1px solid var(--sb-hairline)",
    borderRadius: "var(--sb-radius-md)",
})

export const mockInputDirected = style({
    borderRadius: "var(--sb-radius-control)",
    borderColor: "var(--sb-hairline)",
    color: "var(--sb-ink-muted)",
})

export const payButtonDirected = style({
    background: "var(--sb-accent)",
    color: "var(--sb-accent-ink)",
    fontFamily: "var(--sb-body-font)",
    borderRadius: "var(--sb-radius-control)",
    ":hover": { background: "var(--sb-accent-hover)" },
})

export const successMarkDirected = style({
    background: "var(--sb-accent)",
    color: "var(--sb-accent-ink)",
})

export const backLinkDirected = style({
    color: "var(--sb-ink)",
})
