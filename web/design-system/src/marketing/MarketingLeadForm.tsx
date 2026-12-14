import React, { useId, useState } from "react"
import { marketingTextStamp } from "./marketingItemStamp"
import { MarketingIcon, type MarketingIconName } from "./marketingIcons"
import { marketingHref, type MarketingCta } from "./marketingContent"
import { marketingQuoteKey, useMarketingQuote, type MarketingQuoteLine } from "./marketingQuote"
import * as styles from "./MarketingLeadForm.styles.css"

export type MarketingLeadFormVariant = "inline-email" | "contact-block" | "detail-form" | "quote-list"

/** One input of the `detail-form` variant. */
export interface MarketingLeadFormField {
    /** Key in the submitted detail record, e.g. "name", "company". */
    name: string
    label: string
    /** Input treatment; exactly one field should be `email`. */
    type?: "text" | "email" | "tel" | "date" | "textarea" | "select"
    placeholder?: string
    required?: boolean
    /** Textareas and long inputs span both columns of the field grid. */
    fullWidth?: boolean
    /**
     * `select` only: the choices, verbatim. A required select submits its
     * first option by default (the browser's native behavior with no empty
     * sentinel); an optional one leads with an empty choice labeled by the
     * placeholder.
     */
    options?: string[]
    /** Caps the input's length (a long message against a payload limit). */
    maxLength?: number
}

/** name / email / company / message — the classic qualified-lead quartet. */
const DEFAULT_DETAIL_FIELDS: MarketingLeadFormField[] = [
    { name: "name", label: "Name", required: true },
    { name: "email", label: "Work email", type: "email", required: true },
    { name: "company", label: "Company", fullWidth: true },
    { name: "message", label: "What are you hoping to solve?", type: "textarea", fullWidth: true },
]

/** The email-capture trio shared by `inline-email` and the hero's `form-first`. */
export interface MarketingLeadCaptureContent {
    placeholder: string
    cta: string
    /** Shown in place of the form once `joined` is true. */
    confirmation: string
}

/** One tap-to-choose option on an intake card ("Water", "Fire"). */
export interface MarketingLeadChoice {
    label: string
    icon?: MarketingIconName
}

/**
 * The hero's `form-first` capture, grown into an intake card when it asks
 * more than an email: a `heading` over it ("What happened?"), a row of
 * single-choice `choices` submitted as `choice`, one short extra `field`
 * submitted under its own name (a ZIP code), and a `contact` input that
 * collects a callback number (`tel`, submitted as `phone`) instead of an
 * email. Every addition is optional — the bare trio stays the one-line
 * email capture.
 */
export interface MarketingLeadIntake extends MarketingLeadCaptureContent {
    heading?: string
    choices?: MarketingLeadChoice[]
    field?: { name: string; label: string; placeholder?: string }
    contact?: "email" | "tel"
}

/** One way to reach you: mailto, tel, an address, or a social link. */
export interface MarketingContactChannel {
    /** e.g. "Email", "Phone", "Studio", "Instagram". */
    label: string
    /** Display text, e.g. "hello@studio.example" or "12 Harbor Rd". */
    value: string
    /** Link target (mailto:, tel:, https://); renders as plain text when omitted. */
    href?: string
}

/** Data-only content — persistence handlers are injected by the binder. */
export interface MarketingLeadFormContent extends Partial<MarketingLeadCaptureContent> {
    kicker?: string
    title?: string
    /** `contact-block` and `detail-form`: invitation copy above the form/channels. */
    body?: string
    /** The ways to reach you: `contact-block`'s body, `detail-form`'s trailer. */
    channels?: MarketingContactChannel[]
    /** `detail-form`/`quote-list`: the inputs; defaults to name/email/company/message. */
    fields?: MarketingLeadFormField[]
    /** `quote-list` only: the list panel's words. */
    quote?: MarketingQuoteFormContent
}

/**
 * `quote-list`'s list panel: the lines the visitor added from the catalog,
 * each with a quantity field, submitted with the form as `items`.
 */
