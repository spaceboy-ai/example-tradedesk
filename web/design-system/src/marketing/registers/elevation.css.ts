import { globalStyle } from "@vanilla-extract/css"
import { marketing } from "../theme/marketingTheme.css"
import { scaledSpace } from "../theme/feelBridge"
import * as plate from "../MarketingAnnotatedPlate.styles.css"
import * as catalog from "../MarketingCatalog.styles.css"
import * as features from "../MarketingFeatureGrid.styles.css"
import * as hero from "../MarketingHero.styles.css"
import * as lead from "../MarketingLeadForm.styles.css"
import * as showcase from "../MarketingShowcase.styles.css"
import * as steps from "../MarketingSteps.styles.css"
import { scriptFont, sectionKicker } from "../shared.css"

/*
 * `elevation`: the drawing set. A statement hero whose media is a plate
 * (it carries `proof` or a `pin`) sets the headline flush left, the pitch
 * and the asks in the right column, and the photograph full width beneath
 * as the elevation: its proof figures glazed into the glass as lites
 * between hairline mullions under a transom, its pin as the sheet's
 * title block on the paper. On phones the lites leave the photograph and
 * sit under it in two columns. Kickers read like drawing labels (a short
 * rule, mono caps); part numbers, counts, callout tags and title blocks
 * are set in the mono script face; catalog chips are schedule tabs, not
 * pills. Numbered steps are a ruled schedule read left to right, the
 * timeline's marks are squared callout tags, cover tiles stand as
 * portrait bays, and the checklist is a squared certificate schedule
 * rather than a hanging card. Everything reads the marketing contract, so
 * every preset's light and dark paint through; only the copy over the
 * photograph is white.
 */
const E = '[data-marketing-treatment~="elevation"]'
const HERO = `${E} ${hero.statement}:has(${hero.statementPlate})`
const PHONE = "(max-width: 640px)"
const NARROW = "(max-width: 900px)"

// ------------------------------------------------------------ the labels
// Heroes on the paper (statement, split) wear the drawing label too;
// badges over a photograph keep their own plate.
const LABELS = [sectionKicker, `${hero.statement} ${hero.badge}`, `${hero.split} ${hero.badge}`]
    .map((selector) => `${E} ${selector}`)
    .join(", ")
const LABEL_RULES = LABELS.split(", ")
    .map((selector) => `${selector}::before`)
    .join(", ")

globalStyle(LABELS, {
    display: "inline-flex",
    alignItems: "center",
    gap: 10,
    fontFamily: scriptFont,
    fontSize: 12,
    fontWeight: 400,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: marketing.color.accent,
    background: "none",
    border: "none",
    borderRadius: 0,
    padding: 0,
})

globalStyle(LABEL_RULES, {
    content: '""',
    width: 28,
    height: 0,
    borderTop: `${marketing.shape.borderWidth} solid currentColor`,
})

// Over a photograph the accent word is set in italic alone: bronze on a
// blue-hour facade would sink into the glass.
globalStyle(`${E} ${hero.fullBleed} ${hero.accentWord}`, { color: "inherit" })

// ------------------------------------------------------------ the elevation hero
globalStyle(HERO, {
    display: "grid",
    gridTemplateColumns: "minmax(0, 7fr) minmax(0, 5fr)",
    gridTemplateAreas: '"badge badge" "headline sub" "headline cta" "plate plate"',
    columnGap: scaledSpace(56),
    alignItems: "end",
    padding: `${scaledSpace(64)} 0 ${scaledSpace(40)}`,
    "@media": {
        [NARROW]: {
            gridTemplateColumns: "minmax(0, 1fr)",
            gridTemplateAreas: '"badge" "headline" "sub" "cta" "plate"',
            padding: `${scaledSpace(40)} 0 ${scaledSpace(28)}`,
        },
    },
})

globalStyle(`${HERO} ${hero.badge}`, {
    gridArea: "badge",
    justifySelf: "start",
    marginBottom: scaledSpace(22),
})

globalStyle(`${HERO} ${hero.headline}`, {
    gridArea: "headline",
    fontSize: `calc(clamp(42px, 6.4vw, 92px) * ${marketing.display.scale})`,
    lineHeight: 0.98,
    maxWidth: "none",
    textWrap: "balance",
})

globalStyle(`${HERO} ${hero.subheadline}`, {
    gridArea: "sub",
    margin: 0,
    fontSize: 17,
    maxWidth: 460,
    "@media": { [NARROW]: { marginTop: scaledSpace(20) } },
})

globalStyle(`${HERO} ${hero.ctaRow}`, {
    gridArea: "cta",
    alignSelf: "start",
    marginTop: scaledSpace(24),
})

globalStyle(`${HERO} ${hero.statementPlate}`, {
    gridArea: "plate",
    marginTop: scaledSpace(48),
    border: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
    "@media": { [NARROW]: { marginTop: scaledSpace(32) } },
})

globalStyle(`${HERO} ${hero.statementPlate} ${hero.media}`, { margin: 0 })

