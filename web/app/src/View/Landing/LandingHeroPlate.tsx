import { MarketingImage, marketingImageProps } from "@ui"
import React from "react"
import type { LandingHeroPlate as LandingHeroPlateContent } from "./heroPlateContent"
import * as styles from "./LandingHeroPlate.styles.css"

function clampPercent(value: number): number {
    return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 50
}

/**
 * A hero with its plate beside the copy (see heroPlateContent.ts): `hero`
 * is the rendered MarketingHero, set in the left column with the plate's
 * `facts` under it; the annotated photograph and its title block take the
 * right column. Phones stack the plate under the copy and trade the tags on
 * the photograph for a numbered legend beneath it.
 */
export function LandingHeroPlate({
    plate,
    hero,
}: {
    plate: LandingHeroPlateContent
    hero: React.ReactNode
}): React.ReactElement {
    const facts = plate.facts ?? []
    const sheet = plate.sheet ?? []
    return (
        <div className={styles.wrap} data-rb-hero-plate="">
            <div className={styles.copy}>
                {hero}
                {facts.length > 0 ? (
                    <dl className={styles.facts}>
                        {facts.map((fact) => (
                            <div key={fact.label} className={styles.fact}>
                                <dt className={styles.factLabel}>{fact.label}</dt>
                                <dd className={styles.factValue}>{fact.value}</dd>
                            </div>
                        ))}
                    </dl>
                ) : null}
            </div>
            <figure className={styles.plate}>
                <div className={styles.frame}>
                    <MarketingImage
                        className={styles.image}
                        {...marketingImageProps(plate.media)}
                        sizes="(min-width: 960px) 50vw, 100vw"
                        priority
                    />
                    {plate.callouts.map((callout, index) => {
                        const x = clampPercent(callout.x)
                        const side = callout.side ?? (x > 55 ? "left" : "right")
                        return (
                            <span
                                key={index}
                                className={`${styles.callout} ${side === "left" ? styles.calloutLeft : ""}`}
                                style={{ left: `${x}%`, top: `${clampPercent(callout.y)}%` }}
                                aria-hidden
                            >
                                <span className={styles.point}>{index + 1}</span>
                                <span className={styles.leader} />
                                <span className={styles.tag}>
                                    <span className={styles.tagLabel}>{callout.label}</span>
                                    {callout.detail !== undefined ? (
                                        <span className={styles.tagDetail}>{callout.detail}</span>
                                    ) : null}
                                </span>
                            </span>
                        )
                    })}
                </div>
                {plate.callouts.length > 0 ? (
                    <ol className={styles.legend}>
                        {plate.callouts.map((callout, index) => (
                            <li key={index} className={styles.legendItem}>
                                <span className={styles.legendNumber} aria-hidden>
                                    {index + 1}
                                </span>
                                <span>
                                    <span className={styles.tagLabel}>{callout.label}</span>
                                    {callout.detail !== undefined ? (
                                        <span className={styles.tagDetail}>{callout.detail}</span>
                                    ) : null}
                                </span>
                            </li>
                        ))}
                    </ol>
                ) : null}
                {sheet.length > 0 ? (
                    <figcaption className={styles.titleBlock}>
                        {sheet.map((cell) => (
                            <span key={cell.label} className={styles.titleCell}>
                                <span className={styles.titleLabel}>{cell.label}</span>
                                <span
                                    className={
                                        cell.accent === true ? styles.titleValueAccent : styles.titleValue
                                    }
                                >
                                    {cell.value}
                                </span>
                            </span>
                        ))}
                    </figcaption>
                ) : null}
            </figure>
        </div>
    )
}
