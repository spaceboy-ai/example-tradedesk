import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { label as labelClass, mono as monoClass, root, srOnly } from "./consoleTheme.css"
import { cx } from "./Controls"
import * as s from "./Page.styles.css"
import { useConsoleSurface } from "./surface"

/**
 * The kit's type, ground and focus ring for pieces used outside the
 * ConsoleShell, DocsLayout or SitePage (which already carry it).
 */
export function ConsoleScope({
    children,
    className,
}: {
    children: React.ReactNode
    className?: string
}): React.ReactElement {
    const surface = useConsoleSurface()
    return (
        <div className={cx(root, className)} {...surface}>
            {children}
        </div>
    )
}

/** A console page: at most 1120 px wide (`wide`: 1360), 32 px padding, 20 px between blocks. */
export function Page({
    wide = false,
    children,
    className,
}: {
    wide?: boolean
    children: React.ReactNode
    className?: string
}): React.ReactElement {
    return (
        <div className={cx(s.page, wide && s.pageWide, className)} data-console-page="">
            {children}
        </div>
    )
}

/** A page's heading: title, one supporting line, at most one primary action on the right. */
export function PageHead({
    title,
    sub,
    id,
    status,
    actions,
    back,
    className,
}: {
    title: React.ReactNode
    sub?: React.ReactNode
    /** The record's id, in mono under the title (detail pages). */
    id?: string
    /** Beside the title: a Status or a Tag. */
    status?: React.ReactNode
    actions?: React.ReactNode
    back?: { href: string; label: string; onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void }
    className?: string
}): React.ReactElement {
    return (
        <header className={cx(s.head, className)} data-region="page-head" data-console="page-head">
            <div>
                {back !== undefined ? (
                    <a className={s.back} href={back.href} onClick={back.onClick}>
                        <span aria-hidden="true">←</span> {back.label}
                    </a>
                ) : null}
                <div className={s.headTitleRow}>
                    <h1 className={s.headTitle} data-console="page-title">
                        {title}
                    </h1>
                    {status}
                </div>
                {id !== undefined ? <p className={s.headId}>{id}</p> : null}
                {sub !== undefined ? <p className={s.headSub}>{sub}</p> : null}
            </div>
            {actions !== undefined ? <div className={s.headActions}>{actions}</div> : null}
        </header>
    )
}

export function Stack({
    gap = "md",
    children,
}: {
    gap?: "sm" | "md"
    children: React.ReactNode
}): React.ReactElement {
    return <div className={cx(s.stack, gap === "sm" && s.stackSm)}>{children}</div>
}

export function Row({
    justify,
    children,
}: {
    justify?: "between" | "end"
    children: React.ReactNode
}): React.ReactElement {
    return (
        <div className={cx(s.row, justify === "between" && s.rowBetween, justify === "end" && s.rowEnd)}>
            {children}
        </div>
    )
}

/** Two columns (the first a little wider; `even` for halves) that stack under 900 px. */
export function Columns({
    even = false,
    region,
    children,
}: {
    even?: boolean
    /** A `data-region` name (a record's "sections"). */
    region?: string
    children: React.ReactNode
}): React.ReactElement {
    return (
        <div className={cx(s.cols, even && s.colsEven)} data-region={region}>
            {children}
        </div>
    )
}

export function Text({ children }: { children: React.ReactNode }): React.ReactElement {
    return <p className={s.p}>{children}</p>
}

/** A mono uppercase label (table heads, facts, rail sections, form groups). */
export function SmallLabel({ children }: { children: React.ReactNode }): React.ReactElement {
    return <span className={labelClass}>{children}</span>
}

