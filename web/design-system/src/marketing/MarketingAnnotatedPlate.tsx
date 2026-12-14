import React, { useState } from "react"
import { marketingHref } from "./marketingContent"
import { marketingItemStamp, marketingMediaStamp, marketingTextStamp } from "./marketingItemStamp"
import { MarketingImage, marketingImageProps } from "./MarketingImage"
import { MarketingArtPanel } from "./MarketingGlyph"
import type { MarketingContentSplitProps } from "./MarketingContentSplit"
import * as styles from "./MarketingAnnotatedPlate.styles.css"

/**
 * `annotated` only: one numbered callout on the plate. `x`/`y` place the
 * point as percentages of the image (0–100, from the top-left); the leader
 * runs to the `side` its tag reads from (default: away from the nearer
 * edge). `label` is the tag on the drawing; `detail` the keynote's line.
 */
export interface MarketingCallout {
    x: number
    y: number
    label: string
    detail?: string
    side?: "left" | "right"
}

function clampPercent(value: number): number {
    return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 50
}

/**
 * `annotated`: the drawing plate. The copy column carries the claim and the
 * numbered keynotes; the plate carries the photograph with each callout's
 * point, its leader and its tag, and the title block ruled under it
 * (`sheet`: sheet, scale, series). Hovering or focusing a keynote lights
 * its point. Phones drop the tags and keep the numbered points, the
 * keynotes set under the plate as its legend.
 */
export function MarketingAnnotatedPlate({
    anchorId,
    kicker,
    headline,
    body,
    cta,
    media,
    callouts = [],
    sheet,
}: MarketingContentSplitProps): React.ReactElement {
    const [active, setActive] = useState<number | null>(null)
    return (
        <section id={anchorId} className={styles.wrap} aria-label={headline}>
            <div className={styles.copy}>
                {kicker !== undefined ? (
                    <span className={styles.kicker} {...marketingTextStamp("kicker")}>
                        {kicker}
                    </span>
                ) : null}
                <h2 className={styles.headline} {...marketingTextStamp("headline")}>
                    {headline}
                </h2>
                <p className={styles.body} {...marketingTextStamp("body")}>
                    {body}
                </p>
            </div>
            <figure className={styles.plate}>
                <div className={styles.frame} {...marketingMediaStamp("media", 0)}>
                    {media === undefined || media.kind === "glyph" || media.kind === "emoji" ? (
                        <MarketingArtPanel
                            seed={media?.kind === "glyph" ? media.seed : headline}
                            className={styles.image}
                        />
                    ) : media.kind === "image" ? (
                        <MarketingImage
                            className={styles.image}
                            {...marketingImageProps(media)}
                            sizes="(min-width: 900px) 60vw, 100vw"
                        />
                    ) : null}
                    {callouts.map((callout, index) => {
                        const x = clampPercent(callout.x)
                        const y = clampPercent(callout.y)
                        const side = callout.side ?? (x > 55 ? "left" : "right")
                        const classes = [
                            styles.callout,
                            side === "left" ? styles.calloutLeft : "",
                            active === index ? styles.calloutActive : "",
                        ]
                            .filter(Boolean)
                            .join(" ")
                        return (
                            <span
                                key={index}
                                className={classes}
                                style={{ left: `${x}%`, top: `${y}%` }}
                                data-callout={index + 1}
                            >
                                <span className={styles.point} aria-hidden>
                                    {index + 1}
                                </span>
                                <span className={styles.leader} aria-hidden />
                                <span
                                    className={styles.tag}
                                    {...marketingTextStamp("label", "callouts", index)}
                                >
                                    {callout.label}
                                </span>
                            </span>
                        )
                    })}
                </div>
                {sheet !== undefined && sheet.length > 0 ? (
                    <figcaption className={styles.titleBlock}>
                        {sheet.map((cell, index) => (
                            <span
                                key={cell.label}
                                className={styles.titleCell}
                                {...marketingItemStamp("sheet", index)}
                            >
                                <span className={styles.titleLabel}>{cell.label}</span>
                                <span className={styles.titleValue}>{cell.value}</span>
                            </span>
                        ))}
                    </figcaption>
                ) : null}
            </figure>
            <div className={styles.notes}>
                {callouts.length > 0 ? (
                    <ol className={styles.keynotes}>
                        {callouts.map((callout, index) => (
                            <li
                                key={index}
                                className={
                                    active === index
                                        ? `${styles.keynote} ${styles.keynoteActive}`
                                        : styles.keynote
                                }
                                tabIndex={0}
                                onMouseEnter={() => setActive(index)}
                                onMouseLeave={() => setActive(null)}
                                onFocus={() => setActive(index)}
                                onBlur={() => setActive(null)}
                                {...marketingItemStamp("callouts", index)}
                            >
                                <span className={styles.keynoteNumber} aria-hidden>
                                    {index + 1}
                                </span>
                                <span className={styles.keynoteText}>
                                    <span className={styles.keynoteLabel}>{callout.label}</span>
                                    {callout.detail !== undefined ? (
                                        <span
                                            className={styles.keynoteDetail}
                                            {...marketingTextStamp("detail", "callouts", index)}
                                        >
                                            {callout.detail}
                                        </span>
                                    ) : null}
                                </span>
                            </li>
                        ))}
                    </ol>
                ) : null}
                {cta !== undefined ? (
                    <a className={styles.cta} href={marketingHref(cta)} {...marketingTextStamp("cta.label")}>
                        {cta.label}
                    </a>
                ) : null}
            </div>
        </section>
    )
}
