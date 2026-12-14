import {
    MarketingBlogList,
    MarketingCardGrid,
    MarketingCarousel,
    MarketingCatalog,
    MarketingComparison,
    MarketingContentSplit,
    MarketingCtaBanner,
    MarketingFaq,
    MarketingFeatureGrid,
    MarketingFooter,
    MarketingGallery,
    MarketingHero,
    MarketingHighlights,
    MarketingLeadForm,
    MarketingLogos,
    MarketingNav,
    MarketingPage,
    MarketingPricing,
    MarketingQuoteProvider,
    MarketingRichProse,
    MarketingSchedule,
    MarketingShell,
    MarketingShowcase,
    MarketingSocialProof,
    MarketingStats,
    MarketingSteps,
    MarketingTeam,
    MarketingTestimonials,
    type LandingConfig,
    type LandingSection,
} from "@ui"
import { submitForm } from "@base/core"
import React, { useState } from "react"
import { useSnapshot } from "valtio"
import { postAuthRouteLabel, postAuthRoutePath, routes } from "../../Config/Router"
import { runtime } from "../../Config/Runtime"
import { isGuestSession, withSignedInAppEntry } from "./landingAuthLinks"
import { quoteCounterLink, shellChrome, withQuoteCounter } from "./landingChrome"
import { heroPlate, withoutHeroPlate } from "./heroPlateContent"
import { sectionTone } from "./landingTone"
import { LandingHeroPlate } from "./LandingHeroPlate"
import { LandingToneBand } from "./LandingToneBand"
import { LandingUtilityBar } from "./LandingUtilityBar"
import "./LandingRenderer.styles.css"
import { useQuoteList } from "./quoteList"

const DEFAULT_LEAD_KEY = "landing-lead-email"
const DEFAULT_LEAD_FORM_KEY = "inquiry"

export interface LandingRendererProps {
    config: LandingConfig
    /** localStorage key for the pre-deploy lead-capture fallback. */
    leadStorageKey?: string
    /** The managed-forms key lead submissions post under (default "inquiry"). */
    leadFormKey?: string
    /**
     * Bespoke blocks rendered directly AFTER a matching section, inside the
     * shell (keyed by the section's id, falling back to its type) — how a
     * pack mounts an interactive companion under a kernel section without
     * re-composing the whole page: the fitness packs hang the booking
     * widget under "schedule" this way.
     */
    sectionTrailers?: Record<string, React.ReactNode>
}

/**
 * The landing kernel binder: maps a `LandingConfig` to marketing sections
 * and owns the page-level runtime concerns — the style preset scope and
 * lead-capture delivery. Section types double as anchor ids, so nav links
 * like `{ anchor: "pricing" }` need no wiring.
 *
 * Lead capture posts through the managed forms pipeline (same-origin
 * /__forms/submit — see docs/landing.md): on a deployed site the owner gets
 * an email and a dashboard entry with zero setup. Outside a deploy (sandbox
 * dev server) the client falls back to a localStorage write, so the submit
 * interaction always completes. Full-stack apps that want submissions in
 * their own database can still point `join` at a mutation instead
 * (docs/adding-a-domain.md).
 *
 * The page's quote list (quoteList.ts, localStorage `quote-list:v1`) is
 * provided to every section: catalog rows add to it, and a `quote-list`
 * lead form submits its lines as `items`.
 *
 * The binder also owns the kernel's app-side vocabulary around the
 * sections: a section's `tone` (landingTone.ts) sets it on the preset's
 * other appearance, the shell's `chrome` (landingChrome.ts) adds the
 * utility bar over the nav and the live quote-list counter in it, and a
 * hero's `plate` (heroPlateContent.ts) sets an annotated photograph beside
 * its copy.
 */