/** A hairline box. `flush` runs its body edge to edge (a table); `bare` draws no frame. Never a card in a card. */
export function Card({
    title,
    sub,
    actions,
    flush = false,
    bare = false,
    footer,
    region,
    className,
    children,
}: {
    title?: React.ReactNode
    sub?: React.ReactNode
    actions?: React.ReactNode
    flush?: boolean
    bare?: boolean
    /** A closing line under a flush card's table. */
    footer?: React.ReactNode
    /** A `data-region` name (the design process compares screens by region). */
    region?: string
    className?: string
    children?: React.ReactNode
}): React.ReactElement {
    const titleId = useId()
    return (
        <section
            className={cx(s.card, flush && s.cardFlush, bare && s.cardBare, className)}
            aria-labelledby={title !== undefined ? titleId : undefined}
            data-region={region}
            data-console="card"
            data-variant={bare ? "bare" : flush ? "flush" : "plain"}
        >
            {title !== undefined || actions !== undefined ? (
                <header className={s.cardHead}>
                    <div>
                        {title !== undefined ? (
                            <h2 id={titleId} className={s.cardTitle}>
                                {title}
                            </h2>
                        ) : null}
                        {sub !== undefined ? <p className={s.cardSub}>{sub}</p> : null}
                    </div>
                    {actions !== undefined ? <div className={s.row}>{actions}</div> : null}
                </header>
            ) : null}
            {children}
            {footer !== undefined ? <p className={s.cardFoot}>{footer}</p> : null}
        </section>
    )
}

export interface FactItem {
    label: string
    value: React.ReactNode
    note?: React.ReactNode
    mono?: boolean
    big?: boolean
    /** The fact's hook: its `data-fact` value (default: the label). */
    id?: string
    /** Added to the value (`dd`). */
    className?: string
}

/** Three to five labelled values in one hairline box, divided by rules; two to a row on a phone. */
export function Facts({
    items,
    region = "facts",
    className,
}: {
    items: FactItem[]
    region?: string
    className?: string
}): React.ReactElement {
    const columns = Math.min(Math.max(items.length, 3), 5)
    return (
        <dl
            className={cx(s.facts, className)}
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
            data-region={region}
            data-console="facts"
        >
            {items.map((item) => (
                <div key={item.label} data-fact={item.id ?? item.label}>
                    <dt>{item.label}</dt>
                    <dd
                        className={cx(
                            item.mono === true && monoClass,
                            item.big === true && s.factsBig,
                            item.className,
                        )}
                        data-console="fact-value"
                        title={typeof item.value === "string" ? item.value : undefined}
                    >
                        {item.value}
                        {item.note !== undefined ? <span className={s.factsNote}>{item.note}</span> : null}
                    </dd>
                </div>
            ))}
        </dl>
    )
}

export interface StatTile {
    label: string
    value: React.ReactNode
    unit?: string
    /** One line of context: the period, the change, what it counts. */
    note?: React.ReactNode
    /** The tile's hook: its `data-stat` value (default: the label). */
    id?: string
    /** A tone for the tile (`data-tone`); the kit draws no colour for it, your CSS may. */
    tone?: StatusTone
    /** Added to the tile. */
    className?: string
}

/** A strip of three to five numbers, each with a line of context (a console home). */
export function StatTiles({
    tiles,
    label = "Summary",
    className,
}: {
    tiles: StatTile[]
    label?: string
    className?: string
}): React.ReactElement {
    const columns = Math.min(Math.max(tiles.length, 2), 5)
    return (
        <dl
            className={cx(s.facts, className)}
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
            aria-label={label}
            data-region="stats"
            data-console="stat-tiles"
        >
            {tiles.map((tile) => (
                <div
                    key={tile.label}
                    className={tile.className}
                    data-console="stat-tile"
                    data-stat={tile.id ?? tile.label}
                    data-tone={tile.tone}
                >
                    <dt>{tile.label}</dt>
                    <dd>
                        <span className={s.tileValue} data-console="stat-value">
                            {tile.value}
                        </span>
                        {tile.unit !== undefined ? <span className={s.tileUnit}>{tile.unit}</span> : null}
                        {tile.note !== undefined ? <span className={s.factsNote}>{tile.note}</span> : null}
                    </dd>
                </div>
            ))}
        </dl>
    )
}

