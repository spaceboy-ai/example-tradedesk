import React, { useId, useMemo, useState } from "react"
import { marketingHref, type MarketingCta, type MarketingMedia } from "./marketingContent"
import { marketingMediaStamp, marketingTextStamp } from "./marketingItemStamp"
import { MarketingImage, marketingImageProps } from "./MarketingImage"
import { MarketingArtPanel } from "./MarketingGlyph"
import { useMarketingQuote, type MarketingQuoteBinding, type MarketingQuoteCandidate } from "./marketingQuote"
import * as styles from "./MarketingCatalog.styles.css"

export type MarketingCatalogVariant = "finder" | "index" | "spec-table" | "library"

/** One orderable line: what "Add to quote" puts on the list. */
export interface MarketingCatalogLine {
    label: string
    partNumber?: string
    size?: string
    coverage?: string
}

export interface MarketingCatalogSpec {
    label: string
    value: string
}

/** A filter chip naming a tag the items carry ("Hospital entrance"). */
export interface MarketingCatalogChip {
    label: string
    tag: string
}

/** A heading the `index` and `library` variants file items under, by `group`. */
export interface MarketingCatalogGroup {
    id: string
    title: string
    summary?: string
}

export interface MarketingCatalogItem {
    /** Stable identity: the row's key and its anchor on `spec-table`. */
    id: string
    name: string
    /** Small mono line over the name: the series, category, or file type. */
    meta?: string
    summary?: string
    /** Detail page, or the document itself on `library`. */
    href?: string
    media?: MarketingMedia
    /** `index`/`library`: the group id it files under. */
    group?: string
    /** What the chips filter on (jobs, markets, standards). */
    tags?: string[]
    /** Short badges beside the name (standards, ratings). */
    badges?: string[]
    specs?: MarketingCatalogSpec[]
    /** Orderable lines; `finder` offers the first, `spec-table` tables them all. */
    lines?: MarketingCatalogLine[]
    /** Quote identity; with it (and a quote list bound) the lines are addable. */
    quote?: { family: string; product: string }
}

/** The section's small words, each with a sensible default. */
export interface MarketingCatalogLabels {
    search?: string
    /** "{shown} of {total}" template for the result count. */
    count?: string
    empty?: string
    line?: string
    partNumber?: string
    size?: string
    coverage?: string
    add?: string
    added?: string
    view?: string
    /** "{count} on your quote list" template for the tray. */
    tray?: string
}

export interface MarketingCatalogContent {
    kicker?: string
    title?: string
    body?: string
    /** Filter chips; without them `finder`/`index` derive chips from item tags, `library` from groups. */
    chips?: MarketingCatalogChip[]
    /** The show-everything chip. */
    allLabel?: string
    /** `finder`: a search field over names, series, part numbers and tags. */
    searchPlaceholder?: string
    groups?: MarketingCatalogGroup[]
    items: MarketingCatalogItem[]
    labels?: MarketingCatalogLabels
    /** Shown once the quote list has lines: where to review it. */
    quoteCta?: MarketingCta
    footnote?: string
    cta?: MarketingCta
}

export interface MarketingCatalogProps extends MarketingCatalogContent {
    variant?: MarketingCatalogVariant
    anchorId?: string
}

const DEFAULT_LABELS: Required<MarketingCatalogLabels> = {
    search: "Search the catalog",
    count: "{shown} of {total}",
    empty: "Nothing matches that filter yet.",
    line: "Line",
    partNumber: "Part no.",
    size: "Size",
    coverage: "Coverage",
    add: "Add to quote",
    added: "On quote list",
    view: "View",
    tray: "{count} on your quote list",
}

function fill(template: string, values: Record<string, number>): string {
    return template.replace(/\{(\w+)\}/g, (match, key: string) =>
        key in values ? String(values[key]) : match,
    )
}

function candidateOf(
    item: MarketingCatalogItem,
    line: MarketingCatalogLine,
): MarketingQuoteCandidate | undefined {
    if (item.quote === undefined) return undefined
    return {
        family: item.quote.family,
        product: item.quote.product,
        label: line.label,
        ...(line.partNumber !== undefined ? { partNumber: line.partNumber } : {}),
    }
}

