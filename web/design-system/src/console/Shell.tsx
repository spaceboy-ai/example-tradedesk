import React, { Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import { createPortal } from "react-dom"
import type { AppShellNavItem, AppShellNavSection, AppShellProps } from "../components/AppShell"
import { useOptionalUiTheme } from "../theme/UiThemeProvider"
import { root } from "./consoleTheme.css"
import { cx } from "./Controls"
import { Icon, NavIcon } from "./icons"
import { Loading, Page } from "./Page"
import * as s from "./Shell.styles.css"
import { useConsoleSurface } from "./surface"

/* ------------------------------------------------- what pages publish */

export interface ConsoleOrganisation {
    id: string
    name: string
    /** Your role in it, beside the name ("Owner"). */
    role?: string
    /** A small tag beside the name, shown instead of the role (the environment: "Test"). */
    tag?: string
    /** With more than one, the row is a picker. */
    options?: { id: string; name: string }[]
    onSelect?: (id: string) => void
}

export interface ConsoleCrumb {
    label: string
    href?: string
    onClick?: () => void
}

interface Published {
    organisation?: ConsoleOrganisation
    crumbs?: ConsoleCrumb[]
}

let published: Published = {}
const listeners = new Set<() => void>()
function publish(next: Published): void {
    published = next
    listeners.forEach((listener) => listener())
}
function usePublished(): Published {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener)
            return () => listeners.delete(listener)
        },
        () => published,
        () => published,
    )
}

/** Shows the organisation in view at the top of the rail while the caller is mounted (its place is kept while it loads). */
export function usePublishOrganisation(organisation: ConsoleOrganisation | undefined): void {
    const key =
        organisation === undefined
            ? ""
            : `${organisation.id}|${organisation.name}|${organisation.role ?? ""}|${organisation.tag ?? ""}|${organisation.options?.length ?? 0}`
    const latest = useRef(organisation)
    latest.current = organisation
    useEffect(() => {
        publish({ ...published, organisation: latest.current })
        return () => publish({ ...published, organisation: undefined })
    }, [key])
}

/** Adds the page's own steps to the bar's trail (a record: "Shipments / SHP-1042") while the caller is mounted. */
export function usePublishCrumbs(crumbs: ConsoleCrumb[] | undefined): void {
    const key = crumbs?.map((crumb) => `${crumb.label}>${crumb.href ?? ""}`).join("|") ?? ""
    const latest = useRef(crumbs)
    latest.current = crumbs
    useEffect(() => {
        publish({ ...published, crumbs: latest.current })
        return () => publish({ ...published, crumbs: undefined })
    }, [key])
}

/* ---------------------------------------------------------- the shell */

export interface ConsoleShellProps extends Omit<AppShellProps, "layout"> {
    /** The organisation in view (or publish it from a page with usePublishOrganisation). */
    organisation?: ConsoleOrganisation
    /** Ids of rows a route lights without a row of its own: `{ "/shipments/new": "/shipments" }`. */
    aliases?: Record<string, string>
    /** Shown in the account menu under the person's name, before Sign out. */
    support?: { label: string; href: string }
    /** While a section's code loads, the page area shows this (the rail and bar stay). */
    pageFallback?: React.ReactNode
    /**
     * The rail's brand, in place of the mark tile and the wordmark (a logo
     * lockup). It stays the fold control; the folded rail is 64 px wide, so
     * keep the mark at the left. Hook: `data-console="rail-brand"`.
     */
    brand?: React.ReactNode
    /** Added to the shell's root (`data-console="shell"`). */
    className?: string
    /** Added to the top bar (`data-console="top-bar"`). */
    topBarClassName?: string
}

function flatten(items: AppShellNavItem[]): AppShellNavItem[] {
    return items.flatMap((item) => [item, ...flatten(item.children ?? [])])
}

function initials(label: string): string {
    const parts = label
        .trim()
        .split(/[\s@._-]+/)
        .filter(Boolean)
    if (parts.length === 0) return "?"
    return (parts.length === 1 ? parts[0].slice(0, 2) : `${parts[0][0]}${parts[1][0]}`).toUpperCase()
}

function isExternal(id: string): boolean {
    return /^https?:\/\//.test(id) || /\.(txt|md|json)$/.test(id)
}

/** A folded row's name, beside the rail, on hover and on keyboard focus. */
function useTip(enabled: boolean) {
    const [shown, setShown] = useState<{ label: string; top: number }>()
    const surface = useConsoleSurface()
    useEffect(() => {
        if (!enabled) setShown(undefined)
    }, [enabled])
    const show = (label: string, element: HTMLElement): void => {
        if (!enabled) return
        const rect = element.getBoundingClientRect()
        setShown({ label, top: rect.top + rect.height / 2 })
    }
    return {
        tip:
            shown !== undefined
                ? createPortal(
                      <div className={root} {...surface}>
                          <div className={s.tip} style={{ top: shown.top }} role="tooltip">
                              {shown.label}
                          </div>
                      </div>,
                      document.body,
                  )
                : null,
        bind: (label: string) => ({
            onMouseEnter: (event: React.MouseEvent<HTMLElement>) => show(label, event.currentTarget),
            onMouseLeave: () => setShown(undefined),
            onFocus: (event: React.FocusEvent<HTMLElement>) => show(label, event.currentTarget),
            onBlur: () => setShown(undefined),
        }),
    }
}