globalStyle(`${HERO} ${hero.statementPlate} ${hero.mediaImg}`, {
    display: "block",
    width: "100%",
    height: "auto",
    aspectRatio: "16 / 7",
    objectFit: "cover",
    borderRadius: 0,
    border: "none",
    boxShadow: "none",
    "@media": { [PHONE]: { aspectRatio: "4 / 3" } },
})

// The lites: the proof glazed into the photograph, one figure per lite.
globalStyle(`${HERO} ${hero.statementProof}`, {
    position: "absolute",
    inset: 0,
    margin: 0,
    border: "none",
    gridTemplateColumns: "none",
    gridAutoFlow: "column",
    gridAutoColumns: "minmax(0, 1fr)",
    pointerEvents: "none",
    color: "#ffffff", // theme-exempt: figures glazed into the photograph are white in every theme
    background: "linear-gradient(to top, rgba(9, 11, 14, 0.66), rgba(9, 11, 14, 0) 58%)", // theme-exempt: photographic scrim
    "@media": {
        [PHONE]: {
            position: "static",
            gridAutoFlow: "row",
            gridTemplateColumns: "1fr 1fr",
            color: marketing.color.text,
            background: "none",
            borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
        },
    },
})

// The transom bar across every lite.
globalStyle(`${HERO} ${hero.statementProof}::before`, {
    content: '""',
    position: "absolute",
    left: 0,
    right: 0,
    top: "28%",
    borderTop: "1px solid rgba(255, 255, 255, 0.5)", // theme-exempt: mullion hairline over the photograph
    "@media": { [PHONE]: { display: "none" } },
})

globalStyle(`${HERO} ${hero.statementProof} ${hero.proofItem}`, {
    justifyContent: "flex-start",
    padding: `0 ${scaledSpace(20)} ${scaledSpace(22)}`,
    borderLeft: "1px solid rgba(255, 255, 255, 0.5)", // theme-exempt: mullion hairline over the photograph
    "@media": {
        [PHONE]: {
            padding: `${scaledSpace(14)} 12px ${scaledSpace(12)} 0`,
            borderLeft: "none",
            borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
        },
    },
})

globalStyle(`${HERO} ${hero.statementProof} ${hero.proofItem}:first-child`, { borderLeft: "none" })

globalStyle(`${HERO} ${hero.statementProof} ${hero.proofLabel}`, {
    fontFamily: scriptFont,
    fontSize: 11,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: "rgba(255, 255, 255, 0.82)", // theme-exempt: secondary copy over the photograph
    "@media": { [PHONE]: { color: marketing.color.subtle } },
})

globalStyle(`${HERO} ${hero.statementProof} ${hero.proofUnit}`, { fontFamily: scriptFont, fontSize: 12 })

// The title block: the pin on the paper, ruled like a drawing's corner.
globalStyle(`${HERO} ${hero.statementPin}`, {
    top: 0,
    right: 0,
    width: "min(320px, calc(100% - 32px))",
    background: marketing.color.pageBg,
    border: "none",
    borderLeft: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
    borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
    borderRadius: 0,
    boxShadow: "none",
    "@media": {
        [PHONE]: {
            width: "100%",
            marginTop: 0,
            borderLeft: "none",
            borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
            borderBottom: "none",
        },
    },
})

globalStyle(`${HERO} ${hero.pinKicker}`, {
    fontFamily: scriptFont,
    fontWeight: 400,
    letterSpacing: "0.08em",
})

globalStyle(`${HERO} ${hero.pinMeta}`, { fontFamily: scriptFont, fontSize: 12 })

// ------------------------------------------------------------ the schedule
globalStyle(
    [
        catalog.meta,
        catalog.count,
        catalog.part,
        catalog.partLabel,
        catalog.groupNumber,
        catalog.badge,
        catalog.docType,
        catalog.docMeta,
        catalog.specLabel,
        catalog.trayCount,
        plate.tag,
        plate.point,
        plate.titleLabel,
        plate.titleValue,
        plate.keynoteNumber,
        lead.quotePart,
        lead.quoteCount,
        lead.quoteQtyLabel,
    ]
        .map((cls) => `${E} ${cls}`)
        .join(", "),
    { fontFamily: scriptFont },
)

globalStyle(`${E} ${catalog.table} th`, {
    fontFamily: scriptFont,
    fontWeight: 400,
    letterSpacing: "0.06em",
})

globalStyle(`${E} ${catalog.chip}`, {
    fontFamily: scriptFont,
    fontSize: 12,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    borderRadius: 0,
})

globalStyle(`${E} ${catalog.badge}`, { borderRadius: 0 })

globalStyle(`${E} ${plate.frame}`, {
    borderColor: marketing.color.text,
    borderRadius: 0,
})

// ------------------------------------------------------------ the schedule of steps
globalStyle(`${E} ${steps.row}`, {
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: 0,
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
    borderBottom: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    "@media": { [PHONE]: { gridTemplateColumns: "minmax(0, 1fr)" } },
})

