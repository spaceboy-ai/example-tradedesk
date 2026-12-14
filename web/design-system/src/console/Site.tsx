import React, { useEffect, useRef, useState } from "react"
import { kicker as kickerClass, root } from "./consoleTheme.css"
import { ButtonLink, cx } from "./Controls"
import * as s from "./Site.styles.css"
import { useConsoleSurface } from "./surface"

export interface SiteLink {
    label: string
    href: string
}

/** The product's mark in its tile and its name; a link home. */
export function Brand({
    name,
    mark,
    href = "/",
    word = true,
}: {
    name: string
    /** The mark, filling a 28 px tile; the name's first letter when omitted. */
    mark?: React.ReactNode
    href?: string
    word?: boolean
}): React.ReactElement {
    return (
        <a className={s.brand} href={href} aria-label={`${name} home`}>
            <span className={s.brandTile} aria-hidden="true">
                {mark ?? name.charAt(0).toUpperCase()}
            </span>
            {word ? <span className={s.brandWord}>{name}</span> : null}
        </a>
    )
}

function useScrolled(): boolean {
    const [scrolled, setScrolled] = useState(false)
    useEffect(() => {
        const read = (): void => setScrolled(window.scrollY > 4)
        read()
        window.addEventListener("scroll", read, { passive: true })
        return () => window.removeEventListener("scroll", read)
    }, [])
    return scrolled
}

/**
 * The quiet site header: the mark at the left, three or four text links,
 * Sign in as text and one small primary action (Console when signed in). No
 * hairline until the page scrolls. On a phone the links fold behind Menu,
 * which opens a full-width list: it traps focus, closes on Escape, on a link
 * or on its button, and the page behind does not scroll.
 */
export function SiteHeader({
    name,
    mark,
    links,
    current,
    signIn,
    action,
}: {
    name: string
    mark?: React.ReactNode
    links: SiteLink[]
    /** The href of the page shown. */
    current?: string
    /** Text link (Sign in); omit when signed in. */
    signIn?: SiteLink
    /** The one small primary action (Start, or Console when signed in). */
    action?: SiteLink
}): React.ReactElement {
    const scrolled = useScrolled()
    const [open, setOpen] = useState(false)
    const header = useRef<HTMLElement>(null)
    const button = useRef<HTMLButtonElement>(null)
    useEffect(() => {
        if (!open) return
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key === "Escape") {
                setOpen(false)
                button.current?.focus()
                return
            }
            if (event.key !== "Tab" || header.current === null) return
            const stops = [...header.current.querySelectorAll<HTMLElement>("a[href], button")].filter(
                (element) => element.getClientRects().length > 0,
            )
            if (stops.length === 0) return
            const active = document.activeElement
            if (event.shiftKey && active === stops[0]) {
                event.preventDefault()
                stops[stops.length - 1].focus()
            } else if (!event.shiftKey && active === stops[stops.length - 1]) {
                event.preventDefault()
                stops[0].focus()
            }
        }
        document.addEventListener("keydown", onKeyDown)
        const overflow = document.body.style.overflow
        document.body.style.overflow = "hidden"
        return () => {
            document.removeEventListener("keydown", onKeyDown)
            document.body.style.overflow = overflow
        }
    }, [open])
    const anchors = (onClick?: () => void): React.ReactNode =>
        links.map((link) => (
            <a
                key={link.href}
                href={link.href}
                aria-current={current === link.href ? "page" : undefined}
                onClick={onClick}
            >
                {link.label}
            </a>
        ))
    return (
        <header ref={header} className={s.head} data-scrolled={scrolled || open ? "true" : undefined}>
            <div className={cx(s.wrap, s.headRow)}>
                <Brand name={name} mark={mark} />
                <nav className={s.headLinks} aria-label="Site">
                    {anchors()}
                </nav>
                <div className={s.headActions}>
                    {signIn !== undefined ? (
                        <a className={s.signIn} href={signIn.href}>
                            {signIn.label}
                        </a>
                    ) : null}
                    {action !== undefined ? (
                        <ButtonLink variant="primary" size="sm" href={action.href}>
                            {action.label}
                        </ButtonLink>
                    ) : null}
                    {links.length > 0 ? (
                        <button
                            ref={button}
                            type="button"
                            className={s.menuButton}
                            aria-expanded={open}
                            onClick={() => setOpen((value) => !value)}
                        >
                            {open ? "Close" : "Menu"}
                        </button>
                    ) : null}
                </div>
            </div>
            {open ? (
                <div className={s.menu} role="dialog" aria-modal="true" aria-label="Menu">
                    <nav className={cx(s.wrap, s.menuLinks)} aria-label="Menu">
                        {anchors(() => setOpen(false))}
                        {signIn !== undefined ? (
                            <a href={signIn.href} onClick={() => setOpen(false)}>
                                {signIn.label}
                            </a>
                        ) : null}
                    </nav>
                </div>
            ) : null}
        </header>
    )
}

/** The quiet site footer: the mark and the name, one row of links, one sentence. Nothing under it. */
export function SiteFooter({
    name,
    mark,
    links,
    note,
}: {
    name: string
    mark?: React.ReactNode
    links: SiteLink[]
    note?: React.ReactNode
}): React.ReactElement {
    return (
        <footer className={s.foot}>
            <div className={s.wrap}>
                <div className={s.footRow}>
                    <Brand name={name} mark={mark} />
                    <nav className={s.footLinks} aria-label="Footer">
                        {links.map((link) => (
                            <a key={link.href} href={link.href}>
                                {link.label}
                            </a>
                        ))}
                    </nav>
                </div>
                {note !== undefined ? <p className={s.footNote}>{note}</p> : null}
            </div>
        </footer>
    )
}

/** A public page in the site's frame: skip link, header, the page, footer. */
export function SitePage({
    header,
    footer,
    children,
}: {
    header: React.ReactNode
    footer: React.ReactNode
    children: React.ReactNode
}): React.ReactElement {
    const surface = useConsoleSurface()
    return (
        <div className={cx(root, s.page)} {...surface}>
            <a className={s.skip} href="#main">
                Skip to content
            </a>
            {header}
            <main id="main" className={s.main}>
                {children}
            </main>
            {footer}
        </div>
    )
}

/** A section of a public page on the 1200 px grid: kicker, heading, one line, the content; `band` alternates the ground. */
export function Section({
    id,
    band = false,
    tight = false,
    kicker,
    title,
    sub,
    children,
}: {
    id?: string
    band?: boolean
    tight?: boolean
    kicker?: string
    title?: React.ReactNode
    sub?: React.ReactNode
    children?: React.ReactNode
}): React.ReactElement {
    return (
        <section id={id} className={cx(s.section, band && s.sectionBand, tight && s.sectionTight)}>
            <div className={s.wrap}>
                {kicker !== undefined ? <p className={kickerClass}>{kicker}</p> : null}
                {title !== undefined ? <h2 className={s.h2}>{title}</h2> : null}
                {sub !== undefined ? <p className={s.sub}>{sub}</p> : null}
                {children}
            </div>
        </section>
    )
}