function AccountMenu({
    profile,
    support,
    hidden,
}: {
    profile: NonNullable<AppShellProps["profile"]>
    support?: { label: string; href: string }
    /** Menu entries the navigation already has: each destination appears once. */
    hidden: Set<string>
}): React.ReactElement {
    const [open, setOpen] = useState(false)
    const [place, setPlace] = useState<{ left: number; bottom: number }>()
    const button = useRef<HTMLButtonElement>(null)
    const menu = useRef<HTMLDivElement>(null)
    const theme = useOptionalUiTheme()
    const surface = useConsoleSurface()
    useLayoutEffect(() => {
        if (!open) return
        const position = (): void => {
            const rect = button.current?.getBoundingClientRect()
            if (rect !== undefined) {
                setPlace({
                    left: Math.max(8, Math.min(rect.left, window.innerWidth - 248)),
                    bottom: window.innerHeight - rect.top + 6,
                })
            }
        }
        position()
        window.addEventListener("resize", position)
        return () => window.removeEventListener("resize", position)
    }, [open])
    useEffect(() => {
        if (!open) return
        menu.current?.querySelector<HTMLElement>("button, a")?.focus()
        const close = (event: MouseEvent | KeyboardEvent): void => {
            if (event instanceof KeyboardEvent) {
                if (event.key === "Escape") {
                    setOpen(false)
                    button.current?.focus()
                }
                return
            }
            const target = event.target as Node
            if (!button.current?.contains(target) && !menu.current?.contains(target)) setOpen(false)
        }
        window.addEventListener("mousedown", close)
        window.addEventListener("keydown", close)
        return () => {
            window.removeEventListener("mousedown", close)
            window.removeEventListener("keydown", close)
        }
    }, [open, place])
    const sublabel =
        profile.sublabel !== undefined && profile.sublabel !== profile.label ? profile.sublabel : undefined
    const item = (
        key: string,
        icon: React.ReactNode,
        label: string,
        onSelect: () => void,
    ): React.ReactElement => (
        <button
            key={key}
            type="button"
            role="menuitem"
            className={s.menuItem}
            onClick={() => {
                setOpen(false)
                onSelect()
            }}
        >
            {icon}
            {label}
        </button>
    )
    return (
        <div style={{ position: "relative", minWidth: 0 }}>
            <button
                ref={button}
                type="button"
                className={s.account}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label={`Account: ${profile.label}`}
                onClick={() => setOpen((value) => !value)}
            >
                <span className={s.avatar} aria-hidden="true">
                    {profile.avatarUrl !== undefined ? (
                        <img src={profile.avatarUrl} alt="" />
                    ) : (
                        initials(profile.label)
                    )}
                </span>
                <span className={cx(s.accountText, s.fades)}>
                    <span className={s.accountName}>{profile.label}</span>
                    {sublabel !== undefined ? <span className={s.accountSub}>{sublabel}</span> : null}
                </span>
            </button>
            {open && place !== undefined
                ? createPortal(
                      <div className={root} {...surface}>
                          <div ref={menu} className={s.menu} role="menu" style={place}>
                              <div className={s.who}>
                                  <strong className={s.whoName}>{profile.label}</strong>
                                  {sublabel !== undefined ? (
                                      <span className={s.whoSub}>{sublabel}</span>
                                  ) : null}
                              </div>
                              {(profile.items ?? [])
                                  .filter((entry) => !hidden.has(entry.id))
                                  .map((entry) =>
                                      item(
                                          entry.id,
                                          entry.icon ?? <Icon name="settings" />,
                                          entry.label,
                                          entry.onSelect,
                                      ),
                                  )}
                              {theme !== undefined
                                  ? item(
                                        "theme",
                                        <Icon name="eye" />,
                                        theme.mode === "dark" ? "Light mode" : "Dark mode",
                                        theme.toggleMode,
                                    )
                                  : null}
                              {support !== undefined ? (
                                  <a role="menuitem" className={s.menuItem} href={support.href}>
                                      <Icon name="support" />
                                      {support.label}
                                  </a>
                              ) : null}
                              {profile.onSignOut !== undefined
                                  ? item("signout", <Icon name="signOut" />, "Sign out", profile.onSignOut)
                                  : null}
                          </div>
                      </div>,
                      document.body,
                  )
                : null}
        </div>
    )
}