globalStyle(`${E} ${steps.card}`, {
    background: "none",
    border: "none",
    borderLeft: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    borderRadius: 0,
    boxShadow: "none",
    padding: `${scaledSpace(20)} ${scaledSpace(20)} ${scaledSpace(26)}`,
    "@media": {
        [PHONE]: {
            borderLeft: "none",
            borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
            padding: `${scaledSpace(16)} 0 ${scaledSpace(18)}`,
        },
    },
})

globalStyle(`${E} ${steps.card}:first-child`, {
    borderLeft: "none",
    "@media": { [PHONE]: { borderTop: "none" } },
})

globalStyle(`${E} ${steps.number}`, {
    display: "block",
    width: "auto",
    height: "auto",
    borderRadius: 0,
    background: "none",
    fontFamily: scriptFont,
    fontSize: 12,
    fontWeight: 400,
    letterSpacing: "0.08em",
    color: marketing.color.accent,
    marginBottom: scaledSpace(28),
    "@media": { [PHONE]: { marginBottom: scaledSpace(10) } },
})

globalStyle(`${E} ${steps.card} ${steps.stepTitle}`, {
    fontWeight: marketing.display.weight,
    fontSize: `calc(22px * ${marketing.display.scale})`,
    lineHeight: 1.15,
})

globalStyle(`${E} ${steps.timelineDot}`, {
    borderRadius: 0,
    background: marketing.color.surface,
    border: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
    color: marketing.color.text,
    fontFamily: scriptFont,
    fontSize: 12,
    fontWeight: 400,
})

// ------------------------------------------------------------ the bays
globalStyle(`${E} ${showcase.collectionsGrid}`, {
    gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
    gap: `${scaledSpace(28)} ${scaledSpace(20)}`,
    "@media": {
        [PHONE]: { gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: `${scaledSpace(22)} 14px` },
    },
})

globalStyle(`${E} ${showcase.collectionsGrid} ${showcase.collectionCover}`, {
    aspectRatio: "3 / 4",
    borderRadius: 0,
})

// ------------------------------------------------------------ the certificate schedule
globalStyle(`${E} ${features.checklistLayout}`, { justifyItems: "stretch" })

globalStyle(`${E} ${features.checklistLayoutMedia}`, {
    gridTemplateColumns: "minmax(0, 0.9fr) minmax(0, 1.1fr)",
    gap: scaledSpace(40),
    alignItems: "start",
    "@media": { [NARROW]: { gridTemplateColumns: "minmax(0, 1fr)", gap: scaledSpace(24) } },
})

globalStyle(`${E} ${features.checklistHanger}`, {
    maxWidth: "none",
    marginLeft: 0,
    marginTop: 0,
    filter: "none",
    transform: "none",
})

globalStyle(`${E} ${features.checklistCard}`, {
    WebkitMaskImage: "none",
    maskImage: "none",
    background: "none",
    border: "none",
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
    borderRadius: 0,
    padding: `${scaledSpace(20)} 0 0`,
})

globalStyle(`${E} ${features.checklistCard}::before`, { display: "none" })

globalStyle(`${E} ${features.checklistCardTitle}, ${E} ${features.checklistBody}`, { textAlign: "left" })

globalStyle(`${E} ${features.checklistCardTitle}`, {
    fontFamily: scriptFont,
    fontSize: 12,
    fontWeight: 400,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
})

globalStyle(`${E} ${features.checklistItems}`, {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
    columnGap: scaledSpace(32),
})

globalStyle(`${E} ${features.checklistItem}`, {
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.line}`,
    padding: "16px 0",
})

globalStyle(`${E} ${features.checklistBox}`, {
    width: 22,
    height: 22,
    borderRadius: 0,
    borderColor: marketing.color.text,
    background: "none",
    color: marketing.color.accent,
})

globalStyle(`${E} ${features.checklistItemTitle}`, {
    fontWeight: marketing.display.weight,
    fontSize: `calc(19px * ${marketing.display.scale})`,
})

// ------------------------------------------------------------ the catalog by category
// Each category reads as a schedule row: its head in the margin, its
// families beside it, so a one-family shelf never leaves a gutter of air.
globalStyle(`${E} ${catalog.group}:has(> ${catalog.groupHead})`, {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 3fr)",
    columnGap: scaledSpace(32),
    borderTop: `${marketing.shape.borderWidth} solid ${marketing.color.text}`,
    paddingTop: scaledSpace(18),
    "@media": { [NARROW]: { gridTemplateColumns: "minmax(0, 1fr)" } },
})

globalStyle(`${E} ${catalog.group} > ${catalog.groupHead}`, {
    gridTemplateColumns: "auto minmax(0, 1fr)",
    alignContent: "start",
    rowGap: scaledSpace(10),
    borderTop: "none",
    paddingTop: 0,
})

globalStyle(`${E} ${catalog.group} > ${catalog.groupHead} ${catalog.groupSummary}`, {
    gridColumn: "2 / -1",
    fontSize: 14,
})
