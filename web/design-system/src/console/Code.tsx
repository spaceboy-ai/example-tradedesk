import React, { useEffect, useRef, useState, useSyncExternalStore } from "react"
import * as s from "./Code.styles.css"
import { srOnly } from "./consoleTheme.css"
import { cx } from "./Controls"
import { Icon } from "./icons"

async function writeClipboard(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text)
        return true
    } catch {
        return false
    }
}

export function CopyButton({
    text,
    label = "Copy",
    light = false,
}: {
    text: string | (() => Promise<string>)
    label?: string
    /** On a light surface (a prompt card, a row) rather than a code box. */
    light?: boolean
}): React.ReactElement {
    const [copied, setCopied] = useState(false)
    return (
        <button
            type="button"
            className={cx(s.copy, light && s.copyLight)}
            onClick={() => {
                void (typeof text === "string" ? Promise.resolve(text) : text())
                    .then(writeClipboard)
                    .then((ok) => {
                        if (ok) {
                            setCopied(true)
                            window.setTimeout(() => setCopied(false), 1600)
                        }
                    })
            }}
        >
            <span aria-live="polite">{copied ? "Copied" : label}</span>
        </button>
    )
}

export type CodeLanguage = "json" | "html" | "css" | "bash" | "ts" | "http" | "text"
type TokenKind = keyof typeof s.token

