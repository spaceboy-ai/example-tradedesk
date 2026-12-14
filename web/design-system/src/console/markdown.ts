/**
 * A small markdown parser for the docs viewer: headings with GitHub-style
 * anchor ids, paragraphs, fenced code, inline code, links, emphasis, ordered
 * and unordered lists (nested), tables, blockquotes and rules. It parses to
 * a tree; MarkdownView (Docs.tsx) renders the tree. No HTML passthrough.
 */

export type Inline =
    | { kind: "text"; text: string }
    | { kind: "code"; text: string }
    | { kind: "link"; href: string; children: Inline[] }
    | { kind: "strong"; children: Inline[] }
    | { kind: "em"; children: Inline[] }
    | { kind: "break" }

export type Block =
    | { kind: "heading"; level: number; id: string; children: Inline[] }
    | { kind: "paragraph"; children: Inline[] }
    | { kind: "code"; language: string; text: string }
    | { kind: "list"; ordered: boolean; start: number; items: Block[][] }
    | {
          kind: "table"
          head: Inline[][]
          align: ("left" | "right" | "center" | undefined)[]
          rows: Inline[][][]
      }
    | { kind: "quote"; children: Block[] }
    | { kind: "rule" }

const INLINE =
    /(`+)([\s\S]+?)\1|\[((?:[^\]\\]|\\.)+)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|(?<![\w*])\*(?!\s)([^*]+?)(?<!\s)\*(?![\w*])|(?<![\w_])_(?!\s)([^_]+?)(?<!\s)_(?![\w_])|<(https?:\/\/[^>\s]+)>| {2,}\n|\\\n/g

function unescape(text: string): string {
    return text.replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, "$1")
}

export function parseInline(source: string): Inline[] {
    const result: Inline[] = []
    let cursor = 0
    const pushText = (text: string): void => {
        if (text !== "") {
            result.push({ kind: "text", text: unescape(text) })
        }
    }
    for (const match of source.matchAll(INLINE)) {
        const start = match.index
        // A backslash before the match escapes it: leave it as text.
        if (start > 0 && source[start - 1] === "\\" && !match[0].endsWith("\n")) {
            continue
        }
        if (start < cursor) {
            continue
        }
        pushText(source.slice(cursor, start))
        cursor = start + match[0].length
        if (match[1] !== undefined) {
            result.push({ kind: "code", text: match[2].replace(/^ (.+) $/, "$1") })
        } else if (match[3] !== undefined) {
            result.push({ kind: "link", href: match[4], children: parseInline(match[3]) })
        } else if (match[5] !== undefined || match[6] !== undefined) {
            result.push({ kind: "strong", children: parseInline(match[5] ?? match[6]) })
        } else if (match[7] !== undefined || match[8] !== undefined) {
            result.push({ kind: "em", children: parseInline(match[7] ?? match[8]) })
        } else if (match[9] !== undefined) {
            result.push({ kind: "link", href: match[9], children: [{ kind: "text", text: match[9] }] })
        } else {
            result.push({ kind: "break" })
        }
    }
    pushText(source.slice(cursor))
    return result
}

export function inlineText(nodes: Inline[]): string {
    return nodes
        .map((node) =>
            node.kind === "text" || node.kind === "code"
                ? node.text
                : node.kind === "break"
                  ? " "
                  : inlineText(node.children),
        )
        .join("")
}

/** GitHub's heading anchor: lowercase, punctuation dropped, spaces to hyphens. */
export function slugify(text: string): string {
    return text
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
        .replace(/\s/g, "-")
}

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/
const LIST_ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])(\s+|$)(.*)$/
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/

function splitRow(line: string): string[] {
    const cells: string[] = []
    let current = ""
    let inCode = false
    const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "")
    for (let index = 0; index < trimmed.length; index += 1) {
        const char = trimmed[index]
        if (char === "\\" && trimmed[index + 1] === "|") {
            current += "|"
            index += 1
        } else if (char === "`") {
            inCode = !inCode
            current += char
        } else if (char === "|" && !inCode) {
            cells.push(current.trim())
            current = ""
        } else {
            current += char
        }
    }
    cells.push(current.trim())
    return cells
}

function startsBlock(line: string): boolean {
    return (
        FENCE.test(line) ||
        HEADING.test(line) ||
        RULE.test(line) ||
        /^ {0,3}>/.test(line) ||
        LIST_ITEM.test(line)
    )
}