function Organisation({
    organisation,
}: {
    organisation: ConsoleOrganisation | undefined
}): React.ReactElement {
    if (organisation === undefined) {
        // Its place is kept while it loads, so the rows under it never move.
        return (
            <div className={s.org} aria-hidden="true" style={{ visibility: "hidden" }}>
                <span className={s.orgTile}>·</span>
            </div>
        )
    }
    const options = organisation.options ?? []
    return (
        <div className={s.org} title={organisation.name}>
            <span className={s.orgTile} aria-hidden="true">
                {organisation.name.trim().charAt(0).toUpperCase() || "·"}
            </span>
            <span className={cx(s.orgName, s.fades)}>{organisation.name}</span>
            {organisation.tag !== undefined ? (
                <span className={cx(s.orgTag, s.fades)}>{organisation.tag}</span>
            ) : organisation.role !== undefined ? (
                <span className={cx(s.orgRole, s.fades)}>{organisation.role}</span>
            ) : null}
            {options.length > 1 ? (
                <select
                    className={s.orgSelect}
                    aria-label="Organisation"
                    value={organisation.id}
                    onChange={(event) => organisation.onSelect?.(event.target.value)}
                >
                    {options.map((option) => (
                        <option key={option.id} value={option.id}>
                            {option.name}
                        </option>
                    ))}
                </select>
            ) : null}
        </div>
    )
}

/**
 * The console shell: a rail that never moves (the mark, the organisation in
 * view, labelled sections of rows with 16 px icons, and the signed-in person
 * at the foot), a 56 px bar with the trail to the page, and the page. The
 * mark folds the rail to 64 px and opens it again: there is no other
 * control. Under 900 px the rail is a full-width drawer under the bar.
 *
 * Same props as the kernel `AppShell` (it is the `console` layout), so the
 * navigation config and the routes are unchanged. A row without an icon
 * gets one from its label (`navIconName`).
 */