/** Label and value rows: the record of one thing. */
export function Rows({ items }: { items: FactItem[] }): React.ReactElement {
    return (
        <dl className={s.dl}>
            {items.map((item) => (
                <div key={item.label}>
                    <dt>{item.label}</dt>
                    <dd className={item.mono === true ? monoClass : undefined}>{item.value}</dd>
                </div>
            ))}
        </dl>
    )
}

/** A short list of records inside a card: hairline rows, the action on the right. */
export function RecordList({
    items,
}: {
    items: { id: string; title: React.ReactNode; meta?: React.ReactNode; action?: React.ReactNode }[]
}): React.ReactElement {
    return (
        <ul className={s.list}>
            {items.map((item) => (
                <li key={item.id}>
                    <div className={s.listMain}>
                        <span>{item.title}</span>
                        {item.meta !== undefined ? <span className={s.listMeta}>{item.meta}</span> : null}
                    </div>
                    {item.action}
                </li>
            ))}
        </ul>
    )
}

/** How much of a limit is used: a thin bar. */
export function Meter({
    value,
    max,
    label,
}: {
    value: number
    max: number
    label: string
}): React.ReactElement {
    return <progress className={s.meter} value={value} max={max} aria-label={label} />
}

export type StatusTone = "ok" | "bad" | "run" | "info" | "muted" | "ink"

/**
 * A state, as an 8 px dot and a word in the status colour. Never a filled pill.
 * Hooks: `data-console="status"`, `data-tone`, and `className`.
 */
export function Status({
    tone = "muted",
    className,
    children,
}: {
    tone?: StatusTone
    className?: string
    children: React.ReactNode
}): React.ReactElement {
    return (
        <span className={cx(s.status, s.statusTone[tone], className)} data-console="status" data-tone={tone}>
            {children}
        </span>
    )
}

/** A small mono uppercase outlined tag; `note` (dashed, warning colour) marks test data once. */
export function Tag({
    tone = "plain",
    children,
}: {
    tone?: "plain" | "note" | "ok"
    children: React.ReactNode
}): React.ReactElement {
    return <span className={cx(s.tag, s.tagTone[tone])}>{children}</span>
}

/** An id or a short value in mono on the band. Long ids are cut in the middle; the whole id is the title. */
export function CodeChip({ value, max }: { value: string; max?: number }): React.ReactElement {
    return (
        <code className={s.codeChip} title={value}>
            {max !== undefined ? middleTruncate(value, max) : value}
        </code>
    )
}

/** `pay_7Q2KX…9JD4`: keeps the head and the tail of an id, which are the parts people compare. */
export function middleTruncate(value: string, max: number): string {
    if (value.length <= max) return value
    const head = Math.ceil(0.55 * (max - 1))
    return `${value.slice(0, head)}…${value.slice(value.length - (max - 1 - head))}`
}

/** Underlined tabs inside a page or card. */
export function Tabs({
    tabs,
    value,
    onValueChange,
    "aria-label": ariaLabel,
}: {
    tabs: readonly { id: string; label: React.ReactNode }[]
    value: string
    onValueChange: (id: string) => void
    "aria-label"?: string
}): React.ReactElement {
    const refs = useRef<(HTMLButtonElement | null)[]>([])
    const index = tabs.findIndex((tab) => tab.id === value)
    return (
        <div className={s.tabs} role="tablist" aria-label={ariaLabel}>
            {tabs.map((tab, i) => (
                <button
                    key={tab.id}
                    ref={(element) => {
                        refs.current[i] = element
                    }}
                    type="button"
                    role="tab"
                    aria-selected={tab.id === value}
                    tabIndex={tab.id === value || (index === -1 && i === 0) ? 0 : -1}
                    className={s.tab}
                    onClick={() => onValueChange(tab.id)}
                    onKeyDown={(event) => {
                        const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
                        if (step === 0) return
                        event.preventDefault()
                        const next = (i + step + tabs.length) % tabs.length
                        onValueChange(tabs[next].id)
                        refs.current[next]?.focus()
                    }}
                >
                    {tab.label}
                </button>
            ))}
        </div>
    )
}

