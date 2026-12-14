import React, { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { root, srOnly } from "./consoleTheme.css"
import { Button, cx } from "./Controls"
import { Icon } from "./icons"
import * as s from "./Table.styles.css"
import { useConsoleSurface } from "./surface"

export interface TableColumn<Row> {
    id: string
    header: string
    render: (row: Row) => React.ReactNode
    /** Makes the column sortable; the arrow shows only on the active column. */
    sortValue?: (row: Row) => string | number | null | undefined
    /** Numbers and amounts: right-aligned, tabular. */
    align?: "right"
    /** Ids and codes in mono. */
    mono?: boolean
    /** Quiet text (dates, secondary values). */
    quiet?: boolean
    /** Let this column's text wrap (descriptions); others stay on one line. */
    wrap?: boolean
    /** The row's actions (RowActions or RowMenu): kept at the right edge, as narrow as they are. */
    actions?: boolean
}

export interface DataTableProps<Row> {
    columns: TableColumn<Row>[]
    rows: readonly Row[]
    rowKey?: (row: Row, index: number) => string
    /** Opens the row (its record). Clicks on a row's actions do not reach it. */
    onRowClick?: (row: Row) => void
    /** Each row opens to show its detail (an event's payload) under it. */
    expandable?: { renderExpanded: (row: Row) => React.ReactNode }
    /** Draw the hairline frame (off inside a flush Card, which has one). */
    framed?: boolean
    /** Rows on a page; a longer list gets the row range and Previous and Next under it. */
    pageSize?: number
    /** Scroll inside its own frame both ways: the header stays in view, frozen leading columns stay put. */
    scroll?: boolean
    /** With `scroll`: take the window's height below the table's top. */
    fill?: boolean
    /** With `scroll`: how many leading columns stay put (the row's identity). */
    frozen?: number
    density?: "comfortable" | "compact"
    /** A line under the table, left of the pager (a count, the table's own controls). */
    footer?: React.ReactNode
    /** Names the table for assistive technology. */
    label?: string
}

/** Measures a scrolling table: hidden-column edges and the frozen columns' left offsets. */
function useScrollFrame(frozen: number, fill: boolean, deps: readonly unknown[]) {
    const frame = useRef<HTMLDivElement>(null)
    const scroller = useRef<HTMLDivElement>(null)
    const head = useRef<HTMLTableRowElement>(null)
    const [lefts, setLefts] = useState<number[]>([])
    useLayoutEffect(() => {
        const element = scroller.current
        const outer = frame.current
        if (element === null || outer === null) return
        const edges = (): void => {
            const max = element.scrollWidth - element.clientWidth
            outer.dataset.left = element.scrollLeft > 1 ? "true" : "false"
            outer.dataset.right = element.scrollLeft < max - 1 ? "true" : "false"
        }
        const measure = (): void => {
            const cells = [...(head.current?.children ?? [])].slice(0, frozen) as HTMLElement[]
            let left = 0
            const next = cells.map((cell) => {
                const at = left
                left += cell.getBoundingClientRect().width
                return Math.round(at)
            })
            const foot = outer.querySelector<HTMLElement>(`:scope > .${s.foot}`)
            outer.style.setProperty("--ck-foot", `${foot?.offsetHeight ?? 0}px`)
            setLefts((now) => (now.length === next.length && now.every((v, i) => v === next[i]) ? now : next))
            if (fill) {
                const top = element.getBoundingClientRect().top + window.scrollY
                const below = (foot?.offsetHeight ?? 0) + 18
                element.style.maxHeight = `${Math.max(280, Math.floor(window.innerHeight - top - below))}px`
            }
            edges()
        }
        measure()
        element.addEventListener("scroll", edges, { passive: true })
        window.addEventListener("resize", measure)
        const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : undefined
        observer?.observe(element)
        return () => {
            element.removeEventListener("scroll", edges)
            window.removeEventListener("resize", measure)
            observer?.disconnect()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [frozen, fill, ...deps])
    return { frame, scroller, head, lefts }
}

/**
 * The console table: mono uppercase headings, hairline rows, tabular
 * numerals, no zebra; sortable columns; a pager with the row range. Under
 * 900 px each row becomes a block of labelled lines (or, with `scroll`, the
 * table scrolls sideways with its identity columns frozen).
 */
export function DataTable<Row>({
    columns,
    rows,
    rowKey,
    onRowClick,
    expandable,
    framed = true,
    pageSize = 20,
    scroll = false,
    fill = false,
    frozen = 0,
    density = "comfortable",
    footer,
    label,
}: DataTableProps<Row>): React.ReactElement {
    const [sort, setSort] = useState<{ id: string; down: boolean }>()
    const [page, setPage] = useState(0)
    const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
    const sorted = React.useMemo(() => {
        const column = sort !== undefined ? columns.find((entry) => entry.id === sort.id) : undefined
        if (sort === undefined || column?.sortValue === undefined) return rows
        const value = column.sortValue
        return [...rows].sort((a, b) => {
            const left = value(a) ?? ""
            const right = value(b) ?? ""
            const order = left < right ? -1 : left > right ? 1 : 0
            return sort.down ? -order : order
        })
    }, [rows, columns, sort])
    const pages = Math.max(1, Math.ceil(sorted.length / pageSize))
    const current = Math.min(page, pages - 1)
    const shown = pages > 1 ? sorted.slice(current * pageSize, (current + 1) * pageSize) : sorted
    const offset = expandable !== undefined ? 1 : 0
    const freeze = scroll ? Math.min(frozen + (frozen > 0 ? offset : 0), columns.length + offset) : 0
    const { frame, scroller, head, lefts } = useScrollFrame(freeze, scroll && fill, [
        columns.length,
        shown.length,
        density,
    ])
    useEffect(() => {
        scroller.current?.scrollTo?.({ top: 0 })
    }, [current, scroller])
    const pin = (index: number): { className?: string; style?: React.CSSProperties } =>
        index < freeze
            ? {
                  className: cx(s.frozen, index === freeze - 1 && s.frozenLast),
                  style: lefts[index] === undefined ? undefined : { left: lefts[index] },
              }
            : {}
    const toggle = (key: string): void =>
        setOpen((now) => {
            const next = new Set(now)
            if (!next.delete(key)) next.add(key)
            return next
        })
    const cellClass = (column: TableColumn<Row>): string =>
        cx(
            column.align === "right" && s.right,
            column.wrap === true && s.cellWrap,
            column.mono === true && s.cellMono,
            column.quiet === true && s.cellQuiet,
            column.actions === true && s.actionsCell,
        )
    const table = (
        <table
            className={cx(
                s.table,
                !scroll && s.stack,
                scroll && s.tableScroll,
                density === "compact" && s.compact,
            )}
            aria-label={label}
        >
            <thead>
                <tr ref={head}>
                    {expandable !== undefined ? (
                        <th {...pin(0)} className={cx(s.expander, pin(0).className)} aria-label="Expand" />
                    ) : null}
                    {columns.map((column, columnIndex) => {
                        const active = sort?.id === column.id
                        const pinned = pin(columnIndex + offset)
                        return (
                            <th
                                key={column.id}
                                className={cx(column.align === "right" && s.right, pinned.className)}
                                style={pinned.style}
                                aria-sort={active ? (sort.down ? "descending" : "ascending") : undefined}
                            >
                                {column.actions === true ? (
                                    <span className={srOnly}>{column.header}</span>
                                ) : column.sortValue !== undefined ? (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setSort({ id: column.id, down: active ? !sort.down : false })
                                        }
                                    >
                                        {column.header}
                                        <span aria-hidden="true">
                                            {active ? (sort.down ? "↓" : "↑") : ""}
                                        </span>
                                    </button>
                                ) : (
                                    column.header
                                )}
                            </th>
                        )
                    })}
                </tr>
            </thead>
            <tbody>
                {shown.map((row, shownIndex) => {
                    const index = current * pageSize + shownIndex
                    const key = rowKey?.(row, index) ?? String(index)
                    const isOpen = expandable !== undefined && open.has(key)
                    return (
                        <React.Fragment key={key}>
                            <tr
                                data-clickable={onRowClick !== undefined ? "true" : undefined}
                                data-open={isOpen ? "true" : undefined}
                                onClick={onRowClick !== undefined ? () => onRowClick(row) : undefined}
                            >
                                {expandable !== undefined ? (
                                    <td
                                        {...pin(0)}
                                        className={cx(s.expander, pin(0).className)}
                                        data-label=""
                                    >
                                        <button
                                            type="button"
                                            className={s.toggle}
                                            aria-expanded={isOpen}
                                            aria-label={isOpen ? "Collapse row" : "Expand row"}
                                            onClick={(event) => {
                                                event.stopPropagation()
                                                toggle(key)
                                            }}
                                        >
                                            <Icon name="chevronRight" size={12} />
                                        </button>
                                    </td>
                                ) : null}
                                {columns.map((column, columnIndex) => {
                                    const pinned = pin(columnIndex + offset)
                                    return (
                                        <td
                                            key={column.id}
                                            data-label={column.actions === true ? "" : column.header}
                                            className={cx(cellClass(column), pinned.className)}
                                            style={pinned.style}
                                        >
                                            {column.render(row)}
                                        </td>
                                    )
                                })}
                            </tr>
                            {isOpen ? (
                                <tr className={s.detail}>
                                    <td colSpan={columns.length + 1} data-label="">
                                        {expandable.renderExpanded(row)}
                                    </td>
                                </tr>
                            ) : null}
                        </React.Fragment>
                    )
                })}
            </tbody>
        </table>
    )
    const range = {
        from: sorted.length === 0 ? 0 : current * pageSize + 1,
        to: Math.min(sorted.length, (current + 1) * pageSize),
        total: sorted.length,
        onPrevious: current > 0 ? () => setPage(current - 1) : undefined,
        onNext: current < pages - 1 ? () => setPage(current + 1) : undefined,
    }
    if (scroll) {
        return (
            <div
                className={cx(s.wrap, s.scrollFrame, framed && s.wrapFramed)}
                ref={frame}
                data-fill={fill ? "true" : undefined}
                data-region="table"
            >
                <div
                    className={s.scroller}
                    ref={scroller}
                    tabIndex={0}
                    role="region"
                    aria-label={label ?? "Table"}
                >
                    {table}
                </div>
                {footer !== undefined || pages > 1 ? (
                    <div className={s.foot} data-region="pager">
                        <div className={s.footSide}>{footer}</div>
                        {pages > 1 ? <Pager bare {...range} /> : null}
                    </div>
                ) : null}
            </div>
        )
    }
    return (
        <div className={cx(s.wrap, framed && s.wrapFramed)} data-region="table">
            {table}
            {pages > 1 ? <Pager {...range} /> : null}
        </div>
    )
}

/** Under a table: which rows are shown, and Previous and Next. */
export function Pager({
    from,
    to,
    total,
    onPrevious,
    onNext,
    bare = false,
}: {
    from: number
    to: number
    /** Omit when the total is not known (a cursor-paged list). */
    total?: number
    onPrevious?: () => void
    onNext?: () => void
    /** Inside a table's foot line: no rule or padding of its own. */
    bare?: boolean
}): React.ReactElement {
    return (
        <div className={cx(s.pager, bare && s.pagerBare)} data-region={bare ? undefined : "pager"}>
            <span>
                {from}–{to}
                {total !== undefined ? ` of ${total}` : ""}
            </span>
            <span className={s.pagerButtons}>
                <Button size="xs" disabled={onPrevious === undefined} onClick={onPrevious}>
                    Previous
                </Button>
                <Button size="xs" disabled={onNext === undefined} onClick={onNext}>
                    Next
                </Button>
            </span>
        </div>
    )
}

/**
 * A row's actions at its right edge: small, even, outlined buttons (`size="xs"`),
 * red text when destructive, never stacked. A click here never opens the row.
 */
export function RowActions({ children }: { children: React.ReactNode }): React.ReactElement {
    return (
        <span className={s.rowActions} onClick={(event) => event.stopPropagation()}>
            {children}
        </span>
    )
}

export interface RowMenuItem {
    label: string
    onSelect: () => void
    /** Destructive: drawn last, after a rule, in the danger colour. */
    danger?: boolean
    disabled?: boolean
}

/**
 * One "⋯" button per row with the rest of its actions, for rows with more
 * than two. Destructive items come last. The menu is fixed to the window, so
 * a scrolling table never clips it; arrows move, Escape closes and returns focus.
 */
export function RowMenu({
    label = "Row actions",
    items,
}: {
    label?: string
    items: RowMenuItem[]
}): React.ReactElement {
    const [open, setOpen] = useState(false)
    const [place, setPlace] = useState<{ top: number; left: number }>()
    const button = useRef<HTMLButtonElement>(null)
    const menu = useRef<HTMLDivElement>(null)
    const surface = useConsoleSurface()
    const ordered = [
        ...items.filter((item) => item.danger !== true),
        ...items.filter((item) => item.danger === true),
    ]
    const firstDanger = ordered.findIndex((item) => item.danger === true)
    useLayoutEffect(() => {
        if (!open) return
        const rect = button.current?.getBoundingClientRect()
        if (rect === undefined) return
        const height = ordered.length * 33 + 20
        const below = window.innerHeight - rect.bottom
        setPlace({
            left: Math.max(8, Math.min(rect.right - 200, window.innerWidth - 208)),
            top: below < height && rect.top > height ? rect.top - height - 4 : rect.bottom + 4,
        })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open])
    useEffect(() => {
        if (!open) return
        menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus()
        const close = (event: MouseEvent): void => {
            const target = event.target as Node
            if (!button.current?.contains(target) && !menu.current?.contains(target)) setOpen(false)
        }
        const onScroll = (): void => setOpen(false)
        window.addEventListener("mousedown", close)
        window.addEventListener("scroll", onScroll, true)
        return () => {
            window.removeEventListener("mousedown", close)
            window.removeEventListener("scroll", onScroll, true)
        }
    }, [open, place])
    const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
        const buttons = [
            ...(menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []),
        ]
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
        if (event.key === "Escape" || event.key === "Tab") {
            event.preventDefault()
            setOpen(false)
            button.current?.focus()
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault()
            const step = event.key === "ArrowDown" ? 1 : -1
            buttons[(at + step + buttons.length) % buttons.length]?.focus()
        }
    }
    return (
        <span onClick={(event) => event.stopPropagation()}>
            <button
                ref={button}
                type="button"
                className={s.menuButton}
                aria-label={label}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
            >
                <Icon name="more" />
            </button>
            {open && place !== undefined
                ? createPortal(
                      <div className={root} {...surface}>
                          <div ref={menu} role="menu" className={s.menu} style={place} onKeyDown={onKeyDown}>
                              {ordered.map((item, index) => (
                                  <React.Fragment key={item.label}>
                                      {index === firstDanger && index > 0 ? (
                                          <div className={s.menuRule} />
                                      ) : null}
                                      <button
                                          type="button"
                                          role="menuitem"
                                          className={s.menuItem}
                                          data-danger={item.danger === true ? "true" : undefined}
                                          disabled={item.disabled}
                                          onClick={() => {
                                              setOpen(false)
                                              item.onSelect()
                                          }}
                                      >
                                          {item.label}
                                      </button>
                                  </React.Fragment>
                              ))}
                          </div>
                      </div>,
                      document.body,
                  )
                : null}
        </span>
    )
}