function derivedChips(items: MarketingCatalogItem[]): MarketingCatalogChip[] {
    const chips: MarketingCatalogChip[] = []
    for (const item of items) {
        for (const tag of item.tags ?? []) {
            if (!chips.some((chip) => chip.tag === tag)) chips.push({ label: tag, tag })
        }
    }
    return chips
}

function matchesQuery(item: MarketingCatalogItem, query: string): boolean {
    if (query === "") return true
    const haystack = [
        item.name,
        item.meta ?? "",
        item.summary ?? "",
        ...(item.tags ?? []),
        ...(item.lines ?? []).flatMap((line) => [line.label, line.partNumber ?? ""]),
    ]
        .join(" ")
        .toLowerCase()
    return query
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .every((word) => haystack.includes(word))
}

function Thumb({ media, seed, className }: { media?: MarketingMedia; seed: string; className: string }) {
    if (media === undefined || media.kind === "glyph" || media.kind === "emoji") {
        return <MarketingArtPanel seed={media?.kind === "glyph" ? media.seed : seed} className={className} />
    }
    if (media.kind !== "image") return null
    return (
        <MarketingImage
            className={className}
            {...marketingImageProps(media)}
            sizes="(min-width: 860px) 30vw, 100vw"
        />
    )
}

function AddButton({
    quote,
    candidate,
    labels,
    name,
}: {
    quote: MarketingQuoteBinding
    candidate: MarketingQuoteCandidate
    labels: Required<MarketingCatalogLabels>
    name: string
}): React.ReactElement {
    const on = quote.has(candidate)
    return (
        <button
            type="button"
            className={on ? `${styles.add} ${styles.addOn}` : styles.add}
            aria-pressed={on}
            aria-label={`${on ? labels.added : labels.add}: ${name}${candidate.partNumber ? ` ${candidate.partNumber}` : ""}`}
            onClick={() => (on ? quote.remove(candidate) : quote.add(candidate))}
        >
            <span aria-hidden className={styles.addMark}>
                {on ? "✓" : "+"}
            </span>
            {on ? labels.added : labels.add}
        </button>
    )
}

function Chips({
    chips,
    allLabel,
    active,
    onChange,
    label,
}: {
    chips: MarketingCatalogChip[]
    allLabel: string
    active: string | null
    onChange: (tag: string | null) => void
    label: string
}): React.ReactElement | null {
    if (chips.length === 0) return null
    return (
        <div className={styles.chips} role="group" aria-label={label}>
            <button
                type="button"
                className={active === null ? `${styles.chip} ${styles.chipOn}` : styles.chip}
                aria-pressed={active === null}
                onClick={() => onChange(null)}
            >
                {allLabel}
            </button>
            {chips.map((chip) => (
                <button
                    key={chip.tag}
                    type="button"
                    className={active === chip.tag ? `${styles.chip} ${styles.chipOn}` : styles.chip}
                    aria-pressed={active === chip.tag}
                    onClick={() => onChange(active === chip.tag ? null : chip.tag)}
                >
                    {chip.label}
                </button>
            ))}
        </div>
    )
}

function QuoteTray({
    quote,
    labels,
    cta,
}: {
    quote: MarketingQuoteBinding | null
    labels: Required<MarketingCatalogLabels>
    cta?: MarketingCta
}): React.ReactElement | null {
    if (quote === null || quote.lines.length === 0) return null
    return (
        <div className={styles.tray} role="status">
            <span className={styles.trayCount}>{fill(labels.tray, { count: quote.lines.length })}</span>
            {cta !== undefined ? (
                <a
                    className={styles.trayLink}
                    href={marketingHref(cta)}
                    {...marketingTextStamp("quoteCta.label")}
                >
                    {cta.label}
                    <span aria-hidden> →</span>
                </a>
            ) : null}
        </div>
    )
}

function Header({ kicker, title, body }: Pick<MarketingCatalogContent, "kicker" | "title" | "body">) {
    if (kicker === undefined && title === undefined && body === undefined) return null
    return (
        <div className={styles.header}>
            {kicker !== undefined ? (
                <span className={styles.kicker} {...marketingTextStamp("kicker")}>
                    {kicker}
                </span>
            ) : null}
            {title !== undefined ? (
                <h2 className={styles.title} {...marketingTextStamp("title")}>
                    {title}
                </h2>
            ) : null}
            {body !== undefined ? (
                <p className={styles.body} {...marketingTextStamp("body")}>
                    {body}
                </p>
            ) : null}
        </div>
    )
}