export interface MarketingQuoteFormContent {
    /** Over the list, e.g. "Your quote list". */
    listTitle: string
    /** Shown while the list is empty. */
    empty: string
    /** Label of each line's quantity field. */
    qtyLabel?: string
    /** Label of each line's remove button. */
    removeLabel?: string
    /** Where to go and add lines ("Browse products"). */
    browse?: MarketingCta
    /** After sending: the button that starts a fresh request. */
    restartLabel?: string
}

export interface MarketingLeadFormProps extends MarketingLeadFormContent {
    variant?: MarketingLeadFormVariant
    anchorId?: string
    joined: boolean
    /**
     * `detail-form` passes the other fields alongside the email;
     * `quote-list` adds its lines as `extra.items`.
     */
    onSubmit: (email: string, details?: Record<string, string>, extra?: Record<string, unknown>) => void
}

/**
 * The email capture form shared by the lead-form section and the hero's
 * `form-first` variant. Purely presentational: where the email goes
 * (localStorage, a waitlist mutation) is the binder's decision.
 */
export function LeadCaptureFields({
    placeholder,
    cta,
    confirmation,
    joined,
    onSubmit,
}: MarketingLeadCaptureContent & Pick<MarketingLeadFormProps, "joined" | "onSubmit">): React.ReactElement {
    const [email, setEmail] = useState("")
    const [trap, setTrap] = useState("")

    if (joined) {
        return <p className={styles.confirmation}>{confirmation}</p>
    }

    const submit = (event: React.FormEvent): void => {
        event.preventDefault()
        const trimmed = email.trim()
        if (!trimmed.includes("@")) {
            return
        }
        // The trap value rides along only when a bot filled it; the managed
        // forms pipeline silently drops such submissions server-side.
        onSubmit(trimmed, trap !== "" ? { [HONEYPOT_FIELD]: trap } : undefined)
    }

    return (
        <form className={styles.form} onSubmit={submit}>
            <HoneypotInput value={trap} onChange={setTrap} />
            <input
                type="email"
                required
                className={styles.input}
                placeholder={placeholder}
                aria-label="Email address"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
            />
            <button type="submit" className={styles.button}>
                {cta}
            </button>
        </form>
    )
}

/**
 * The intake card: the hero's `form-first` capture when it asks more than
 * an email (see MarketingLeadIntake). The choices are a radio group styled
 * as icon tiles; the submit posts the contact value as the lead's email —
 * or, for a `tel` contact, an empty email with the number as `phone` —
 * with the choice and the extra field alongside.
 */