/** Pill toggles above a list (a few fixed views: All, Open, Paid). For many filters use ListToolbar's chips. */
export function Filters({
    options,
    value,
    onValueChange,
    "aria-label": ariaLabel,
}: {
    options: readonly { id: string; label: React.ReactNode }[]
    value: string
    onValueChange: (id: string) => void
    "aria-label"?: string
}): React.ReactElement {
    return (
        <div className={s.filters} role="group" aria-label={ariaLabel}>
            {options.map((option) => (
                <button
                    key={option.id}
                    type="button"
                    className={s.filter}
                    aria-pressed={option.id === value}
                    onClick={() => onValueChange(option.id)}
                >
                    {option.label}
                </button>
            ))}
        </div>
    )
}

export interface TimelineItem {
    title: React.ReactNode
    when?: React.ReactNode
    body?: React.ReactNode
    /** `now` is the current step, `todo` one to come; the step carries it as `data-state`. */
    state: "done" | "now" | "todo" | "bad"
    /** Added to the step (`li`). */
    className?: string
}

/**
 * The states of one thing, in order: ink when done, the accent with a halo when current, hollow when to come.
 * Hooks: each step is `data-console="timeline-step"` with `data-state="done|now|todo|bad"`.
 */
export function Timeline({
    items,
    className,
}: {
    items: TimelineItem[]
    className?: string
}): React.ReactElement {
    return (
        <ol className={cx(s.timeline, className)} data-console="timeline">
            {items.map((item, index) => (
                <li
                    key={index}
                    className={cx(s.timelineItem, item.className)}
                    data-console="timeline-step"
                    data-state={item.state}
                    aria-current={item.state === "now" ? "step" : undefined}
                >
                    <span className={cx(s.timelineDot, s.timelineDotState[item.state])} aria-hidden="true" />
                    <div>
                        <div className={cx(s.timelineTitle, item.state === "todo" && s.timelineTitleTodo)}>
                            <span>{item.title}</span>
                            {item.when !== undefined ? (
                                <span className={s.timelineWhen}>{item.when}</span>
                            ) : null}
                        </div>
                        {item.body !== undefined ? <p className={s.timelineBody}>{item.body}</p> : null}
                    </div>
                </li>
            ))}
        </ol>
    )
}

/**
 * An empty or failed state: what the thing is, and the one action that fills
 * it (or, for a failure, what to do). `command` shows the same thing from an
 * agent or a terminal; `example` a labelled, dimmed sample of what will be here.
 * `inCard` draws it inside a list's card at the list's height, with no frame.
 */
export function State({
    title,
    children,
    action,
    command,
    example,
    exampleLabel = "Example",
    error = false,
    inCard = false,
}: {
    title: React.ReactNode
    children?: React.ReactNode
    action?: React.ReactNode
    command?: React.ReactNode
    example?: React.ReactNode
    exampleLabel?: string
    error?: boolean
    inCard?: boolean
}): React.ReactElement {
    return (
        <div
            className={cx(s.state, error && s.stateError, inCard && s.stateInCard)}
            role={error ? "alert" : undefined}
            data-region={error ? "error" : "empty"}
        >
            <p className={s.stateTitle}>{title}</p>
            {children}
            {action !== undefined || command !== undefined ? (
                <div className={s.stateActions}>
                    {action}
                    {command !== undefined ? <span className={s.stateCommand}>{command}</span> : null}
                </div>
            ) : null}
            {example !== undefined ? (
                <div className={s.stateExample} aria-hidden="true">
                    <span className={s.stateExampleLabel}>{exampleLabel}</span>
                    {example}
                </div>
            ) : null}
        </div>
    )
}

