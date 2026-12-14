import React, { createContext, useContext, useEffect, useMemo, useState } from "react"
import { CodeBox, Samples, type CodeLanguage, type Sample, type SampleKind } from "./Code"
import { kicker as kickerClass, label as labelClass, root } from "./consoleTheme.css"
import { cx } from "./Controls"
import * as s from "./Docs.styles.css"
import { parseMarkdown, type Block, type Inline } from "./markdown"
import { Brand } from "./Site"
import { useConsoleSurface } from "./surface"

export { parseMarkdown, type Block, type Inline }

const LANGUAGES: Record<string, CodeLanguage> = {
    json: "json",
    jsonc: "json",
    html: "html",
    xml: "html",
    css: "css",
    bash: "bash",
    sh: "bash",
    shell: "bash",
    curl: "bash",
    console: "bash",
    http: "http",
    ts: "ts",
    typescript: "ts",
    js: "ts",
    javascript: "ts",
}

type CodeBlock = Extract<Block, { kind: "code" }>

function sampleKind(block: CodeBlock): SampleKind | undefined {
    const language = LANGUAGES[block.language]
    if (language === "ts") return "ts"
    if (language === "bash") return /(^|\s)curl\s/.test(block.text) ? "curl" : "cli"
    return undefined
}

type Piece =
    | { kind: "block"; block: Block }
    | { kind: "samples"; sample: Sample }
    | { kind: "call"; call: CodeBlock; answer: CodeBlock }

function isAnswer(block: Block | undefined): block is CodeBlock {
    return block?.kind === "code" && ["json", "jsonc", "text", ""].includes(block.language)
}

/**
 * Consecutive fenced blocks for different clients (the command-line tool,
 * TypeScript, curl) are one sample with tabs; the markdown stays three plain
 * blocks for an agent. With `answers`, a command and the JSON right after it
 * are one box: the call, and under it what came back.
 */
function groupSamples(blocks: Block[], answers: boolean): Piece[] {
    const pieces: Piece[] = []
    let index = 0
    while (index < blocks.length) {
        const sample: Sample = {}
        let end = index
        while (end < blocks.length) {
            const block = blocks[end]
            const kind = block.kind === "code" ? sampleKind(block) : undefined
            if (block.kind !== "code" || kind === undefined || sample[kind] !== undefined) break
            sample[kind] = block.text
            end += 1
        }
        const first = blocks[index]
        if (end - index >= 2) {
            pieces.push({ kind: "samples", sample })
            index = end
        } else if (
            answers &&
            first.kind === "code" &&
            sampleKind(first) === "cli" &&
            isAnswer(blocks[index + 1])
        ) {
            pieces.push({ kind: "call", call: first, answer: blocks[index + 1] as CodeBlock })
            index += 2
        } else {
            pieces.push({ kind: "block", block: first })
            index += 1
        }
    }
    return pieces
}