export function LeadIntakeCard({
    heading,
    choices,
    field,
    contact = "email",
    placeholder,
    cta,
    confirmation,
    joined,
    onSubmit,
    className,
}: MarketingLeadIntake &
    Pick<MarketingLeadFormProps, "joined" | "onSubmit"> & { className?: string }): React.ReactElement {
    const groupName = useId()
    const [choice, setChoice] = useState(choices?.[0]?.label ?? "")
    const [extra, setExtra] = useState("")
    const [value, setValue] = useState("")
    const [trap, setTrap] = useState("")
    const tel = contact === "tel"

    const submit = (event: React.FormEvent): void => {
        event.preventDefault()
        const trimmed = value.trim()
        if (tel ? trimmed.replace(/\D/g, "").length < 7 : !trimmed.includes("@")) {
            return
        }
        const details: Record<string, string> = {}
        if (tel) details.phone = trimmed
        if (choice !== "") details.choice = choice
        if (field !== undefined && extra.trim() !== "") details[field.name] = extra.trim()
        if (trap !== "") details[HONEYPOT_FIELD] = trap
        onSubmit(tel ? "" : trimmed, details)
    }

    return (
        <div className={className !== undefined ? `${styles.intake} ${className}` : styles.intake}>
            {heading !== undefined ? (
                <p className={styles.intakeHeading} {...marketingTextStamp("form.heading")}>
                    {heading}
                </p>
            ) : null}
            {joined ? (
                <p className={styles.confirmation}>{confirmation}</p>
            ) : (
                <form className={styles.intakeForm} onSubmit={submit}>
                    <HoneypotInput value={trap} onChange={setTrap} />
                    {choices !== undefined && choices.length > 0 ? (
                        <fieldset className={styles.intakeChoices}>
                            <legend className={styles.intakeLegend}>{heading ?? "What do you need?"}</legend>
                            {choices.map((option) => (
                                <label
                                    key={option.label}
                                    className={
                                        option.label === choice
                                            ? `${styles.intakeChoice} ${styles.intakeChoiceOn}`
                                            : styles.intakeChoice
                                    }
                                >
                                    <input
                                        type="radio"
                                        name={groupName}
                                        className={styles.intakeRadio}
                                        checked={option.label === choice}
                                        onChange={() => setChoice(option.label)}
                                    />
                                    {option.icon !== undefined ? (
                                        <MarketingIcon name={option.icon} size={22} />
                                    ) : null}
                                    <span>{option.label}</span>
                                </label>
                            ))}
                        </fieldset>
                    ) : null}
                    {field !== undefined ? (
                        <input
                            type="text"
                            className={styles.intakeInput}
                            placeholder={field.placeholder ?? field.label}
                            aria-label={field.label}
                            value={extra}
                            onChange={(event) => setExtra(event.target.value)}
                        />
                    ) : null}
                    <input
                        type={tel ? "tel" : "email"}
                        required
                        className={styles.intakeInput}
                        placeholder={placeholder}
                        aria-label={tel ? "Phone number" : "Email address"}
                        value={value}
                        onChange={(event) => setValue(event.target.value)}
                    />
                    <button type="submit" className={styles.intakeButton}>
                        {cta}
                    </button>
                </form>
            )}
        </div>
    )
}

/**
 * The honeypot field name the managed forms pipeline drops on sight (must
 * match the platform's FORMS_HONEYPOT_FIELD). Underscore-prefixed fields are
 * machinery: the platform never shows them to the site owner.
 */
const HONEYPOT_FIELD = "_trap"

/**
 * A visually hidden text input humans never see or reach (off-screen,
 * untabbable, hidden from assistive tech) but naive form-filling bots
 * complete. A non-empty value marks the submission as spam server-side.
 */
function HoneypotInput({
    value,
    onChange,
}: {
    value: string
    onChange: (value: string) => void
}): React.ReactElement {
    return (
        <input
            type="text"
            name={HONEYPOT_FIELD}
            className={styles.trap}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            value={value}
            onChange={(event) => onChange(event.target.value)}
        />
    )
}

/** One labeled input of a detail form. */
function DetailField({
    field,
    values,
    setValue,
}: {
    field: MarketingLeadFormField
    values: Record<string, string>
    setValue: (name: string, value: string) => void
}): React.ReactElement {
    const fullWidth = field.fullWidth === true || field.type === "textarea"
    const fieldClass = fullWidth ? `${styles.detailField} ${styles.detailFieldFull}` : styles.detailField
    const id = `lead-${field.name}`
    return (
        <div className={fieldClass}>
            <label className={styles.detailLabel} htmlFor={id}>
                {field.label}
            </label>
            {field.type === "textarea" ? (
                <textarea
                    id={id}
                    className={styles.detailTextarea}
                    placeholder={field.placeholder}
                    required={field.required}
                    maxLength={field.maxLength}
                    value={values[field.name] ?? ""}
                    onChange={(event) => setValue(field.name, event.target.value)}
                />
            ) : field.type === "select" ? (
                <select
                    id={id}
                    className={styles.detailSelect}
                    required={field.required}
                    value={values[field.name] ?? (field.required ? (field.options?.[0] ?? "") : "")}
                    onChange={(event) => setValue(field.name, event.target.value)}
                >
                    {field.required !== true && <option value="">{field.placeholder ?? "—"}</option>}
                    {(field.options ?? []).map((option) => (
                        <option key={option} value={option}>
                            {option}
                        </option>
                    ))}
                </select>
            ) : (
                <input
                    id={id}
                    type={field.type ?? "text"}
                    className={styles.detailInput}
                    placeholder={field.placeholder}
                    required={field.required}
                    maxLength={field.maxLength}
                    value={values[field.name] ?? ""}
                    onChange={(event) => setValue(field.name, event.target.value)}
                />
            )}
        </div>
    )
}

