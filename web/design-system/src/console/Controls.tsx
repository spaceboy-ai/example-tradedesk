import React from "react"
import * as s from "./Controls.styles.css"
import { label as labelClass } from "./consoleTheme.css"

export function cx(...names: (string | false | null | undefined)[]): string {
    return names.filter(Boolean).join(" ")
}

export type ButtonVariant = "primary" | "secondary" | "danger" | "plain"
export type ButtonSize = "xs" | "sm" | "md"

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    /** `primary` once per view (ink; the accent on hover); `secondary` outlined; `danger` red text; `plain` underlined text. */
    variant?: ButtonVariant
    /** 44 px (`md`, a site), 36 px (`sm`, the console default), 28 px (`xs`, rows and pagers). */
    size?: ButtonSize
}

export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "sm"): string {
    return cx(s.button, s.buttonVariant[variant], variant !== "plain" && s.buttonSize[size])
}

/** Console and form buttons. */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
    { variant = "secondary", size = "sm", className, type = "button", ...rest },
    ref,
) {
    return <button ref={ref} type={type} className={cx(buttonClass(variant, size), className)} {...rest} />
})

/** A link drawn as a button. */
export function ButtonLink({
    variant = "secondary",
    size = "sm",
    className,
    ...rest
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string
    variant?: ButtonVariant
    size?: ButtonSize
}): React.ReactElement {
    return <a className={cx(buttonClass(variant, size), className)} {...rest} />
}

export const Input = React.forwardRef<
    HTMLInputElement,
    React.InputHTMLAttributes<HTMLInputElement> & { mono?: boolean }
>(function Input({ className, mono = false, ...rest }, ref) {
    return <input ref={ref} className={cx(s.input, mono && s.inputMono, className)} {...rest} />
})

export const TextArea = React.forwardRef<
    HTMLTextAreaElement,
    React.TextareaHTMLAttributes<HTMLTextAreaElement> & { mono?: boolean }
>(function TextArea({ className, mono = false, ...rest }, ref) {
    return (
        <textarea ref={ref} className={cx(s.input, s.textArea, mono && s.inputMono, className)} {...rest} />
    )
})

export interface SelectOption {
    value: string
    label: string
    disabled?: boolean
}

export interface SelectProps {
    id?: string
    value: string
    onValueChange: (value: string) => void
    options: readonly SelectOption[]
    placeholder?: string
    disabled?: boolean
    className?: string
    "aria-label"?: string
    "aria-invalid"?: boolean
}

/** A native select in the input frame, its chevron 12 px from the edge. */
export function Select({
    value,
    onValueChange,
    options,
    placeholder,
    className,
    ...rest
}: SelectProps): React.ReactElement {
    return (
        <span className={cx(s.selectWrap, className)}>
            <select
                className={cx(s.input, s.select)}
                value={value}
                onChange={(event) => onValueChange(event.target.value)}
                {...rest}
            >
                {placeholder !== undefined ? (
                    <option value="" disabled>
                        {placeholder}
                    </option>
                ) : null}
                {options.map((option) => (
                    <option key={option.value} value={option.value} disabled={option.disabled}>
                        {option.label}
                    </option>
                ))}
            </select>
            <svg className={s.selectChevron} viewBox="0 0 12 12" aria-hidden="true">
                <path
                    d="M2.5 4.5 6 8l3.5-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            </svg>
        </span>
    )
}

export function Label({
    className,
    ...rest
}: React.LabelHTMLAttributes<HTMLLabelElement>): React.ReactElement {
    return <label className={cx(s.fieldLabel, className)} {...rest} />
}

/**
 * A labelled control. What is wrong with it shows under it (and replaces the
 * hint); the field's content sits at the top of its cell, so a message under
 * one field never moves its neighbour.
 */
export function Field({
    label,
    hint,
    error,
    htmlFor,
    wide = false,
    children,
}: {
    label: React.ReactNode
    hint?: React.ReactNode
    error?: React.ReactNode
    htmlFor?: string
    /** Takes the whole row of a two-column form. */
    wide?: boolean
    children: React.ReactNode
}): React.ReactElement {
    return (
        <div className={cx(s.field, wide && s.fieldWide)}>
            <label className={s.fieldLabel} htmlFor={htmlFor}>
                {label}
            </label>
            {children}
            {error !== undefined && error !== null && error !== false ? (
                <span className={s.fieldError} role="alert">
                    {error}
                </span>
            ) : hint !== undefined ? (
                <span className={s.fieldHint}>{hint}</span>
            ) : null}
        </div>
    )
}

/** A read-only value in the place of an input. */
export function FieldValue({ children }: { children: React.ReactNode }): React.ReactElement {
    return <div className={s.fieldValue}>{children}</div>
}

/** Fields in a column (`layout="column"`, at most 440 px), two to a row (`grid`), or one row with the button at its end (`row`). */
export function Form({
    layout = "column",
    className,
    ...rest
}: React.FormHTMLAttributes<HTMLFormElement> & { layout?: "column" | "grid" | "row" }): React.ReactElement {
    return (
        <form
            className={cx(s.form, layout === "grid" && s.formGrid, layout === "row" && s.formRow, className)}
            noValidate
            {...rest}
        />
    )
}

/** A labelled group of fields in a form: a mono label, then the fields two to a row (one on a phone). */
export function FormGroup({
    title,
    columns = 2,
    children,
}: {
    title: React.ReactNode
    columns?: 1 | 2
    children: React.ReactNode
}): React.ReactElement {
    return (
        <section className={s.formGroup}>
            <h3 className={labelClass}>{title}</h3>
            <div className={cx(s.form, columns === 2 && s.formGrid)}>{children}</div>
        </section>
    )
}

export function Switch({
    checked,
    onCheckedChange,
    disabled,
    id,
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledBy,
}: {
    checked: boolean
    onCheckedChange: (checked: boolean) => void
    disabled?: boolean
    id?: string
    "aria-label"?: string
    "aria-labelledby"?: string
}): React.ReactElement {
    return (
        <button
            type="button"
            role="switch"
            id={id}
            aria-checked={checked}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            disabled={disabled}
            className={s.switchRoot}
            onClick={() => onCheckedChange(!checked)}
        />
    )
}

export function Checkbox({
    label,
    ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & {
    label: React.ReactNode
}): React.ReactElement {
    return (
        <label className={s.check}>
            <input type="checkbox" {...rest} />
            {label}
        </label>
    )
}

/**
 * One setting: its name and one line on the left, a switch with its state
 * in words on the right; a note under it only when there is something to
 * say (saving, who changed it, why it is locked).
 */
export function SettingRow({
    title,
    description,
    checked,
    onCheckedChange,
    disabled,
    note,
}: {
    title: string
    description?: React.ReactNode
    checked: boolean
    onCheckedChange: (checked: boolean) => void
    disabled?: boolean
    note?: React.ReactNode
}): React.ReactElement {
    const id = React.useId()
    return (
        <div className={s.setting}>
            <div>
                <div id={id} className={s.settingLabel}>
                    {title}
                </div>
                {description !== undefined ? <p className={s.settingText}>{description}</p> : null}
                {note !== undefined ? <p className={s.settingText}>{note}</p> : null}
            </div>
            <span className={s.settingControl}>
                <Switch
                    checked={checked}
                    onCheckedChange={onCheckedChange}
                    disabled={disabled}
                    aria-labelledby={id}
                />
                {checked ? "On" : "Off"}
            </span>
        </div>
    )
}
