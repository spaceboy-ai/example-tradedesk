import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { root } from "./consoleTheme.css"
import { cx } from "./Controls"
import { Icon } from "./icons"
import * as s from "./Toolbar.styles.css"
import { useConsoleSurface } from "./surface"

/**
 * Above a list, inside its card: search first (it grows), then a chip per
 * filter, then Reset when anything is set, and the list's own controls at
 * the end. Hide it while the list is truly empty (no rows and no filters).
 */
export function ListToolbar({
    label,
    active,
    onReset,
    end,
    bare = false,
    children,
}: {
    /** Names the search region, e.g. "Filter shipments". */
    label: string
    /** Whether a search or filter is set (shows Reset). */
    active: boolean
    onReset: () => void
    /** At the right: the list's own controls (an export, a column choice). */
    end?: React.ReactNode
    /** Without its own padding and rule (outside a card). */
    bare?: boolean
    children: React.ReactNode
}): React.ReactElement {
    return (
        <div
            className={cx(s.toolbar, bare && s.toolbarBare)}
            role="search"
            aria-label={label}
            data-region="toolbar"
        >
            {children}
            {active ? (
                <button type="button" className={s.reset} onClick={onReset}>
                    Reset
                </button>
            ) : null}
            {end !== undefined ? <div className={s.toolbarEnd}>{end}</div> : null}
        </div>
    )
}

/**
 * The list's search. Typing applies after a short pause; Enter applies at
 * once; Escape clears. Follows `value` when it changes outside (Reset, Back).
 */
export function SearchField({
    value,
    onChange,
    placeholder,
    label,
    delay = 300,
}: {
    value: string
    onChange: (value: string) => void
    placeholder: string
    label: string
    delay?: number
}): React.ReactElement {
    const [text, setText] = useState(value)
    const timer = useRef<number | undefined>(undefined)
    useEffect(() => setText(value), [value])
    useEffect(() => () => window.clearTimeout(timer.current), [])
    const apply = (next: string): void => {
        window.clearTimeout(timer.current)
        if (next !== value) onChange(next)
    }
    return (
        <label className={s.search}>
            <span className={s.searchIcon}>
                <Icon name="search" />
            </span>
            <input
                type="search"
                className={s.searchInput}
                aria-label={label}
                placeholder={placeholder}
                value={text}
                onChange={(event) => {
                    const next = event.target.value
                    setText(next)
                    window.clearTimeout(timer.current)
                    timer.current = window.setTimeout(() => apply(next), delay)
                }}
                onKeyDown={(event) => {
                    if (event.key === "Enter") apply(text)
                    if (event.key === "Escape" && text !== "") {
                        event.stopPropagation()
                        setText("")
                        apply("")
                    }
                }}
            />
        </label>
    )
}