function Footer({ footnote, cta }: Pick<MarketingCatalogContent, "footnote" | "cta">) {
    if (footnote === undefined && cta === undefined) return null
    return (
        <div className={styles.footer}>
            {footnote !== undefined ? (
                <p className={styles.footnote} {...marketingTextStamp("footnote")}>
                    {footnote}
                </p>
            ) : null}
            {cta !== undefined ? (
                <a className={styles.cta} href={marketingHref(cta)} {...marketingTextStamp("cta.label")}>
                    {cta.label}
                </a>
            ) : null}
        </div>
    )
}

/** `finder`: job chips and a search over product rows, each with its part number and an ask. */
function Finder(props: MarketingCatalogProps & { labels: Required<MarketingCatalogLabels> }) {
    const { items, labels, chips, allLabel = "All", searchPlaceholder, quoteCta } = props
    const quote = useMarketingQuote()
    const searchId = useId()
    const [active, setActive] = useState<string | null>(null)
    const [query, setQuery] = useState("")
    const chipList = chips ?? derivedChips(items)
    const shown = items
        .map((item, index) => ({ item, index }))
        .filter(
            ({ item }) =>
                (active === null || (item.tags ?? []).includes(active)) && matchesQuery(item, query.trim()),
        )
    return (
        <>
            <div className={styles.finderBar}>
                <Chips
                    chips={chipList}
                    allLabel={allLabel}
                    active={active}
                    onChange={setActive}
                    label="Filter by job"
                />
                {searchPlaceholder !== undefined ? (
                    <div className={styles.search}>
                        <label className={styles.searchLabel} htmlFor={searchId}>
                            {labels.search}
                        </label>
                        <input
                            id={searchId}
                            type="search"
                            className={styles.searchInput}
                            placeholder={searchPlaceholder}
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                        />
                    </div>
                ) : null}
            </div>
            <p className={styles.count} aria-live="polite">
                {fill(labels.count, { shown: shown.length, total: items.length })}
            </p>
            {shown.length === 0 ? <p className={styles.empty}>{labels.empty}</p> : null}
            <ol className={styles.rows}>
                {shown.map(({ item, index }) => {
                    const first = item.lines?.[0]
                    const candidate = first !== undefined ? candidateOf(item, first) : undefined
                    return (
                        <li
                            key={item.id}
                            className={
                                item.href !== undefined ? `${styles.row} ${styles.stretchedCard}` : styles.row
                            }
                        >
                            <div className={styles.rowThumb} {...marketingMediaStamp("items", index)}>
                                <Thumb media={item.media} seed={item.name} className={styles.rowImg} />
                            </div>
                            <div className={styles.rowMain}>
                                {item.meta !== undefined ? (
                                    <span
                                        className={styles.meta}
                                        {...marketingTextStamp("meta", "items", index)}
                                    >
                                        {item.meta}
                                    </span>
                                ) : null}
                                <h3 className={styles.rowName}>
                                    {item.href !== undefined ? (
                                        <a
                                            className={`${styles.nameLink} ${styles.stretchedLink}`}
                                            href={marketingHref({ label: item.name, href: item.href })}
                                            {...marketingTextStamp("name", "items", index)}
                                        >
                                            {item.name}
                                        </a>
                                    ) : (
                                        <span {...marketingTextStamp("name", "items", index)}>
                                            {item.name}
                                        </span>
                                    )}
                                </h3>
                                {item.summary !== undefined ? (
                                    <p
                                        className={styles.rowSummary}
                                        {...marketingTextStamp("summary", "items", index)}
                                    >
                                        {item.summary}
                                    </p>
                                ) : null}
                            </div>
                            {item.specs !== undefined && item.specs.length > 0 ? (
                                <dl className={styles.rowSpecs}>
                                    {item.specs.slice(0, 3).map((spec) => (
                                        <div key={spec.label} className={styles.rowSpec}>
                                            <dt>{spec.label}</dt>
                                            <dd>{spec.value}</dd>
                                        </div>
                                    ))}
                                </dl>
                            ) : (
                                <div />
                            )}
                            <div className={styles.rowPart}>
                                {first?.partNumber !== undefined ? (
                                    <>
                                        <span className={styles.partLabel}>{labels.partNumber}</span>
                                        <span className={styles.part}>{first.partNumber}</span>
                                    </>
                                ) : null}
                            </div>
                            <div className={`${styles.rowActions} ${styles.stretchedRaise}`}>
                                {quote !== null && candidate !== undefined ? (
                                    <AddButton
                                        quote={quote}
                                        candidate={candidate}
                                        labels={labels}
                                        name={item.name}
                                    />
                                ) : null}
                                {item.href !== undefined ? (
                                    <a
                                        className={styles.view}
                                        href={marketingHref({ label: item.name, href: item.href })}
                                        aria-label={`${labels.view}: ${item.name}`}
                                    >
                                        {labels.view}
                                        <span aria-hidden> →</span>
                                    </a>
                                ) : null}
                            </div>
                        </li>
                    )
                })}
            </ol>
            <QuoteTray quote={quote} labels={labels} cta={quoteCta} />
        </>
    )
}

