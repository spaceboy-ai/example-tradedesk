import type { MarketingCta, MarketingNavLink, MarketingShellConfig } from "@ui"
import type { LandingTone } from "./landingTone"

/**
 * Optional site chrome around the marketing nav, carried on a code config's
 * `shell` (chrome content lives in code, like the nav's own links):
 *
 * - `utility` — a slim bar above the nav: short location/label items on the
 *   left (any of which may link), small links and a phone number on the
 *   right. On phones it keeps the first item and the phone.
 * - `quoteCounter` — a live "Quote list · N" link in the nav that reads the
 *   visitor's quote list (`quote-list:v1`, see quoteList.ts) and goes to the
 *   quote page.
 * - `navTone` / `footerTone` — the nav and footer on the preset's other
 *   appearance (landingTone.ts), e.g. a dark nav over a photographic hero.
 *
 * Set with `withShellChrome`; LandingRenderer reads it with `shellChrome`.
 */
export interface LandingUtilityBar {
    /** Left-hand labels, e.g. locations or service area; short text, optionally a link. */
    items: (string | MarketingCta)[]
    /** Small right-hand links (a login, careers). */
    links?: MarketingCta[]
    /** The phone number, e.g. `{ label: "800-555-0100", href: "tel:+18005550100" }`. */
    phone?: MarketingCta
    /** The bar's appearance; `dark` sets it on the preset's dark palette. */
    tone?: LandingTone
    /**
     * The bar's ground within that appearance: `page` (default) or
     * `surface`, the preset's raised card ground (its lightest in a light
     * appearance), e.g. a white bar over a dark nav.
     */
    ground?: "page" | "surface"
}

export interface LandingQuoteCounter {
    /** The link label; `{count}` is replaced with the number of lines. */
    label: string
    /** The quote page, e.g. "/quote". */
    href: string
    /** An empty list: `hide` drops the link, `show` renders it with 0. */
    empty: "hide" | "show"
}

export interface LandingShellChrome {
    utility?: LandingUtilityBar
    quoteCounter?: LandingQuoteCounter
    /** The nav's appearance: `dark` sets the (still sticky) nav on the preset's dark palette. */
    navTone?: LandingTone
    /** The footer's appearance, its ground running on to the page's foot. */
    footerTone?: LandingTone
}

type ShellWithChrome = MarketingShellConfig & { chrome?: LandingShellChrome }

/** The shell carrying `chrome` beside its nav and footer. */
export function withShellChrome(
    shell: MarketingShellConfig,
    chrome: LandingShellChrome,
): MarketingShellConfig {
    return { ...shell, chrome } as ShellWithChrome
}

/** The chrome a shell carries, if any. */
export function shellChrome(shell: MarketingShellConfig | undefined): LandingShellChrome {
    return (shell as ShellWithChrome | undefined)?.chrome ?? {}
}

/** The counter's nav link for a list of `count` lines, or undefined when it hides. */
export function quoteCounterLink(counter: LandingQuoteCounter, count: number): MarketingNavLink | undefined {
    if (count === 0 && counter.empty === "hide") return undefined
    return { label: counter.label.split("{count}").join(String(count)), href: counter.href }
}

/**
 * The shell with the counter appended to the nav's links. The nav's own
 * `cta` stays the primary action; the counter is the secondary one.
 */
export function withQuoteCounter(
    shell: MarketingShellConfig | undefined,
    link: MarketingNavLink | undefined,
): MarketingShellConfig | undefined {
    if (shell?.nav === undefined || link === undefined) return shell
    const content = shell.nav.content
    return {
        ...shell,
        nav: { ...shell.nav, content: { ...content, links: [...(content.links ?? []), link] } },
    }
}