export function ConsoleShell({
    title,
    brandIcon,
    sections,
    activeItemId,
    onItemSelect,
    collapsed,
    onCollapsedChange,
    topBarLeftSlot,
    topBarRightSlot,
    profile,
    organisation,
    aliases,
    support,
    pageFallback,
    brand,
    className,
    topBarClassName,
    contentMode = "full",
    children,
}: ConsoleShellProps): React.ReactElement {
    const surface = useConsoleSurface()
    const [internalCollapsed, setInternalCollapsed] = useState(false)
    const folded = collapsed ?? internalCollapsed
    const [drawer, setDrawer] = useState(false)
    const fromPages = usePublished()
    const shownOrganisation = organisation ?? fromPages.organisation
    const all = sections.flatMap((section) => flatten(section.items))
    const activeId = activeItemId !== undefined ? (aliases?.[activeItemId] ?? activeItemId) : undefined
    const active = all.find((item) => item.id === activeId)
    const activeSection = sections.find((section) =>
        flatten(section.items).some((item) => item.id === activeId),
    )
    const tips = useTip(folded)
    const wordmark = typeof title === "string" ? title : undefined
    const mark = brandIcon ?? <span aria-hidden="true">{(wordmark ?? "·").charAt(0).toUpperCase()}</span>
    const hasOrganisation = organisation !== undefined || fromPages.organisation !== undefined
    useEffect(() => {
        if (!drawer) return
        const onKey = (event: KeyboardEvent): void => {
            if (event.key === "Escape") setDrawer(false)
        }
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [drawer])
    const toggle = (): void => {
        const next = !folded
        if (collapsed === undefined) setInternalCollapsed(next)
        onCollapsedChange?.(next)
    }
    const select = (item: AppShellNavItem): void => {
        setDrawer(false)
        onItemSelect(item)
    }
    const row = (item: AppShellNavItem): React.ReactElement => {
        const external = isExternal(item.id)
        return (
            <li key={item.id}>
                <a
                    className={s.link}
                    data-console="nav-item"
                    href={item.id.startsWith("/") || external ? item.id : undefined}
                    aria-current={item.id === activeId ? "page" : undefined}
                    aria-label={folded ? item.label : undefined}
                    {...(external
                        ? { target: /^https?:/.test(item.id) ? "_blank" : undefined, rel: "noreferrer" }
                        : {})}
                    onClick={(event) => {
                        if (external) return
                        event.preventDefault()
                        select(item)
                    }}
                    {...tips.bind(item.label)}
                >
                    <span className={s.icon} aria-hidden="true">
                        {item.icon ?? <NavIcon label={item.label} id={item.id} />}
                    </span>
                    <span className={cx(s.text, s.fades)}>{item.label}</span>
                    {item.badgeText !== undefined ? (
                        <span className={cx(s.badge, s.fades)}>{item.badgeText}</span>
                    ) : null}
                </a>
                {item.children !== undefined && item.children.length > 0 ? (
                    <ul className={cx(s.list, s.nested)}>{item.children.map(row)}</ul>
                ) : null}
            </li>
        )
    }
    const trail: ConsoleCrumb[] = fromPages.crumbs ?? []
    const sectionCrumb = activeSection?.title ?? wordmark
    return (
        <div
            className={cx(root, s.app, folded && s.appCollapsed, className)}
            data-console="shell"
            data-folded={folded ? "" : undefined}
            {...surface}
        >
            <aside className={cx(s.rail, drawer && s.railOpen)} aria-label="Console" data-console="rail">
                <div className={s.railTop}>
                    <button
                        type="button"
                        className={s.toggle}
                        data-console="rail-brand"
                        aria-label={folded ? "Open the sidebar" : "Fold the sidebar"}
                        aria-expanded={!folded}
                        title={folded ? "Open the sidebar" : "Fold the sidebar"}
                        onClick={toggle}
                    >
                        {brand !== undefined ? (
                            <span className={s.brandSlot} aria-hidden="true">
                                {brand}
                            </span>
                        ) : (
                            <>
                                <span className={s.markSlot} aria-hidden="true">
                                    <span className={s.tile}>{mark}</span>
                                </span>
                                <span className={cx(s.word, s.fades)} aria-hidden="true">
                                    {title}
                                </span>
                            </>
                        )}
                    </button>
                </div>
                {hasOrganisation ? <Organisation organisation={shownOrganisation} /> : null}
                <nav className={s.nav} aria-label="Sections">
                    {sections.map((section: AppShellNavSection) => (
                        <div key={section.id} className={s.section}>
                            {section.title !== undefined ? (
                                <div className={s.sectionLabel}>
                                    <span className={s.fades}>{section.title}</span>
                                </div>
                            ) : null}
                            <ul className={s.list}>{section.items.map(row)}</ul>
                        </div>
                    ))}
                </nav>
                {profile !== undefined ? (
                    <div className={s.foot}>
                        <AccountMenu
                            profile={profile}
                            support={support}
                            hidden={
                                new Set(
                                    all.some((item) => /(^|\/)settings$/.test(item.id))
                                        ? ["settings", ...all.map((item) => item.id)]
                                        : all.map((item) => item.id),
                                )
                            }
                        />
                    </div>
                ) : null}
            </aside>
            {tips.tip}
            <div className={s.main}>
                <header className={cx(s.top, topBarClassName)} data-console="top-bar">
                    <button
                        type="button"
                        className={s.menuButton}
                        aria-label={drawer ? "Close menu" : "Open menu"}
                        aria-expanded={drawer}
                        onClick={() => setDrawer((value) => !value)}
                    >
                        <Icon name={drawer ? "close" : "menu"} size={20} />
                    </button>
                    <span className={cx(s.tile, s.topBrand)} aria-hidden="true">
                        {mark}
                    </span>
                    <nav className={s.crumbs} aria-label="Where you are">
                        {sectionCrumb !== undefined && sectionCrumb !== active?.label ? (
                            <>
                                <span className={s.crumbHideOnPhone}>{sectionCrumb}</span>
                                <span className={s.crumbHideOnPhone} aria-hidden="true">
                                    /
                                </span>
                            </>
                        ) : null}
                        {trail.length > 0 ? (
                            <>
                                {active !== undefined ? (
                                    <a
                                        href={active.id.startsWith("/") ? active.id : undefined}
                                        onClick={(event) => {
                                            event.preventDefault()
                                            select(active)
                                        }}
                                    >
                                        {active.label}
                                    </a>
                                ) : null}
                                {trail.map((crumb, index) => (
                                    <React.Fragment key={`${crumb.label}-${index}`}>
                                        <span aria-hidden="true">/</span>
                                        {index === trail.length - 1 ? (
                                            <span className={s.crumbHere} aria-current="page">
                                                {crumb.label}
                                            </span>
                                        ) : (
                                            <a href={crumb.href} onClick={crumb.onClick}>
                                                {crumb.label}
                                            </a>
                                        )}
                                    </React.Fragment>
                                ))}
                            </>
                        ) : (
                            <span className={s.crumbHere} aria-current="page">
                                {active?.label ?? wordmark ?? ""}
                            </span>
                        )}
                    </nav>
                    {topBarLeftSlot}
                    {topBarRightSlot !== undefined ? (
                        <div className={s.topSide}>{topBarRightSlot}</div>
                    ) : null}
                </header>
                <main id="main" className={s.content} data-content-mode={contentMode}>
                    <Suspense
                        fallback={
                            pageFallback ?? (
                                <Page>
                                    <Loading />
                                </Page>
                            )
                        }
                    >
                        {children}
                    </Suspense>
                </main>
            </div>
        </div>
    )
}