/** Places a popup under (or, without room, above) its button, inside the window. */
function usePopupPlace(
    open: boolean,
    anchor: React.RefObject<HTMLElement | null>,
    minWidth: number,
    height: number,
) {
    const [place, setPlace] = useState<React.CSSProperties>()
    useLayoutEffect(() => {
        if (!open) return
        const position = (): void => {
            const rect = anchor.current?.getBoundingClientRect()
            if (rect === undefined) return
            const width = Math.min(Math.max(rect.width, minWidth), window.innerWidth - 16)
            const below = window.innerHeight - rect.bottom - 8
            const above = rect.top - 8
            const up = below < Math.min(height, 240) && above > below
            setPlace({
                left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
                width,
                maxHeight: Math.max(160, Math.min(height, up ? above : below) - 4),
                ...(up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
            })
        }
        position()
        window.addEventListener("resize", position)
        window.addEventListener("scroll", position, true)
        return () => {
            window.removeEventListener("resize", position)
            window.removeEventListener("scroll", position, true)
        }
    }, [open, anchor, minWidth, height])
    return place
}

export interface Choice<T extends string = string> {
    value: T
    label: string
    /** A second, quieter line under the name. */
    description?: string
}

/**
 * A select-only combobox: a button showing the choice, and a list fixed to
 * the window. Arrows, Home and End move; a letter jumps; Enter or Space
 * chooses; Escape closes without choosing and gives focus back.
 */
function useListbox<T extends string>({
    choices,
    value,
    onChange,
}: {
    choices: readonly Choice<T>[]
    value: T
    onChange: (value: T) => void
}) {
    const [open, setOpen] = useState(false)
    const [active, setActive] = useState(0)
    const button = useRef<HTMLButtonElement>(null)
    const list = useRef<HTMLUListElement>(null)
    const listId = useId()
    const surface = useConsoleSurface()
    const current = Math.max(
        0,
        choices.findIndex((choice) => choice.value === value),
    )
    const show = (): void => {
        setActive(current)
        setOpen(true)
    }
    const choose = (index: number): void => {
        setOpen(false)
        button.current?.focus()
        const choice = choices[index]
        if (choice !== undefined && choice.value !== value) onChange(choice.value)
    }
    useEffect(() => {
        if (!open) return
        const close = (event: Event): void => {
            const target = event.target as Node
            if (!button.current?.contains(target) && !list.current?.contains(target)) setOpen(false)
        }
        window.addEventListener("mousedown", close)
        window.addEventListener("touchstart", close)
        return () => {
            window.removeEventListener("mousedown", close)
            window.removeEventListener("touchstart", close)
        }
    }, [open])
    useEffect(() => {
        if (open)
            list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" })
    }, [open, active])
    const onKeyDown = (event: React.KeyboardEvent): void => {
        if (!open) {
            if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
                event.preventDefault()
                show()
            }
            return
        }
        const last = choices.length - 1
        if (event.key === "ArrowDown") setActive((index) => Math.min(last, index + 1))
        else if (event.key === "ArrowUp") setActive((index) => Math.max(0, index - 1))
        else if (event.key === "Home") setActive(0)
        else if (event.key === "End") setActive(last)
        else if (event.key === "Enter" || event.key === " ") choose(active)
        else if (event.key === "Escape") {
            event.stopPropagation()
            setOpen(false)
        } else if (event.key === "Tab") {
            setOpen(false)
            return
        } else if (event.key.length === 1 && /\S/.test(event.key)) {
            const letter = event.key.toLowerCase()
            for (let step = 1; step <= choices.length; step += 1) {
                const index = (active + step) % choices.length
                if (choices[index].label.toLowerCase().startsWith(letter)) {
                    setActive(index)
                    break
                }
            }
        } else return
        event.preventDefault()
    }
    const optionId = (index: number): string => `${listId}-${index}`
    const renderList = (place: React.CSSProperties | undefined, label: string): React.ReactNode =>
        open && place !== undefined
            ? createPortal(
                  <div className={root} {...surface}>
                      <ul
                          ref={list}
                          id={listId}
                          role="listbox"
                          aria-label={label}
                          className={s.popup}
                          style={place}
                      >
                          {choices.map((choice, index) => (
                              <li
                                  key={choice.value}
                                  id={optionId(index)}
                                  data-index={index}
                                  role="option"
                                  aria-selected={choice.value === value}
                                  data-active={index === active ? "true" : undefined}
                                  className={s.option}
                                  onMouseDown={(event) => event.preventDefault()}
                                  onMouseMove={() => setActive(index)}
                                  onClick={() => choose(index)}
                              >
                                  <span className={s.optionLabel}>{choice.label}</span>
                                  {choice.value === value ? (
                                      <span className={s.optionCheck}>
                                          <Icon name="check" size={14} />
                                      </span>
                                  ) : null}
                                  {choice.description !== undefined ? (
                                      <span className={s.optionText}>{choice.description}</span>
                                  ) : null}
                              </li>
                          ))}
                      </ul>
                  </div>,
                  document.body,
              )
            : null
    return {
        open,
        button,
        buttonProps: {
            "aria-haspopup": "listbox" as const,
            "aria-expanded": open,
            "aria-controls": open ? listId : undefined,
            "aria-activedescendant": open ? optionId(active) : undefined,
            onKeyDown,
            onClick: () => (open ? setOpen(false) : show()),
        },
        renderList,
        current: choices[current],
    }
}

/**
 * A filter as a chip that reads "Status: Any"; set, it is filled with ink.
 * Its menu lists Any and the options, the current one ticked.
 */
export function FilterChip({
    name,
    value,
    options,
    anyLabel = "Any",
    onChange,
}: {
    name: string
    /** The chosen option's value, or "" for any. */
    value: string
    options: readonly Choice[]
    anyLabel?: string
    onChange: (value: string) => void
}): React.ReactElement {
    const choices: Choice[] = [{ value: "", label: anyLabel }, ...options]
    const box = useListbox({ choices, value, onChange })
    const place = usePopupPlace(box.open, box.button, 200, choices.length * 36 + 10)
    return (
        <>
            <button
                ref={box.button}
                type="button"
                className={s.chip}
                data-active={value !== "" ? "true" : undefined}
                aria-label={`${name}: ${box.current?.label ?? anyLabel}`}
                {...box.buttonProps}
            >
                <span className={s.chipName}>{name}:</span>
                <span className={s.chipValue}>{box.current?.label ?? anyLabel}</span>
                <Icon name="chevronDown" size={12} />
            </button>
            {box.renderList(place, name)}
        </>
    )
}

/**
 * A choice among a few named options, each with a line that says what it
 * means (a role, a plan, a region). A plain short choice is a Select; a
 * choice among hundreds is a search.
 */
export function ChoicePicker<T extends string>({
    value,
    choices,
    onChange,
    labelId,
    id,
    disabled,
}: {
    value: T
    choices: readonly Choice<T>[]
    onChange: (value: T) => void
    /** The id of the label that names it (a Field's label). */
    labelId: string
    id?: string
    disabled?: boolean
}): React.ReactElement {
    const box = useListbox({ choices, value, onChange })
    const place = usePopupPlace(box.open, box.button, 320, choices.length * 56 + 10)
    const buttonId = useId()
    return (
        <>
            <button
                ref={box.button}
                id={id ?? buttonId}
                type="button"
                role="combobox"
                className={s.picker}
                disabled={disabled}
                aria-labelledby={`${labelId} ${id ?? buttonId}`}
                {...box.buttonProps}
            >
                <span>{box.current?.label}</span>
                <span className={s.pickerChevron}>
                    <Icon name="chevronDown" size={14} />
                </span>
            </button>
            {box.renderList(place, box.current?.label ?? "")}
        </>
    )
}