/** A list or page that is loading: the frame it will fill, with quiet bars. */
export function Loading({
    inCard = false,
    label = "Loading",
}: {
    inCard?: boolean
    label?: string
}): React.ReactElement {
    return (
        <div
            className={cx(s.state, s.stateLoading, inCard && s.stateInCard)}
            role="status"
            aria-live="polite"
            aria-busy="true"
            data-region="loading"
            data-design-loading=""
        >
            <span className={s.skeleton} />
            <span className={cx(s.skeleton, s.skeletonShort)} />
            <span className={s.skeleton} />
            <span className={srOnly}>{label}</span>
        </div>
    )
}

export function Spinner({ label = "Loading" }: { label?: string }): React.ReactElement {
    return <span className={s.spinner} role="status" aria-label={label} data-design-loading="" />
}

/** The app's one full-screen loader: the product's mark with a ring round it. */
export function PageLoader({
    mark,
    label = "Loading",
}: {
    mark?: React.ReactNode
    label?: string
}): React.ReactElement {
    const surface = useConsoleSurface()
    return (
        <span
            className={cx(root, s.loader)}
            role="status"
            aria-label={label}
            data-design-loading=""
            {...surface}
        >
            <span className={s.loaderMark} aria-hidden="true">
                {mark}
            </span>
        </span>
    )
}

export function Alert({
    tone = "bad",
    children,
}: {
    tone?: "bad" | "note" | "ok"
    children: React.ReactNode
}): React.ReactElement {
    return (
        <p className={cx(s.alert, s.alertTone[tone])} role={tone === "bad" ? "alert" : "status"}>
            {children}
        </p>
    )
}

/**
 * A "?" beside a heading or a column: the explanation opens in a panel
 * fixed to the window (a table's scroll never clips it), closes on Escape,
 * outside, or a second press, and gives focus back. Explanations live here
 * or in the docs, not as paragraphs above a table.
 */
export function HelpTip({
    label,
    children,
}: {
    label: string
    children: React.ReactNode
}): React.ReactElement {
    const [open, setOpen] = useState(false)
    const [place, setPlace] = useState<{ left: number; top: number }>()
    const button = useRef<HTMLButtonElement>(null)
    const panel = useRef<HTMLDivElement>(null)
    const panelId = useId()
    const surface = useConsoleSurface()
    useLayoutEffect(() => {
        if (!open) return
        const position = (): void => {
            const rect = button.current?.getBoundingClientRect()
            if (rect === undefined) return
            const width = Math.min(340, window.innerWidth - 32)
            setPlace({
                left: Math.max(16, Math.min(rect.left - 8, window.innerWidth - width - 16)),
                top: rect.bottom + 8,
            })
        }
        position()
        window.addEventListener("resize", position)
        window.addEventListener("scroll", position, true)
        return () => {
            window.removeEventListener("resize", position)
            window.removeEventListener("scroll", position, true)
        }
    }, [open])
    useEffect(() => {
        if (!open) return
        const onKey = (event: KeyboardEvent): void => {
            if (event.key === "Escape") {
                event.stopPropagation()
                setOpen(false)
                button.current?.focus()
            }
        }
        const onDown = (event: MouseEvent): void => {
            const target = event.target as Node
            if (!button.current?.contains(target) && !panel.current?.contains(target)) setOpen(false)
        }
        window.addEventListener("keydown", onKey, true)
        window.addEventListener("mousedown", onDown)
        return () => {
            window.removeEventListener("keydown", onKey, true)
            window.removeEventListener("mousedown", onDown)
        }
    }, [open])
    return (
        <>
            <button
                ref={button}
                type="button"
                className={s.helpButton}
                aria-label={label}
                aria-expanded={open}
                aria-controls={open ? panelId : undefined}
                onClick={() => setOpen((value) => !value)}
            >
                ?
            </button>
            {open && place !== undefined
                ? createPortal(
                      <div className={root} {...surface}>
                          <div
                              ref={panel}
                              id={panelId}
                              role="region"
                              aria-label={label}
                              className={s.helpPanel}
                              style={place}
                          >
                              {children}
                          </div>
                      </div>,
                      document.body,
                  )
                : null}
        </>
    )
}