/** The field values a detail form submits (an untouched required select submits what it shows). */
function detailValues(
    fields: MarketingLeadFormField[],
    values: Record<string, string>,
): Record<string, string> {
    const details: Record<string, string> = {}
    for (const field of fields) {
        const untouched = field.type === "select" && field.required === true ? (field.options?.[0] ?? "") : ""
        const value = (values[field.name] ?? untouched).trim()
        if (value !== "") details[field.name] = value
    }
    return details
}

/** The contract's cap on submitted lines. */
const QUOTE_MAX_ITEMS = 50

/**
 * `quote-list`: the request-a-quote desk. The list panel carries the lines
 * the visitor added from the catalog (quantity per line, remove), the
 * channels (the locations) under it; the form beside it submits the
 * fields plus the lines as `items` ({ family, product, label, partNumber,
 * qty }). After sending, the list clears and the confirmation offers a
 * fresh request — the desk takes more than one quote per visit.
 */
function QuoteListForm({
    fields,
    body,
    cta,
    confirmation,
    channels,
    quote: words,
    onSubmit,
}: {
    fields: MarketingLeadFormField[]
    body?: string
    cta: string
    confirmation: string
    channels?: MarketingContactChannel[]
    quote?: MarketingQuoteFormContent
    onSubmit: MarketingLeadFormProps["onSubmit"]
}): React.ReactElement {
    const quote = useMarketingQuote()
    const [values, setValues] = useState<Record<string, string>>({})
    const [trap, setTrap] = useState("")
    const [sent, setSent] = useState<MarketingQuoteLine[] | null>(null)
    const lines = quote?.lines ?? []
    const emailField = fields.find((field) => field.type === "email") ?? fields[0]
    const setValue = (name: string, value: string): void =>
        setValues((current) => ({ ...current, [name]: value }))

    const submit = (event: React.FormEvent): void => {
        event.preventDefault()
        const email = (values[emailField?.name ?? "email"] ?? "").trim()
        if (!email.includes("@")) return
        const details = detailValues(fields, values)
        if (trap !== "") details[HONEYPOT_FIELD] = trap
        const items = lines.slice(0, QUOTE_MAX_ITEMS).map((line) => ({
            family: line.family,
            product: line.product,
            label: line.label,
            ...(line.partNumber !== undefined ? { partNumber: line.partNumber } : {}),
            qty: line.qty.trim() !== "" ? line.qty.trim() : "1",
        }))
        onSubmit(email, details, { items })
        setSent(lines)
        setValues({})
        quote?.clear()
    }

    if (sent !== null) {
        return (
            <div className={styles.quoteSent} role="status">
                <p className={styles.confirmation}>{confirmation}</p>
                {sent.length > 0 ? (
                    <ul className={styles.quoteSentLines}>
                        {sent.map((line) => (
                            <li key={marketingQuoteKey(line)}>
                                <span>{line.label}</span>
                                <span className={styles.quotePart}>
                                    {line.qty.trim() !== "" ? line.qty : "1"}
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : null}
                <button type="button" className={styles.quoteRestart} onClick={() => setSent(null)}>
                    {words?.restartLabel ?? "Start another request"}
                </button>
            </div>
        )
    }

    return (
        <div className={styles.quoteGrid}>
            <div className={styles.quotePanel}>
                {words !== undefined ? (
                    <h3 className={styles.quoteTitle}>
                        <span {...marketingTextStamp("quote.listTitle")}>{words.listTitle}</span>
                        <span className={styles.quoteCount}>{lines.length}</span>
                    </h3>
                ) : null}
                {lines.length === 0 ? (
                    <div className={styles.quoteEmpty}>
                        {words !== undefined ? (
                            <p {...marketingTextStamp("quote.empty")}>{words.empty}</p>
                        ) : null}
                        {words?.browse !== undefined ? (
                            <a
                                className={styles.quoteBrowse}
                                href={marketingHref(words.browse)}
                                {...marketingTextStamp("quote.browse.label")}
                            >
                                {words.browse.label}
                                <span aria-hidden> →</span>
                            </a>
                        ) : null}
                    </div>
                ) : (
                    <ul className={styles.quoteLines} aria-label={words?.listTitle}>
                        {lines.map((line) => {
                            const key = marketingQuoteKey(line)
                            return (
                                <li key={key} className={styles.quoteLine}>
                                    <span className={styles.quoteLineText}>
                                        <span className={styles.quoteLineLabel}>{line.label}</span>
                                        {line.partNumber !== undefined ? (
                                            <span className={styles.quotePart}>{line.partNumber}</span>
                                        ) : null}
                                    </span>
                                    <label className={styles.quoteQty}>
                                        <span className={styles.quoteQtyLabel}>
                                            {words?.qtyLabel ?? "Qty"}
                                        </span>
                                        <input
                                            type="text"
                                            inputMode="text"
                                            className={styles.quoteQtyInput}
                                            value={line.qty}
                                            maxLength={24}
                                            aria-label={`${words?.qtyLabel ?? "Qty"}: ${line.label}`}
                                            onChange={(event) => quote?.setQty(line, event.target.value)}
                                        />
                                    </label>
                                    <button
                                        type="button"
                                        className={styles.quoteRemove}
                                        aria-label={`${words?.removeLabel ?? "Remove"}: ${line.label}`}
                                        onClick={() => quote?.remove(line)}
                                    >
                                        ×
                                    </button>
                                </li>
                            )
                        })}
                    </ul>
                )}
                {channels !== undefined && channels.length > 0 ? (
                    <ContactChannels channels={channels} className={styles.quoteChannels} />
                ) : null}
            </div>
            <div>
                {body !== undefined ? <p className={styles.body}>{body}</p> : null}
                <form className={styles.detailForm} onSubmit={submit}>
                    <HoneypotInput value={trap} onChange={setTrap} />
                    {fields.map((field) => (
                        <DetailField key={field.name} field={field} values={values} setValue={setValue} />
                    ))}
                    <div className={styles.detailSubmitRow}>
                        <button type="submit" className={styles.button}>
                            {cta}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}

/** The qualified-lead card: labeled fields on a bordered surface. */
function DetailFormFields({
    fields,
    cta,
    confirmation,
    joined,
    onSubmit,
}: {
    fields: MarketingLeadFormField[]
    cta: string
    confirmation: string
    joined: boolean
    onSubmit: MarketingLeadFormProps["onSubmit"]
}): React.ReactElement {
    const [values, setValues] = useState<Record<string, string>>({})
    const [trap, setTrap] = useState("")

    if (joined) {
        return <p className={styles.confirmation}>{confirmation}</p>
    }

    const emailField = fields.find((field) => field.type === "email") ?? fields[0]

    const submit = (event: React.FormEvent): void => {
        event.preventDefault()
        const email = (values[emailField?.name ?? "email"] ?? "").trim()
        if (!email.includes("@")) {
            return
        }
        const details: Record<string, string> = {}
        for (const field of fields) {
            // An untouched required select is showing its first option —
            // submit what the guest sees, not the untouched empty state.
            const untouched =
                field.type === "select" && field.required === true ? (field.options?.[0] ?? "") : ""
            const value = (values[field.name] ?? untouched).trim()
            if (value !== "") {
                details[field.name] = value
            }
        }
        if (trap !== "") {
            details[HONEYPOT_FIELD] = trap
        }
        onSubmit(email, details)
    }

    const setValue = (name: string, value: string): void =>
        setValues((current) => ({ ...current, [name]: value }))

    return (
        <form className={styles.detailForm} onSubmit={submit}>
            <HoneypotInput value={trap} onChange={setTrap} />
            {fields.map((field) => (
                <DetailField key={field.name} field={field} values={values} setValue={setValue} />
            ))}
            <div className={styles.detailSubmitRow}>
                <button type="submit" className={styles.button}>
                    {cta}
                </button>
            </div>
        </form>
    )
}

/**
 * Direct-contact channels: `contact-block`'s whole body, and an optional
 * trailer under `detail-form` (channels without an href render as plain
 * selectable text — for showing an email address without a mailto link,
 * which would open a local mail app most visitors don't use).
 */
function ContactChannels({
    channels,
    className = styles.channels,
}: {
    channels: MarketingContactChannel[]
    className?: string
}): React.ReactElement {
    return (
        <div className={className}>
            {channels.map((channel) => (
                <div key={channel.label} className={styles.channel}>
                    <span className={styles.channelLabel}>{channel.label}</span>
                    {channel.href !== undefined ? (
                        <a className={styles.channelLink} href={channel.href}>
                            {channel.value}
                        </a>
                    ) : (
                        <span className={styles.channelValue}>{channel.value}</span>
                    )}
                </div>
            ))}
        </div>
    )
}

/**
 * Intent-capture section. `inline-email` is the single-input waitlist form;
 * `contact-block` swaps the form for direct channels (mailto/phone/address/
 * socials) — the local-business and portfolio pattern; `detail-form` is the
 * qualified-lead card (name/email/company/message by default, `fields`
 * overrides) for agencies, studios, and sales-led products.
 */
export function MarketingLeadForm({
    variant = "inline-email",
    anchorId,
    kicker,
    title,
    placeholder,
    cta,
    confirmation,
    body,
    channels,
    fields,
    quote,
    joined,
    onSubmit,
}: MarketingLeadFormProps): React.ReactElement {
    return (
        <section
            id={anchorId}
            className={variant === "quote-list" ? `${styles.wrap} ${styles.wrapQuote}` : styles.wrap}
            aria-label={title ?? cta ?? "Contact"}
        >
            {kicker !== undefined ? <span className={styles.kicker}>{kicker}</span> : null}
            {title !== undefined ? <h2 className={styles.title}>{title}</h2> : null}
            {variant === "quote-list" ? (
                <QuoteListForm
                    fields={fields ?? DEFAULT_DETAIL_FIELDS}
                    body={body}
                    cta={cta ?? "Request a quote"}
                    confirmation={
                        confirmation ?? "Thanks — your request is in. We'll reply within one business day."
                    }
                    channels={channels}
                    quote={quote}
                    onSubmit={onSubmit}
                />
            ) : variant === "detail-form" ? (
                <>
                    {body !== undefined ? <p className={styles.body}>{body}</p> : null}
                    <DetailFormFields
                        fields={fields ?? DEFAULT_DETAIL_FIELDS}
                        cta={cta ?? "Send message"}
                        confirmation={confirmation ?? "Thanks — we'll be in touch shortly."}
                        joined={joined}
                        onSubmit={onSubmit}
                    />
                    {channels !== undefined && channels.length > 0 ? (
                        <ContactChannels channels={channels} className={styles.channelsTrailer} />
                    ) : null}
                </>
            ) : variant === "contact-block" ? (
                <>
                    {body !== undefined ? <p className={styles.body}>{body}</p> : null}
                    <ContactChannels channels={channels ?? []} />
                </>
            ) : placeholder !== undefined && cta !== undefined && confirmation !== undefined ? (
                <LeadCaptureFields
                    placeholder={placeholder}
                    cta={cta}
                    confirmation={confirmation}
                    joined={joined}
                    onSubmit={onSubmit}
                />
            ) : null}
        </section>
    )
}