export function LandingRenderer({
    config,
    leadStorageKey = DEFAULT_LEAD_KEY,
    leadFormKey = DEFAULT_LEAD_FORM_KEY,
    sectionTrailers,
}: LandingRendererProps): React.ReactElement {
    const [joined, setJoined] = useState(() => localStorage.getItem(leadStorageKey) !== null)
    const quoteList = useQuoteList()

    const join = (email: string, details?: Record<string, string>, extra?: Record<string, unknown>): void => {
        // Optimistic: the confirmation state flips immediately; submitForm
        // never throws and falls back to localStorage when undeliverable.
        // The fallback record lives beside the joined marker (not on it):
        // leadStorageKey always holds the plain email — that's the kernel's
        // pinned promise — while the structured submission keeps its own key.
        // A phone-first intake (the hero's `tel` contact) submits no email:
        // the number rides in details, and the marker holds the number.
        const contact = email !== "" ? { email } : {}
        void submitForm({
            formKey: leadFormKey,
            fields: {
                ...(details !== undefined && Object.keys(details).length > 0
                    ? { ...contact, ...details }
                    : contact),
                ...extra,
            },
            fallbackStorageKey: `${leadStorageKey}.submission`,
        })
        localStorage.setItem(leadStorageKey, email !== "" ? email : (details?.phone ?? ""))
        setJoined(true)
    }

    const auth = useSnapshot(runtime.store.auth)

    const preset = config.style.preset
    const chrome = shellChrome(config.shell)
    const countedShell =
        chrome.quoteCounter !== undefined
            ? withQuoteCounter(config.shell, quoteCounterLink(chrome.quoteCounter, quoteList.lines.length))
            : config.shell
    const shell =
        auth.status === "signedIn" && !isGuestSession(auth.token)
            ? withSignedInAppEntry(countedShell, { label: postAuthRouteLabel, href: postAuthRoutePath }, [
                  routes.login.path,
                  routes.signup.path,
              ])
            : countedShell

    return (
        <MarketingQuoteProvider value={quoteList}>
            <MarketingPage preset={preset} overrides={config.style.overrides}>
                {chrome.utility !== undefined ? (
                    <LandingUtilityBar preset={preset} content={chrome.utility} />
                ) : null}
                {/* MarketingShell is a fragment (nav, children, footer), so the nav
                    and footer render through their own shells to take a tone. */}
                <LandingToneBand preset={preset} tone={chrome.navTone} placement="nav">
                    <MarketingShell nav={shell?.nav}>{null}</MarketingShell>
                </LandingToneBand>
                <MarketingShell>
                    {config.sections.map((section, index) => (
                        // Section identity for the platform's preview editor: the
                        // wrapper carries which manifest section rendered here so
                        // hit-testing can resolve a DOM point to a section (the
                        // anchor id inside is the *type*, which collides for
                        // duplicates). display:contents generates no box, so the
                        // wrapper is invisible to layout and CSS; tools that need
                        // its geometry read the first element child's rect.
                        <div
                            key={`${section.type}-${index}`}
                            style={{ display: "contents" }}
                            data-rb-section={section.id ?? section.type}
                            data-rb-section-type={section.type}
                            data-rb-section-index={index}
                            // The rendered layout variant, for the platform's
                            // layout chooser to mark current. Absent when neither
                            // the document nor the code config declares one (the
                            // component's own default renders).
                            {...(section.variant !== undefined
                                ? { "data-rb-section-variant": section.variant }
                                : {})}
                        >
                            <LandingToneBand preset={preset} tone={sectionTone(section)}>
                                <LandingSectionView section={section} joined={joined} onJoin={join} />
                                {sectionTrailers?.[section.id ?? section.type]}
                            </LandingToneBand>
                        </div>
                    ))}
                </MarketingShell>
                <LandingToneBand preset={preset} tone={chrome.footerTone} placement="footer">
                    <MarketingShell
                        footer={shell?.footer}
                        newsletterJoined={joined}
                        onNewsletterSubmit={join}
                    >
                        {null}
                    </MarketingShell>
                </LandingToneBand>
            </MarketingPage>
        </MarketingQuoteProvider>
    )
}