function parseBlocks(lines: string[], slugs: Map<string, number>): Block[] {
    const blocks: Block[] = []
    let index = 0
    while (index < lines.length) {
        const line = lines[index]
        if (line.trim() === "") {
            index += 1
            continue
        }
        const fence = FENCE.exec(line)
        if (fence !== null) {
            const marker = fence[1]
            const indent = line.length - line.trimStart().length
            const body: string[] = []
            index += 1
            while (
                index < lines.length &&
                !new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`).test(lines[index])
            ) {
                body.push(
                    lines[index].slice(
                        Math.min(indent, lines[index].length - lines[index].trimStart().length),
                    ),
                )
                index += 1
            }
            index += 1
            blocks.push({ kind: "code", language: fence[2].toLowerCase(), text: body.join("\n") })
            continue
        }
        const heading = HEADING.exec(line)
        if (heading !== null) {
            const children = parseInline(heading[2])
            const base = slugify(inlineText(children))
            const seen = slugs.get(base) ?? 0
            slugs.set(base, seen + 1)
            blocks.push({
                kind: "heading",
                level: heading[1].length,
                id: seen === 0 ? base : `${base}-${seen}`,
                children,
            })
            index += 1
            continue
        }
        if (RULE.test(line)) {
            blocks.push({ kind: "rule" })
            index += 1
            continue
        }
        if (/^ {0,3}>/.test(line)) {
            const body: string[] = []
            while (
                index < lines.length &&
                (/^ {0,3}>/.test(lines[index]) || (lines[index].trim() !== "" && !startsBlock(lines[index])))
            ) {
                body.push(lines[index].replace(/^ {0,3}> ?/, ""))
                index += 1
            }
            blocks.push({ kind: "quote", children: parseBlocks(body, slugs) })
            continue
        }
        if (
            line.includes("|") &&
            index + 1 < lines.length &&
            TABLE_RULE.test(lines[index + 1]) &&
            lines[index + 1].includes("-")
        ) {
            const head = splitRow(line).map(parseInline)
            const align = splitRow(lines[index + 1]).map((cell) =>
                cell.startsWith(":") && cell.endsWith(":")
                    ? ("center" as const)
                    : cell.endsWith(":")
                      ? ("right" as const)
                      : cell.startsWith(":")
                        ? ("left" as const)
                        : undefined,
            )
            const rows: Inline[][][] = []
            index += 2
            while (index < lines.length && lines[index].trim() !== "" && lines[index].includes("|")) {
                const cells = splitRow(lines[index])
                rows.push(head.map((_cell, column) => parseInline(cells[column] ?? "")))
                index += 1
            }
            blocks.push({ kind: "table", head, align, rows })
            continue
        }
        const first = LIST_ITEM.exec(line)
        if (first !== null) {
            const ordered = /\d/.test(first[2])
            const items: Block[][] = []
            const start = ordered ? Number.parseInt(first[2], 10) : 1
            while (index < lines.length) {
                const item = LIST_ITEM.exec(lines[index])
                if (item === null || /\d/.test(item[2]) !== ordered) {
                    break
                }
                const contentIndent =
                    item[1].length + item[2].length + Math.min(Math.max(item[3].length, 1), 4)
                const body: string[] = [item[4]]
                index += 1
                while (index < lines.length) {
                    const next = lines[index]
                    if (next.trim() === "") {
                        // A blank line stays in the item only when indented content follows.
                        let ahead = index + 1
                        while (ahead < lines.length && lines[ahead].trim() === "") ahead += 1
                        if (
                            ahead < lines.length &&
                            lines[ahead].length - lines[ahead].trimStart().length >= contentIndent
                        ) {
                            body.push("")
                            index += 1
                            continue
                        }
                        break
                    }
                    const indent = next.length - next.trimStart().length
                    if (indent >= contentIndent) {
                        body.push(next.slice(contentIndent))
                    } else if (indent >= 2 && LIST_ITEM.test(next.trimStart()) && indent > item[1].length) {
                        body.push(next.slice(Math.min(indent, contentIndent)))
                    } else if (!startsBlock(next) && body[body.length - 1] !== "") {
                        body.push(next.trimStart())
                    } else {
                        break
                    }
                    index += 1
                }
                items.push(parseBlocks(body, slugs))
                // Blank lines between items of the same list.
                let ahead = index
                while (ahead < lines.length && lines[ahead].trim() === "") ahead += 1
                const following = ahead < lines.length ? LIST_ITEM.exec(lines[ahead]) : null
                if (
                    following !== null &&
                    /\d/.test(following[2]) === ordered &&
                    following[1].length === item[1].length
                ) {
                    index = ahead
                }
            }
            blocks.push({ kind: "list", ordered, start, items })
            continue
        }
        const body: string[] = [line.trimStart()]
        index += 1
        while (index < lines.length && lines[index].trim() !== "" && !startsBlock(lines[index])) {
            if (lines[index].includes("|") && index + 1 < lines.length && TABLE_RULE.test(lines[index + 1])) {
                break
            }
            body.push(lines[index].trimStart())
            index += 1
        }
        blocks.push({ kind: "paragraph", children: parseInline(body.join("\n")) })
    }
    return blocks
}

export function parseMarkdown(source: string): Block[] {
    return parseBlocks(source.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"), new Map())
}
