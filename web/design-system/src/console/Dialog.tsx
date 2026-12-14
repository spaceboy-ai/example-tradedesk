import React, { useCallback, useEffect, useId, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { SecretField } from "./Code"
import { root } from "./consoleTheme.css"
import { Button, cx, type ButtonSize, type ButtonVariant } from "./Controls"
import * as s from "./Dialog.styles.css"
import { Icon } from "./icons"
import { useConsoleSurface } from "./surface"

const FOCUSABLE =
    'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

/** Traps focus inside `container` while mounted, locks the page's scroll, and gives focus back on close. */
function useModal(container: React.RefObject<HTMLElement | null>, onEscape: () => void): void {
    const escape = useRef(onEscape)
    escape.current = onEscape
    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null
        const element = container.current
        const first =
            element?.querySelector<HTMLElement>("[autofocus], input, select, textarea") ??
            element?.querySelector<HTMLElement>(FOCUSABLE)
        first?.focus()
        const overflow = document.body.style.overflow
        document.body.style.overflow = "hidden"
        const onKey = (event: KeyboardEvent): void => {
            if (event.key === "Escape") {
                event.stopPropagation()
                escape.current()
                return
            }
            if (event.key !== "Tab" || element === null) return
            const stops = [...element.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
                (stop) => stop.getClientRects().length > 0,
            )
            if (stops.length === 0) return
            const active = document.activeElement
            if (event.shiftKey && (active === stops[0] || !element.contains(active))) {
                event.preventDefault()
                stops[stops.length - 1].focus()
            } else if (!event.shiftKey && (active === stops[stops.length - 1] || !element.contains(active))) {
                event.preventDefault()
                stops[0].focus()
            }
        }
        document.addEventListener("keydown", onKey, true)
        return () => {
            document.removeEventListener("keydown", onKey, true)
            document.body.style.overflow = overflow
            opener?.focus?.()
        }
    }, [container])
}

function DialogFrame({
    title,
    onClose,
    wide,
    actions,
    children,
}: {
    title: React.ReactNode
    onClose: () => void
    wide: boolean
    actions?: React.ReactNode
    children: React.ReactNode
}): React.ReactElement {
    const titleId = useId()
    const card = useRef<HTMLDivElement>(null)
    const surface = useConsoleSurface()
    useModal(card, onClose)
    return createPortal(
        <div
            className={cx(root, s.backdrop)}
            {...surface}
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onClose()
            }}
        >
            <div
                ref={card}
                className={cx(s.card, wide && s.cardWide)}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
            >
                <h2 id={titleId} className={s.title}>
                    {title}
                </h2>
                {children}
                {actions !== undefined ? <div className={s.actions}>{actions}</div> : null}
            </div>
        </div>,
        document.body,
    )
}

/** A modal dialog for a short form or a confirmation. Escape, the backdrop and Cancel close it. */
export function Dialog({
    open,
    title,
    onClose,
    children,
    actions,
    wide = false,
}: {
    open: boolean
    title: React.ReactNode
    onClose: () => void
    children: React.ReactNode
    /** Bottom right: Cancel, then the primary action. */
    actions?: React.ReactNode
    /** A form of two columns of fields: 640 px instead of 480. */
    wide?: boolean
}): React.ReactElement | null {
    if (!open) return null
    return (
        <DialogFrame title={title} onClose={onClose} wide={wide} actions={actions}>
            {children}
        </DialogFrame>
    )
}

/**
 * Create or edit in a dialog. The button opens it; the form inside is
 * mounted fresh each time (a new form never carries the last item's values)
 * and calls `close` when its save succeeds.
 */
export function FormDialog({
    label,
    title,
    variant = "primary",
    size = "sm",
    disabled,
    wide,
    children,
}: {
    /** The button's words. */
    label: React.ReactNode
    title: React.ReactNode
    variant?: ButtonVariant
    size?: ButtonSize
    disabled?: boolean
    wide?: boolean
    children: (close: () => void) => React.ReactNode
}): React.ReactElement {
    const [open, setOpen] = useState(false)
    const close = useCallback(() => setOpen(false), [])
    return (
        <>
            <Button variant={variant} size={size} disabled={disabled} onClick={() => setOpen(true)}>
                {label}
            </Button>
            <Dialog open={open} title={title} onClose={close} wide={wide}>
                {open ? children(close) : null}
            </Dialog>
        </>
    )
}

/** Asks before something that cannot be undone, naming the thing; the confirm button says what happens. */
export function ConfirmDialog({
    open,
    title,
    children,
    confirmLabel,
    danger = false,
    busy = false,
    onConfirm,
    onClose,
}: {
    open: boolean
    title: React.ReactNode
    children?: React.ReactNode
    confirmLabel: string
    danger?: boolean
    busy?: boolean
    onConfirm: () => void
    onClose: () => void
}): React.ReactElement | null {
    return (
        <Dialog
            open={open}
            title={title}
            onClose={onClose}
            actions={
                <>
                    <Button onClick={onClose}>Cancel</Button>
                    <Button variant={danger ? "danger" : "primary"} disabled={busy} onClick={onConfirm}>
                        {confirmLabel}
                    </Button>
                </>
            }
        >
            {children !== undefined ? <p className={s.body}>{children}</p> : null}
        </Dialog>
    )
}

/**
 * A long form or a record's detail: the full height of the window at the
 * right (the whole screen on a phone), its title and actions pinned.
 */
export function Sheet({
    open,
    title,
    onClose,
    actions,
    width = 720,
    children,
}: {
    open: boolean
    title: React.ReactNode
    onClose: () => void
    actions?: React.ReactNode
    width?: number
    children: React.ReactNode
}): React.ReactElement | null {
    if (!open) return null
    return (
        <SheetFrame title={title} onClose={onClose} actions={actions} width={width}>
            {children}
        </SheetFrame>
    )
}

function SheetFrame({
    title,
    onClose,
    actions,
    width,
    children,
}: {
    title: React.ReactNode
    onClose: () => void
    actions?: React.ReactNode
    width: number
    children: React.ReactNode
}): React.ReactElement {
    const titleId = useId()
    const panel = useRef<HTMLDivElement>(null)
    const surface = useConsoleSurface()
    useModal(panel, onClose)
    return createPortal(
        <div
            className={cx(root, s.backdrop, s.sheetBackdrop)}
            {...surface}
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onClose()
            }}
        >
            <div
                ref={panel}
                className={s.sheet}
                style={{ ["--ck-sheet" as string]: `${width}px` }}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
            >
                <div className={s.sheetHead}>
                    <h2 id={titleId} className={s.title}>
                        {title}
                    </h2>
                    <button type="button" className={s.close} aria-label="Close" onClick={onClose}>
                        <Icon name="close" />
                    </button>
                </div>
                <div className={s.sheetBody}>{children}</div>
                {actions !== undefined ? <div className={s.sheetFoot}>{actions}</div> : null}
            </div>
        </div>,
        document.body,
    )
}

/** A value shown exactly once (a new key's secret, a share link): copy it now; Done dismisses it. */
export function Once({
    title,
    value,
    note,
    onDismiss,
}: {
    title: string
    value: string
    note: string
    onDismiss: () => void
}): React.ReactElement {
    return (
        <div className={s.once} role="status">
            <div className={s.onceHead}>
                <strong>{title}</strong>
                <Button variant="plain" onClick={onDismiss}>
                    Done
                </Button>
            </div>
            <SecretField label={title} preview={value} value={value} />
            <p>{note}</p>
        </div>
    )
}