/**
 * One registered section, rendered. Exported for pack pages that compose
 * bespoke blocks (an audio player, a countdown) BETWEEN kernel sections:
 * they render MarketingPage/MarketingShell themselves and map their kernel
 * sections through this view, so the section vocabulary stays one
 * implementation however a page interleaves it.
 */
export function LandingSectionView({
    section,
    joined,
    onJoin,
}: {
    section: LandingSection
    joined: boolean
    onJoin: (email: string, details?: Record<string, string>, extra?: Record<string, unknown>) => void
}): React.ReactElement {
    const anchorId = section.type
    switch (section.type) {
        case "nav":
            return <MarketingNav variant={section.variant} anchorId={anchorId} {...section.content} />
        case "hero": {
            const plate = heroPlate(section)
            const hero = (
                <MarketingHero
                    variant={section.variant}
                    anchorId={anchorId}
                    {...withoutHeroPlate(section.content)}
                    formJoined={joined}
                    onFormSubmit={onJoin}
                />
            )
            return plate !== undefined ? <LandingHeroPlate plate={plate} hero={hero} /> : hero
        }
        case "social-proof":
            return <MarketingSocialProof variant={section.variant} anchorId={anchorId} {...section.content} />
        case "feature-grid":
            return <MarketingFeatureGrid variant={section.variant} anchorId={anchorId} {...section.content} />
        case "steps":
            return <MarketingSteps variant={section.variant} anchorId={anchorId} {...section.content} />
        case "testimonials":
            return (
                <MarketingTestimonials variant={section.variant} anchorId={anchorId} {...section.content} />
            )
        case "pricing":
            return <MarketingPricing variant={section.variant} anchorId={anchorId} {...section.content} />
        case "faq":
            return <MarketingFaq variant={section.variant} anchorId={anchorId} {...section.content} />
        case "showcase":
            return <MarketingShowcase variant={section.variant} anchorId={anchorId} {...section.content} />
        case "highlights":
            return <MarketingHighlights variant={section.variant} anchorId={anchorId} {...section.content} />
        case "content-split":
            return (
                <MarketingContentSplit variant={section.variant} anchorId={anchorId} {...section.content} />
            )
        case "rich-prose":
            return <MarketingRichProse variant={section.variant} anchorId={anchorId} {...section.content} />
        case "card-grid":
            return <MarketingCardGrid variant={section.variant} anchorId={anchorId} {...section.content} />
        case "carousel":
            return <MarketingCarousel variant={section.variant} anchorId={anchorId} {...section.content} />
        case "gallery":
            return <MarketingGallery variant={section.variant} anchorId={anchorId} {...section.content} />
        case "logos":
            return <MarketingLogos variant={section.variant} anchorId={anchorId} {...section.content} />
        case "stats":
            return <MarketingStats variant={section.variant} anchorId={anchorId} {...section.content} />
        case "comparison":
            return <MarketingComparison variant={section.variant} anchorId={anchorId} {...section.content} />
        case "schedule":
            return <MarketingSchedule variant={section.variant} anchorId={anchorId} {...section.content} />
        case "team":
            return <MarketingTeam variant={section.variant} anchorId={anchorId} {...section.content} />
        case "blog-list":
            return <MarketingBlogList variant={section.variant} anchorId={anchorId} {...section.content} />
        case "cta-banner":
            return <MarketingCtaBanner variant={section.variant} anchorId={anchorId} {...section.content} />
        case "lead-form":
            return (
                <MarketingLeadForm
                    variant={section.variant}
                    anchorId={anchorId}
                    {...section.content}
                    joined={joined}
                    onSubmit={onJoin}
                />
            )
        case "footer":
            return <MarketingFooter variant={section.variant} anchorId={anchorId} {...section.content} />
        case "catalog":
            return <MarketingCatalog variant={section.variant} anchorId={anchorId} {...section.content} />
    }
}