function groupsOf(
    items: MarketingCatalogItem[],
    groups: MarketingCatalogGroup[] | undefined,
): MarketingCatalogGroup[] {
    const declared = groups ?? []
    const extra: MarketingCatalogGroup[] = []
    for (const item of items) {
        const id = item.group ?? ""
        if (!declared.some((group) => group.id === id) && !extra.some((group) => group.id === id)) {
            extra.push({ id, title: id })
        }
    }
    return [...declared, ...extra]
}

/** `index`: the catalog by category — numbered group heads over cards, chips across them all. */
function Index(props: MarketingCatalogProps & { labels: Required<MarketingCatalogLabels> }) {
    const { items, labels, chips, allLabel = "All", groups } = props
    const [active, setActive] = useState<string | null>(null)
    const chipList = chips ?? derivedChips(items)
    const indexed = items.map((item, index) => ({ item, index }))
    const visible = indexed.filter(({ item }) => active === null || (item.tags ?? []).includes(active))
    const heads = groupsOf(items, groups)
    return (
        <>
            <Chips
                chips={chipList}
                allLabel={allLabel}
                active={active}
                onChange={setActive}
                label="Filter by market"
            />
            {visible.length === 0 ? <p className={styles.empty}>{labels.empty}</p> : null}
            {heads.map((group, groupIndex) => {
                const members = visible.filter(({ item }) => (item.group ?? "") === group.id)
                if (members.length === 0) return null
                return (
                    <div key={group.id} className={styles.group} id={group.id !== "" ? group.id : undefined}>
                        {group.title !== "" ? (
                            <div className={styles.groupHead}>
                                <span className={styles.groupNumber} aria-hidden>
                                    {String(groupIndex + 1).padStart(2, "0")}
                                </span>
                                <h3 className={styles.groupTitle}>{group.title}</h3>
                                {group.summary !== undefined ? (
                                    <p className={styles.groupSummary}>{group.summary}</p>
                                ) : null}
                            </div>
                        ) : null}
                        <ul className={styles.cards}>
                            {members.map(({ item, index }) => (
                                <li
                                    key={item.id}
                                    className={
                                        item.href !== undefined
                                            ? `${styles.card} ${styles.stretchedCard}`
                                            : styles.card
                                    }
                                >
                                    <div
                                        className={styles.cardMedia}
                                        {...marketingMediaStamp("items", index)}
                                    >
                                        <Thumb
                                            media={item.media}
                                            seed={item.name}
                                            className={styles.cardImg}
                                        />
                                    </div>
                                    {item.meta !== undefined ? (
                                        <span
                                            className={styles.meta}
                                            {...marketingTextStamp("meta", "items", index)}
                                        >
                                            {item.meta}
                                        </span>
                                    ) : null}
                                    <h4 className={styles.cardName}>
                                        {item.href !== undefined ? (
                                            <a
                                                className={`${styles.cardLink} ${styles.stretchedLink}`}
                                                href={marketingHref({ label: item.name, href: item.href })}
                                                {...marketingTextStamp("name", "items", index)}
                                            >
                                                {item.name}
                                            </a>
                                        ) : (
                                            <span {...marketingTextStamp("name", "items", index)}>
                                                {item.name}
                                            </span>
                                        )}
                                    </h4>
                                    {item.summary !== undefined ? (
                                        <p
                                            className={styles.cardSummary}
                                            {...marketingTextStamp("summary", "items", index)}
                                        >
                                            {item.summary}
                                        </p>
                                    ) : null}
                                    {item.badges !== undefined && item.badges.length > 0 ? (
                                        <ul className={styles.badges} aria-label="Standards">
                                            {item.badges.map((badge) => (
                                                <li key={badge} className={styles.badge}>
                                                    {badge}
                                                </li>
                                            ))}
                                        </ul>
                                    ) : null}
                                </li>
                            ))}
                        </ul>
                    </div>
                )
            })}
        </>
    )
}

