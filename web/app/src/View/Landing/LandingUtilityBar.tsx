import type { MarketingCta, MarketingPresetName } from "@ui"
import React from "react"
import type { LandingUtilityBar as LandingUtilityBarContent } from "./landingChrome"
import { LandingToneBand } from "./LandingToneBand"
import * as styles from "./LandingUtilityBar.styles.css"

function ctaHref(cta: MarketingCta): string {
    return cta.href ?? (cta.anchor !== undefined ? `#${cta.anchor}` : "#")
}

/** The slim bar above the marketing nav (see landingChrome.ts). */
export function LandingUtilityBar({
    preset,
    content,
}: {
    preset: MarketingPresetName
    content: LandingUtilityBarContent
}): React.ReactElement {
    const links = content.links ?? []
    return (
        <LandingToneBand preset={preset} tone={content.tone} placement="bar">
            <div
                className={content.ground === "surface" ? `${styles.bar} ${styles.surface}` : styles.bar}
                data-rb-utility-bar=""
            >
                <div className={styles.inner}>
                    <ul className={styles.items}>
                        {content.items.map((item) =>
                            typeof item === "string" ? (
                                <li key={item} className={styles.item}>
                                    {item}
                                </li>
                            ) : (
                                <li key={item.label} className={styles.item}>
                                    <a className={styles.link} href={ctaHref(item)}>
                                        {item.label}
                                    </a>
                                </li>
                            ),
                        )}
                    </ul>
                    {links.length > 0 || content.phone !== undefined ? (
                        <ul className={styles.links}>
                            {links.map((link) => (
                                <li key={link.label} className={styles.linkItem}>
                                    <a className={styles.link} href={ctaHref(link)}>
                                        {link.label}
                                    </a>
                                </li>
                            ))}
                            {content.phone !== undefined ? (
                                <li>
                                    <a className={styles.phone} href={ctaHref(content.phone)}>
                                        {content.phone.label}
                                    </a>
                                </li>
                            ) : null}
                        </ul>
                    ) : null}
                </div>
            </div>
        </LandingToneBand>
    )
}