const GRAMMARS: Record<Exclude<CodeLanguage, "text">, { pattern: RegExp; kinds: TokenKind[] }> = {
    json: {
        pattern:
            /("(?:\\.|[^"\\])*"(?=\s*:))|("(?:\\.|[^"\\])*")|(-?\b\d+(?:\.\d+)?\b)|\b(true|false|null)\b/g,
        kinds: ["key", "str", "num", "num"],
    },
    html: {
        pattern: /(<!--.*?-->)|(\{\{.*?\}\})|(<\/?[a-zA-Z][\w-]*|\/?>)|([\w:-]+(?==))|("[^"]*")/g,
        kinds: ["comment", "str", "key", "dim", "ok"],
    },
    css: {
        pattern:
            /(\/\*.*?\*\/)|(@[\w-]+)|([\w-]+(?=\s*:))|(\b\d+(?:\.\d+)?(?:px|pt|mm|cm|in|em|rem|%)?)|("[^"]*"|'[^']*')/g,
        kinds: ["comment", "key", "key", "num", "str"],
    },
    bash: {
        pattern: /(#.*$)|("(?:\\.|[^"\\])*"|'[^']*')|(\$\{?[A-Za-z_]+\}?)|(\s-{1,2}[A-Za-z][\w-]*)/g,
        kinds: ["comment", "str", "key", "dim"],
    },
    ts: {
        pattern:
            /(\/\/.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(import|from|export|const|let|await|async|new|return|function|type|interface|if|else|for|of|throw)\b|([A-Za-z_$][\w$]*(?=\s*:))|(-?\b\d+(?:\.\d+)?\b)/g,
        kinds: ["comment", "str", "ok", "key", "num"],
    },
    http: {
        pattern:
            /^((?:GET|POST|PUT|PATCH|DELETE)\b)|^(HTTP\/[\d.]+ \d+.*|\d{3} [A-Za-z ]+)$|("(?:\\.|[^"\\])*"(?=\s*:))|("(?:\\.|[^"\\])*")|(-?\b\d+(?:\.\d+)?\b)/g,
        kinds: ["ok", "ok", "key", "str", "num"],
    },
}

/** Colours one line of code (a small grammar per language; enough for samples, not an editor). */
export function tokenize(line: string, language: CodeLanguage): React.ReactNode[] {
    if (language === "text") return [line]
    const grammar = GRAMMARS[language]
    const out: React.ReactNode[] = []
    let cursor = 0
    let index = 0
    for (const match of line.matchAll(grammar.pattern)) {
        const start = match.index ?? 0
        if (start > cursor) out.push(line.slice(cursor, start))
        const group = match.slice(1).findIndex((value) => value !== undefined)
        out.push(
            <span key={index++} className={s.token[grammar.kinds[group]]}>
                {match[0]}
            </span>,
        )
        cursor = start + match[0].length
    }
    if (cursor < line.length) out.push(line.slice(cursor))
    return out
}

export interface CodeBoxProps {
    code: string
    language?: CodeLanguage
    /** The caption in the bar: a file name, a method and path, a language. */
    title?: string
    /** Tabs in the bar instead of a title; the caller swaps `code`. */
    tabs?: { id: string; label: string }[]
    tab?: string
    onTab?: (id: string) => void
    copy?: boolean
    /** Inclusive 0-based line range drawn as the part that changed. */
    mark?: { from: number; to: number }
    /** Scroll inside this height (px) instead of growing. */
    height?: number
    /** Grow with the code up to this height (px), then scroll. */
    maxHeight?: number
    /** Lines starting with `$ ` get a dim prompt and are what Copy copies (a terminal transcript). */
    prompt?: boolean
    /** Long lines wrap on a phone instead of scrolling sideways. */
    wrap?: boolean
    /** What comes back, shown under the code in the same box. */
    after?: { label: string; code: string; language?: CodeLanguage }
}

/** The dark code box: a bar with a caption (or client tabs) and Copy; code that scrolls inside itself. */
export function CodeBox({
    code,
    language = "text",
    title,
    tabs,
    tab,
    onTab,
    copy = true,
    mark,
    height,
    maxHeight,
    prompt = false,
    wrap = false,
    after,
}: CodeBoxProps): React.ReactElement {
    const lines = code.replace(/\n$/, "").split("\n")
    const scroller = useRef<HTMLPreElement>(null)
    const markFrom = mark?.from
    useEffect(() => {
        const pre = scroller.current
        if (pre === null || height === undefined) return
        const line =
            markFrom !== undefined ? pre.querySelector<HTMLElement>(`[data-line="${markFrom}"]`) : null
        pre.scrollTop = line !== null ? Math.max(0, line.offsetTop - 56) : 0
    }, [code, markFrom, height])
    const copyText = prompt
        ? lines
              .filter((line) => line.startsWith("$ "))
              .map((line) => line.slice(2))
              .join("\n")
        : code.replace(/\n$/, "")
    return (
        <div className={cx(s.box, wrap && s.wrapLines)}>
            <div className={s.bar}>
                {tabs !== undefined ? (
                    <div className={s.tabs} role="tablist" aria-label="Client">
                        {tabs.map((entry) => (
                            <button
                                key={entry.id}
                                type="button"
                                role="tab"
                                aria-selected={entry.id === tab}
                                className={s.tab}
                                onClick={() => onTab?.(entry.id)}
                            >
                                {entry.label}
                            </button>
                        ))}
                    </div>
                ) : (
                    <span className={s.title}>{title ?? ""}</span>
                )}
                {copy && copyText !== "" ? <CopyButton text={copyText} /> : null}
            </div>
            <pre
                ref={scroller}
                className={s.pre}
                tabIndex={0}
                style={
                    height !== undefined
                        ? { height, position: "relative" }
                        : maxHeight !== undefined
                          ? { maxHeight }
                          : undefined
                }
            >
                {lines.map((line, index) => {
                    const marked = mark !== undefined && index >= mark.from && index <= mark.to
                    const className = cx(s.line, marked && s.lineMark)
                    if (prompt) {
                        return (
                            <span key={index} data-line={index} className={className}>
                                {line.startsWith("$ ") ? (
                                    <>
                                        <span className={s.prompt} aria-hidden="true">
                                            ${" "}
                                        </span>
                                        {tokenize(line.slice(2), "bash")}
                                    </>
                                ) : line.startsWith("#") ? (
                                    <span className={s.token.comment}>{line}</span>
                                ) : line.startsWith("✔") || line.startsWith("ok ") ? (
                                    <span className={s.token.ok}>{line}</span>
                                ) : (
                                    <span className={s.token.dim}>{line}</span>
                                )}
                            </span>
                        )
                    }
                    return (
                        <span key={index} data-line={index} className={className}>
                            {tokenize(line, language)}
                        </span>
                    )
                })}
            </pre>
            {after !== undefined ? (
                <>
                    <div className={s.after}>{after.label}</div>
                    <pre className={s.pre} tabIndex={0}>
                        {after.code
                            .replace(/\n$/, "")
                            .split("\n")
                            .map((line, index) => (
                                <span key={index} className={s.line}>
                                    {tokenize(line, after.language ?? "json")}
                                </span>
                            ))}
                    </pre>
                </>
            ) : null}
        </div>
    )
}

// One call, three ways: the command-line tool, the TypeScript SDK and curl.
// The choice is kept for the whole site (and across visits), so choosing once switches every sample.

export type SampleKind = "cli" | "ts" | "curl"
export interface Sample {
    cli?: string
    ts?: string
    curl?: string
}

const SAMPLE_KINDS: { id: SampleKind; label: string; language: CodeLanguage }[] = [
    { id: "cli", label: "CLI", language: "bash" },
    { id: "ts", label: "TypeScript", language: "ts" },
    { id: "curl", label: "curl", language: "bash" },
]
const SAMPLE_KEY = "console-kit.sample"
let sampleKind: SampleKind = "cli"
try {
    const stored = typeof window !== "undefined" ? window.localStorage.getItem(SAMPLE_KEY) : null
    if (stored === "cli" || stored === "ts" || stored === "curl") sampleKind = stored
} catch {
    // Storage is unavailable: the first tab it is.
}
const sampleListeners = new Set<() => void>()

function chooseSampleKind(next: SampleKind): void {
    sampleKind = next
    try {
        window.localStorage.setItem(SAMPLE_KEY, next)
    } catch {
        // The choice still holds for this page.
    }
    sampleListeners.forEach((listener) => listener())
}

/** A call with CLI, TypeScript and curl tabs (those it has), in that order; what comes back under it. */
export function Samples({
    sample,
    marks,
    after,
    height,
    maxHeight,
    wrap = true,
}: {
    sample: Sample
    marks?: Partial<Record<SampleKind, { from: number; to: number }>>
    after?: CodeBoxProps["after"]
    height?: number
    maxHeight?: number
    wrap?: boolean
}): React.ReactElement {
    const chosen = useSyncExternalStore(
        (listener) => {
            sampleListeners.add(listener)
            return () => sampleListeners.delete(listener)
        },
        () => sampleKind,
        () => "cli" as SampleKind,
    )
    const kinds = SAMPLE_KINDS.filter((kind) => sample[kind.id] !== undefined)
    const current = kinds.find((kind) => kind.id === chosen) ?? kinds[0]
    return (
        <CodeBox
            code={sample[current.id] ?? ""}
            language={current.language}
            tabs={kinds.map((kind) => ({ id: kind.id, label: kind.label }))}
            tab={current.id}
            onTab={(id) => chooseSampleKind(id as SampleKind)}
            mark={marks?.[current.id]}
            after={after}
            height={height}
            maxHeight={maxHeight}
            wrap={wrap}
        />
    )
}

/** The one thing to copy and hand to an agent. `lead` makes it the page's primary action, on the dark ground. */
export function PromptCard({
    text,
    label = "Copy this to your agent",
    lead = false,
    note,
}: {
    text: string
    label?: string
    lead?: boolean
    note?: React.ReactNode
}): React.ReactElement {
    return (
        <div>
            <div className={cx(s.card, lead && s.cardLead)}>
                <div className={s.cardHead}>
                    <span className={s.cardLabel}>{label}</span>
                    <CopyButton text={text} label="Copy prompt" light={!lead} />
                </div>
                <p className={s.cardText}>{text}</p>
            </div>
            {note !== undefined ? <p className={s.note}>{note}</p> : null}
        </div>
    )
}

/** A call to copy on a light card, labelled with what it is for: empty states and a console's first screen. */
export function CallCard({ label, text }: { label: string; text: string }): React.ReactElement {
    return (
        <div className={cx(s.card, s.callCard)}>
            <div className={s.cardHead}>
                <span className={s.cardLabel}>{label}</span>
                <CopyButton text={text} light />
            </div>
            <pre className={s.callText}>{text}</pre>
        </div>
    )
}

/** A short command inside text or a card, on the dark ground. */
export function Command({ children }: { children: string }): React.ReactElement {
    return <code className={s.cmd}>{children}</code>
}

/**
 * A secret on one line, cut in the middle and hidden until revealed; Copy
 * copies it without showing it (`value` may be a function that fetches it).
 */
export function SecretField({
    label,
    preview,
    value,
}: {
    label: string
    /** What shows while hidden: the prefix and the last characters, e.g. `sk_test_…9JD4`. */
    preview: string
    value: string | (() => Promise<string>)
}): React.ReactElement {
    const [shown, setShown] = useState<string>()
    const [copied, setCopied] = useState(false)
    const read = (): Promise<string> => (typeof value === "string" ? Promise.resolve(value) : value())
    return (
        <div className={s.secret} role="group" aria-label={label}>
            <span className={s.secretValue}>{shown ?? preview}</span>
            <button
                type="button"
                className={s.iconButton}
                aria-label={shown === undefined ? `Reveal ${label}` : `Hide ${label}`}
                aria-pressed={shown !== undefined}
                onClick={() => {
                    if (shown !== undefined) setShown(undefined)
                    else void read().then(setShown)
                }}
            >
                <Icon name="eye" />
            </button>
            <button
                type="button"
                className={cx(s.iconButton, copied && s.iconButtonDone)}
                aria-label={`Copy ${label}`}
                onClick={() =>
                    void read()
                        .then(writeClipboard)
                        .then((ok) => {
                            if (!ok) return
                            setCopied(true)
                            window.setTimeout(() => setCopied(false), 2000)
                        })
                }
            >
                <Icon name={copied ? "check" : "copy"} />
            </button>
            <span className={srOnly} aria-live="polite">
                {copied ? "Copied" : ""}
            </span>
        </div>
    )
}