/** `spec-table`: each product's specs over its table of orderable lines, every row addable. */
function SpecTable(props: MarketingCatalogProps & { labels: Required<MarketingCatalogLabels> }) {
    const { items, labels, quoteCta } = props
    const quote = useMarketingQuote()
    return (
        <>
            {items.map((item, index) => {
                const lines = item.lines ?? []
                const hasPart = lines.some((line) => line.partNumber !== undefined)
                const hasSize = lines.some((line) => line.size !== undefined)
                const hasCoverage = lines.some((line) => line.coverage !== undefined)
                const addable = quote !== null && item.quote !== undefined
                return (
                    <article key={item.id} id={item.id} className={styles.sheet}>
                        <div className={styles.sheetHead}>
                            {item.meta !== undefined ? (
                                <span className={styles.meta} {...marketingTextStamp("meta", "items", index)}>
                                    {item.meta}
                                </span>
                            ) : null}
                            <h3 className={styles.sheetName} {...marketingTextStamp("name", "items", index)}>
                                {item.name}
                            </h3>
                            {item.summary !== undefined ? (
                                <p
                                    className={styles.sheetSummary}
                                    {...marketingTextStamp("summary", "items", index)}
                                >
                                    {item.summary}
                                </p>
                            ) : null}
                            {item.badges !== undefined && item.badges.length > 0 ? (
                                <ul className={styles.badges} aria-label="Standards">
                                    {item.badges.map((badge) => (
                                        <li key={badge} className={styles.badge}>
                                            {badge}
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                        </div>
                        {item.specs !== undefined && item.specs.length > 0 ? (
                            <dl className={styles.specs}>
                                {item.specs.map((spec) => (
                                    <div key={spec.label} className={styles.spec}>
                                        <dt className={styles.specLabel}>{spec.label}</dt>
                                        <dd className={styles.specValue}>{spec.value}</dd>
                                    </div>
                                ))}
                            </dl>
                        ) : null}
                        {lines.length > 0 ? (
                            <table className={styles.table}>
                                <thead>
                                    <tr>
                                        <th scope="col">{labels.line}</th>
                                        {hasPart ? <th scope="col">{labels.partNumber}</th> : null}
                                        {hasSize ? <th scope="col">{labels.size}</th> : null}
                                        {hasCoverage ? <th scope="col">{labels.coverage}</th> : null}
                                        {addable ? (
                                            <th scope="col" className={styles.tableAction}>
                                                <span className={styles.visuallyHidden}>{labels.add}</span>
                                            </th>
                                        ) : null}
                                    </tr>
                                </thead>
                                <tbody>
                                    {lines.map((line) => {
                                        const candidate = candidateOf(item, line)
                                        return (
                                            <tr key={line.partNumber ?? line.label}>
                                                <th scope="row" data-label={labels.line}>
                                                    {line.label}
                                                </th>
                                                {hasPart ? (
                                                    <td
                                                        data-label={labels.partNumber}
                                                        className={styles.part}
                                                    >
                                                        {line.partNumber ?? "—"}
                                                    </td>
                                                ) : null}
                                                {hasSize ? (
                                                    <td data-label={labels.size}>{line.size ?? "—"}</td>
                                                ) : null}
                                                {hasCoverage ? (
                                                    <td data-label={labels.coverage}>
                                                        {line.coverage ?? "—"}
                                                    </td>
                                                ) : null}
                                                {addable && candidate !== undefined ? (
                                                    <td className={styles.tableAction}>
                                                        <AddButton
                                                            quote={quote}
                                                            candidate={candidate}
                                                            labels={labels}
                                                            name={line.label}
                                                        />
                                                    </td>
                                                ) : null}
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        ) : null}
                    </article>
                )
            })}
            <QuoteTray quote={quote} labels={labels} cta={quoteCta} />
        </>
    )
}

/** `library`: the document shelf — spec sheets and data by group, each a download row. */
function Library(props: MarketingCatalogProps & { labels: Required<MarketingCatalogLabels> }) {
    const { items, chips, allLabel = "All", groups } = props
    const heads = groupsOf(items, groups)
    const chipList =
        chips ??
        heads.filter((group) => group.id !== "").map((group) => ({ label: group.title, tag: group.id }))
    const [active, setActive] = useState<string | null>(null)
    const indexed = useMemo(() => items.map((item, index) => ({ item, index })), [items])
    return (
        <>
            <Chips
                chips={chipList}
                allLabel={allLabel}
                active={active}
                onChange={setActive}
                label="Filter documents"
            />
            {heads.map((group) => {
                if (active !== null && group.id !== active) return null
                const members = indexed.filter(({ item }) => (item.group ?? "") === group.id)
                if (members.length === 0) return null
                return (
                    <div key={group.id} className={styles.shelf}>
                        {group.title !== "" ? <h3 className={styles.shelfTitle}>{group.title}</h3> : null}
                        <ul className={styles.docs}>
                            {members.map(({ item, index }) => (
                                <li
                                    key={item.id}
                                    className={
                                        item.href !== undefined
                                            ? `${styles.doc} ${styles.stretchedCard}`
                                            : styles.doc
                                    }
                                >
                                    <span className={styles.docType} aria-hidden>
                                        {item.badges?.[0] ?? "PDF"}
                                    </span>
                                    <span className={styles.docText}>
                                        {item.href !== undefined ? (
                                            <a
                                                className={`${styles.docLink} ${styles.stretchedLink}`}
                                                href={marketingHref({ label: item.name, href: item.href })}
                                                target={item.href.startsWith("http") ? "_blank" : undefined}
                                                rel={
                                                    item.href.startsWith("http")
                                                        ? "noopener noreferrer"
                                                        : undefined
                                                }
                                                {...marketingTextStamp("name", "items", index)}
                                            >
                                                {item.name}
                                            </a>
                                        ) : (
                                            <span
                                                className={styles.docName}
                                                {...marketingTextStamp("name", "items", index)}
                                            >
                                                {item.name}
                                            </span>
                                        )}
                                        {item.meta !== undefined ? (
                                            <span
                                                className={styles.docMeta}
                                                {...marketingTextStamp("meta", "items", index)}
                                            >
                                                {item.meta}
                                            </span>
                                        ) : null}
                                    </span>
                                    <span className={styles.docArrow} aria-hidden>
                                        ↓
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )
            })}
        </>
    )
}

/**
 * A supplier's catalog, four ways. `finder` is the product finder: job
 * chips (or tags) and an optional search over product rows, each row its
 * series, name, a few specs, the lead part number, "Add to quote" and a
 * link to the product. `index` files cards under numbered category heads
 * with chips across the lot. `spec-table` is the spec sheet: each item's
 * specs over its table of orderable lines, every row addable to the quote
 * list. `library` is the document shelf — spec sheets, data and details
 * by group, each a download row. "Add to quote" appears only where an
 * item carries `quote` identity and the binder provides a quote list
 * (MarketingQuoteProvider).
 */
export function MarketingCatalog(props: MarketingCatalogProps): React.ReactElement {
    const { variant = "finder", anchorId, title, labels: labelOverrides } = props
    const labels = { ...DEFAULT_LABELS, ...labelOverrides }
    const wrapClass = {
        finder: styles.finder,
        index: styles.index,
        "spec-table": styles.specTable,
        library: styles.library,
    }[variant]
    return (
        <section
            id={anchorId}
            className={`${styles.wrap} ${wrapClass}`}
            aria-label={title ?? "Catalog"}
            data-catalog-variant={variant}
        >
            <Header kicker={props.kicker} title={title} body={props.body} />
            {variant === "index" ? (
                <Index {...props} labels={labels} />
            ) : variant === "spec-table" ? (
                <SpecTable {...props} labels={labels} />
            ) : variant === "library" ? (
                <Library {...props} labels={labels} />
            ) : (
                <Finder {...props} labels={labels} />
            )}
            <Footer footnote={props.footnote} cta={props.cta} />
        </section>
    )
}