/** A link to another page's markdown (`./quickstart.md`) opens that page in the viewer. */
export function docsViewerHref(href: string, base = "/docs"): string {
    const match = /^(?:https?:\/\/[^/]+\/docs\/|\.\/|\/docs\/)?([a-z0-9-]+)\.md(#.*)?$/i.exec(href)
    return match !== null ? `${base}/${match[1]}${match[2] ?? ""}` : href
}

const DocsLinks = createContext<(href: string) => string>((href) => docsViewerHref(href))

function plainText(nodes: Inline[]): string {
    return nodes
        .map((node) =>
            node.kind === "text" || node.kind === "code"
                ? node.text
                : node.kind === "break"
                  ? " "
                  : plainText(node.children),
        )
        .join("")
}

function InlineView({ nodes }: { nodes: Inline[] }): React.ReactElement {
    const hrefOf = useContext(DocsLinks)
    return (
        <>
            {nodes.map((node, index) => {
                switch (node.kind) {
                    case "text":
                        return <React.Fragment key={index}>{node.text}</React.Fragment>
                    case "code":
                        return <code key={index}>{node.text}</code>
                    case "link":
                        return (
                            <a
                                key={index}
                                href={hrefOf(node.href)}
                                {...(/^https?:/.test(node.href) ? { rel: "noreferrer" } : {})}
                            >
                                <InlineView nodes={node.children} />
                            </a>
                        )
                    case "strong":
                        return (
                            <strong key={index}>
                                <InlineView nodes={node.children} />
                            </strong>
                        )
                    case "em":
                        return (
                            <em key={index}>
                                <InlineView nodes={node.children} />
                            </em>
                        )
                    case "break":
                        return <br key={index} />
                }
            })}
        </>
    )
}

/** Renders parsed markdown in the docs' article style; calls get the CLI/TypeScript/curl box. */
export function MarkdownView({
    blocks,
    answers = false,
}: {
    blocks: Block[]
    answers?: boolean
}): React.ReactElement {
    return (
        <>
            {groupSamples(blocks, answers).map((piece, index) => {
                if (piece.kind === "samples") return <Samples key={index} sample={piece.sample} />
                if (piece.kind === "call") {
                    return (
                        <CodeBox
                            key={index}
                            code={piece.call.text}
                            language="bash"
                            title={piece.call.language}
                            after={{
                                label: "Answer",
                                code: piece.answer.text,
                                language: LANGUAGES[piece.answer.language] ?? "text",
                            }}
                        />
                    )
                }
                const block = piece.block
                switch (block.kind) {
                    case "heading": {
                        const Tag = `h${Math.min(block.level, 4)}` as "h1" | "h2" | "h3" | "h4"
                        return (
                            <Tag key={index} id={block.id}>
                                {block.level === 2 || block.level === 3 ? (
                                    <a
                                        className={s.anchor}
                                        href={`#${block.id}`}
                                        aria-label="Link to this section"
                                    >
                                        #
                                    </a>
                                ) : null}
                                <InlineView nodes={block.children} />
                            </Tag>
                        )
                    }
                    case "paragraph":
                        return (
                            <p key={index}>
                                <InlineView nodes={block.children} />
                            </p>
                        )
                    case "code":
                        return (
                            <CodeBox
                                key={index}
                                code={block.text}
                                language={LANGUAGES[block.language] ?? "text"}
                                title={block.language !== "" ? block.language : undefined}
                            />
                        )
                    case "list": {
                        const items = block.items.map((item, itemIndex) => (
                            <li key={itemIndex}>
                                {item.length === 1 && item[0].kind === "paragraph" ? (
                                    <InlineView nodes={item[0].children} />
                                ) : (
                                    <MarkdownView blocks={item} answers={answers} />
                                )}
                            </li>
                        ))
                        return block.ordered ? (
                            <ol key={index} start={block.start}>
                                {items}
                            </ol>
                        ) : (
                            <ul key={index}>{items}</ul>
                        )
                    }
                    case "table":
                        return (
                            <div key={index} className={s.table}>
                                <table>
                                    <thead>
                                        <tr>
                                            {block.head.map((cell, column) => (
                                                <th key={column} align={block.align[column]}>
                                                    <InlineView nodes={cell} />
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {block.rows.map((row, rowIndex) => (
                                            <tr key={rowIndex}>
                                                {row.map((cell, column) => (
                                                    <td
                                                        key={column}
                                                        align={block.align[column]}
                                                        data-label={plainText(block.head[column] ?? [])}
                                                    >
                                                        <InlineView nodes={cell} />
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )
                    case "quote":
                        return (
                            <blockquote key={index}>
                                <MarkdownView blocks={block.children} answers={answers} />
                            </blockquote>
                        )
                    case "rule":
                        return <hr key={index} />
                }
            })}
        </>
    )
}

export interface TocEntry {
    id: string
    text: string
}

/** "On this page": the article's sections; the one in view is marked with the accent. */
export function Toc({ entries }: { entries: TocEntry[] }): React.ReactElement | null {
    const [current, setCurrent] = useState<string | undefined>(entries[0]?.id)
    useEffect(() => {
        const onScroll = (): void => {
            let here = entries[0]?.id
            for (const entry of entries) {
                const element = document.getElementById(entry.id)
                if (element !== null && element.getBoundingClientRect().top < 140) here = entry.id
            }
            setCurrent(here)
        }
        onScroll()
        window.addEventListener("scroll", onScroll, { passive: true })
        return () => window.removeEventListener("scroll", onScroll)
    }, [entries])
    if (entries.length < 2) return null
    return (
        <nav className={s.toc} aria-label="On this page">
            <div className={labelClass} style={{ marginBottom: 6 }}>
                On this page
            </div>
            {entries.map((entry) => (
                <a
                    key={entry.id}
                    href={`#${entry.id}`}
                    aria-current={entry.id === current ? "true" : undefined}
                >
                    {entry.text}
                </a>
            ))}
        </nav>
    )
}

/** The level-two headings of parsed markdown, for Toc. */
export function tocOf(blocks: Block[]): TocEntry[] {
    return blocks.flatMap((block) =>
        block.kind === "heading" && block.level === 2
            ? [{ id: block.id, text: plainText(block.children) }]
            : [],
    )
}

export interface DocsPagerLink {
    title: string
    href: string
}

/**
 * One page of the docs: the kicker, the article (markdown, or your own
 * nodes), previous and next, a line under them, and "On this page".
 */
export function DocsArticle({
    kicker,
    markdown,
    children,
    toc,
    previous,
    next,
    source,
    answers = false,
    links,
}: {
    kicker?: string
    /** The page as markdown; or pass `children` (and `toc`). */
    markdown?: string
    children?: React.ReactNode
    toc?: TocEntry[]
    previous?: DocsPagerLink
    next?: DocsPagerLink
    /** A line at the foot (where the page's markdown is). */
    source?: React.ReactNode
    answers?: boolean
    /** Where a link in the page leads. */
    links?: (href: string) => string
}): React.ReactElement {
    const blocks = useMemo(() => (markdown !== undefined ? parseMarkdown(markdown) : []), [markdown])
    const entries = useMemo(() => toc ?? tocOf(blocks), [toc, blocks])
    return (
        <DocsLinks.Provider value={links ?? ((href) => docsViewerHref(href))}>
            <div className={s.mainColumn}>
                {kicker !== undefined ? <p className={kickerClass}>{kicker}</p> : null}
                <article className={s.article}>
                    {markdown !== undefined ? <MarkdownView blocks={blocks} answers={answers} /> : children}
                </article>
                {previous !== undefined || next !== undefined ? (
                    <div className={s.pager}>
                        {previous !== undefined ? (
                            <a href={previous.href}>
                                <span className={labelClass}>Previous</span>
                                <strong>{previous.title}</strong>
                            </a>
                        ) : null}
                        {next !== undefined ? (
                            <a href={next.href} className={s.pagerNext}>
                                <span className={labelClass}>Next</span>
                                <strong>{next.title}</strong>
                            </a>
                        ) : null}
                    </div>
                ) : null}
                {source !== undefined ? <p className={s.source}>{source}</p> : null}
            </div>
            <Toc entries={entries} />
        </DocsLinks.Provider>
    )
}

export interface DocsSection {
    label: string
    links: { key: string; title: string; href: string }[]
}

export interface DocsFound {
    title: string
    href: string
    note?: string
}

/**
 * The docs frame: a 60 px header (the mark, a DOCS tag, a few shortcuts, the
 * actions), the sections fixed on the left on the rail's ground, and the page.
 * With `find`, the sidebar starts with a filter whose results replace the
 * sections while there is a query. Under 900 px the sections open from Menu.
 */
export function DocsLayout({
    name,
    mark,
    home = "/docs",
    sections,
    current,
    headerLinks = [],
    actions,
    find,
    findLabel = "Filter pages",
    children,
}: {
    name: string
    mark?: React.ReactNode
    home?: string
    sections: DocsSection[]
    /** The key of the page shown; none is the docs home. */
    current?: string
    headerLinks?: { label: string; href: string }[]
    actions?: React.ReactNode
    find?: (query: string) => DocsFound[]
    findLabel?: string
    children: React.ReactNode
}): React.ReactElement {
    const [menuOpen, setMenuOpen] = useState(false)
    const [query, setQuery] = useState("")
    const surface = useConsoleSurface()
    useEffect(() => {
        setMenuOpen(false)
        setQuery("")
    }, [current])
    const found = useMemo(
        () => (find !== undefined && query.trim() !== "" ? find(query.trim()) : undefined),
        [find, query],
    )
    return (
        <div className={cx(root, s.frame)} {...surface}>
            <header className={s.head}>
                <Brand name={name} mark={mark} />
                <a className={s.tag} href={home}>
                    Docs
                </a>
                <nav className={s.headLinks} aria-label="Docs shortcuts">
                    {headerLinks.map((link) => (
                        <a key={link.href} href={link.href}>
                            {link.label}
                        </a>
                    ))}
                </nav>
                <button
                    type="button"
                    className={s.menuButton}
                    aria-expanded={menuOpen}
                    onClick={() => setMenuOpen((value) => !value)}
                >
                    {menuOpen ? "Close" : "Menu"}
                </button>
                {actions !== undefined ? <div className={s.headActions}>{actions}</div> : null}
            </header>
            <div className={s.body}>
                <nav className={cx(s.side, menuOpen && s.sideOpen)} aria-label="Docs">
                    {find !== undefined ? (
                        <input
                            className={s.find}
                            type="search"
                            value={query}
                            placeholder={findLabel}
                            aria-label={findLabel}
                            onChange={(event) => setQuery(event.target.value)}
                        />
                    ) : null}
                    {found !== undefined ? (
                        <div className={s.sideSection} aria-live="polite">
                            <div className={s.sideLabel}>
                                {found.length === 0 ? "Nothing found" : "Found"}
                            </div>
                            {found.map((entry) => (
                                <a key={entry.href} className={cx(s.sideLink, s.found)} href={entry.href}>
                                    {entry.title}
                                    {entry.note !== undefined ? <span>{entry.note}</span> : null}
                                </a>
                            ))}
                        </div>
                    ) : (
                        <>
                            <div className={s.sideSection}>
                                <a
                                    className={s.sideLink}
                                    href={home}
                                    aria-current={current === undefined ? "page" : undefined}
                                >
                                    Overview
                                </a>
                            </div>
                            {sections.map((section) => (
                                <div key={section.label} className={s.sideSection}>
                                    <div className={s.sideLabel}>{section.label}</div>
                                    {section.links.map((link) => (
                                        <a
                                            key={link.key}
                                            className={s.sideLink}
                                            href={link.href}
                                            aria-current={link.key === current ? "page" : undefined}
                                        >
                                            {link.title}
                                        </a>
                                    ))}
                                </div>
                            ))}
                        </>
                    )}
                </nav>
                <main className={s.content} id="main">
                    {children}
                </main>
            </div>
        </div>
    )
}
