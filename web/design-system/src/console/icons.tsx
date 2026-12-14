import React from "react"

/**
 * The console icon set: line drawings on a 16 × 16 grid, 1.5 px strokes in
 * the current colour, round caps and joins. Decorative: the control that
 * holds one carries the name. Drawn at 16 px in the rail and rows; pass
 * `size` for other places.
 *
 * A shape is a path `d`, or a circle as `c:cx,cy,r` (`C:` filled).
 */
const SHAPES = {
    home: ["M2.5 7.2 8 2.8l5.5 4.4V13a.5.5 0 0 1-.5.5H9.6V10H6.4v3.5H3a.5.5 0 0 1-.5-.5z"],
    dashboard: ["M2.5 2.5h4.5v6H2.5zM9 2.5h4.5v3.5H9zM9 8h4.5v5.5H9zM2.5 10.5h4.5v3H2.5z"],
    list: ["M5.5 4h8M5.5 8h8M5.5 12h8", "c:2.75,4,.6", "c:2.75,8,.6", "c:2.75,12,.6"],
    inbox: ["M2.5 9.5h3l1 1.5h3l1-1.5h3", "M4.2 3.5h7.6l1.7 6v3a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-3z"],
    box: ["M2.5 5 8 2.5 13.5 5v6L8 13.5 2.5 11z", "M2.5 5 8 7.5 13.5 5M8 7.5v6"],
    truck: ["M1.5 4h8v6.5h-8zM9.5 6.5h2.8l2.2 2.3v1.7h-5", "c:4.2,11.8,1.3", "c:11.6,11.8,1.3"],
    ship: ["M2 10.5 3.5 13h9l1.5-2.5zM3.5 10.5V7h9v3.5M6 7V4.5h4V7M8 2.5v2"],
    route: [
        "c:3.8,12.2,1.4",
        "c:12.2,3.8,1.4",
        "M5.2 12.2h4.3a2.2 2.2 0 0 0 0-4.4h-3a2.2 2.2 0 0 1 0-4.4h4.3",
    ],
    places: ["M8 14s4.5-4.1 4.5-7.4a4.5 4.5 0 0 0-9 0C3.5 9.9 8 14 8 14z", "c:8,6.6,1.6"],
    calendar: ["M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3"],
    clock: ["c:8,8,5.5", "M8 5v3.2l2 1.3"],
    folder: ["M2 4a1 1 0 0 1 1-1h3.3l1.4 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"],
    file: ["M3.5 2.5h6l3 3v8h-9z", "M9.5 2.5v3h3M5.8 8.5h4.4M5.8 11h4.4"],
    invoice: ["M4 2.5h8v11l-1.6-1-1.2 1-1.2-1-1.2 1-1.2-1-1.6 1z", "M6 6h4M6 8.5h4"],
    groups: ["M2.5 5.2 8 2.5l5.5 2.7L8 7.9z", "M2.5 8 8 10.7 13.5 8", "M2.5 10.8 8 13.5l5.5-2.7"],
    tags: ["M2.5 2.5h5l6 6-5 5-6-6z", "c:5.4,5.4,.9"],
    user: ["c:8,5.3,2.5", "M3 13.5c.5-2.5 2.5-4 5-4s4.5 1.5 5 4"],
    team: [
        "c:6,5.5,2.3",
        "M2 13c.4-2.2 2-3.5 4-3.5s3.6 1.3 4 3.5",
        "M10.6 3.4a2.2 2.2 0 0 1 0 4.2M11.6 9.7c1.3.4 2.2 1.6 2.4 3.3",
    ],
    building: [
        "M3 13.5V3.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v10M10 6.5h2a1 1 0 0 1 1 1v6M1.5 13.5h13M5.5 5.5h2M5.5 8h2M5.5 10.5h2",
    ],
    billing: [
        "M2 4.5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z",
        "M2 6.5h12M4.5 10h2.5",
    ],
    money: ["M8 2v12", "M11 4.5H6.8a1.9 1.9 0 0 0 0 3.8h2.4a1.9 1.9 0 0 1 0 3.8H4.8"],
    usage: ["M3 13.5V8.5M6.3 13.5V4M9.7 13.5V6.5M13 13.5V2.5"],
    chart: ["M2.5 2.5v11h11", "m4.5 10 2.5-3 2 1.8 3.5-4.3"],
    key: ["c:5.2,10.8,2.7", "M7.1 8.9 13.5 2.5M11.2 4.8l1.6 1.6M9.6 6.4l1.3 1.3"],
    lock: ["M3.5 7.5h9v6h-9z", "M5.5 7.5V5.2a2.5 2.5 0 0 1 5 0v2.3"],
    webhook: ["c:8,4.3,1.8", "c:3.8,11.6,1.8", "c:12.2,11.6,1.8", "M7 5.9 4.8 9.9M9 5.9l2.2 4M5.6 11.6h4.8"],
    events: ["M2.5 8h2.2l1.8-4.5 3 9 1.8-4.5h2.2"],
    logs: ["M3.5 2.5h9v11h-9z", "M5.5 5.5h5M5.5 8h5M5.5 10.5h3"],
    terminal: [
        "M1.5 4a1.5 1.5 0 0 1 1.5-1.5h10A1.5 1.5 0 0 1 14.5 4v8a1.5 1.5 0 0 1-1.5 1.5H3A1.5 1.5 0 0 1 1.5 12z",
        "m4.5 6 2 2-2 2M8 10.5h3.5",
    ],
    code: ["m5.5 4.5-3.5 3.5 3.5 3.5M10.5 4.5 14 8l-3.5 3.5"],
    database: [
        "M3 4c0-1 2.2-1.7 5-1.7s5 .7 5 1.7v8c0 1-2.2 1.7-5 1.7S3 13 3 12z",
        "M3 4c0 1 2.2 1.7 5 1.7S13 5 13 4M3 8c0 1 2.2 1.7 5 1.7S13 9 13 8",
    ],
    globe: [
        "c:8,8,5.5",
        "M2.5 8h11M8 2.5c1.6 1.6 2.3 3.4 2.3 5.5S9.6 11.9 8 13.5C6.4 11.9 5.7 10.1 5.7 8S6.4 4.1 8 2.5",
    ],
    rocket: [
        "M9.8 2.7c1.6-.4 3-.3 3.5.2.5.5.6 1.9.2 3.5-.5 1.8-2 3.6-4.2 5L6.6 8.7c1.3-2.1 3.2-3.6 5-4.1z",
        "M6.6 8.7 4.4 8.4 6 6.3l2.4-.2M7.3 9.4l.3 2.2 2.1-1.6.2-2.4M5 11c-1 .2-1.8.9-2 2.2 1.3-.2 2-1 2.2-2",
    ],
    audit: ["M8 2.2 13 4v3.8c0 3-2.2 5.2-5 6-2.8-.8-5-3-5-6V4z", "m5.8 8 1.6 1.6L10.4 6.6"],
    mail: ["M2 3.5h12v9H2z", "m2 4.5 6 4.5 6-4.5"],
    bell: ["M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3z", "M6.6 13.5a1.5 1.5 0 0 0 2.8 0"],
    docs: [
        "M2.5 3.5c2-.8 3.8-.8 5.5.5 1.7-1.3 3.5-1.3 5.5-.5v9c-2-.8-3.8-.8-5.5.5-1.7-1.3-3.5-1.3-5.5-.5zM8 4v9",
    ],
    support: ["c:8,8,5.5", "M6.3 6.4a1.8 1.8 0 1 1 2.5 1.7c-.5.2-.8.6-.8 1.1v.4", "C:8,11.4,.5"],
    settings: ["M2.5 4.5h2M7.5 4.5h6M2.5 11.5h6M11.5 11.5h2", "c:6,4.5,1.5", "c:10,11.5,1.5"],
    phone: [
        "M4.5 3a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 11.5 3v10a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 13z",
        "M7 12h2",
    ],
    image: [
        "M2.5 4.5a1.5 1.5 0 0 1 1.5-1.5h8a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5z",
        "m2.5 11 3.2-3.2 2.3 2.3 1.8-1.8 3.7 3.7",
        "c:10.5,6,1",
    ],
    eye: ["M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z", "c:8,8,2"],
    search: ["c:7,7,4.5", "m10.3 10.3 3.2 3.2"],
    filter: ["M2.5 3.5h11l-4.2 5v4.5l-2.6-1.3V8.5z"],
    plus: ["M8 3v10M3 8h10"],
    close: ["m4 4 8 8M12 4l-8 8"],
    check: ["m3 8.4 3.2 3.1L13 4.7"],
    chevronLeft: ["M10 3.5 5.5 8l4.5 4.5"],
    chevronRight: ["m6 3.5 4.5 4.5L6 12.5"],
    chevronDown: ["M3.5 6 8 10.5 12.5 6"],
    more: ["C:3.5,8,.9", "C:8,8,.9", "C:12.5,8,.9"],
    copy: [
        "M5.5 7a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 1 13.5 7v5a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 12z",
        "M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2",
    ],
    external: ["M9.5 2.5h4v4M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"],
    refresh: ["M13.5 8A5.5 5.5 0 1 1 11.9 4.1", "M13.5 2.5v3h-3"],
    signOut: ["M6 2.5H3.5v11H6M10.5 5l3 3-3 3M13.5 8H6.5"],
    menu: ["M2.5 4.5h11M2.5 8h11M2.5 11.5h11"],
    help: ["M6.2 6.2a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.5", "C:8,11.5,.5"],
    flask: ["M6 2.5h4M6.8 2.5v4L3 12.6a.6.6 0 0 0 .5.9h9a.6.6 0 0 0 .5-.9L9.2 6.5v-4", "M4.6 10h6.8"],
} as const satisfies Record<string, readonly string[]>

export type IconName = keyof typeof SHAPES

export const iconNames = Object.keys(SHAPES) as IconName[]

export function Icon({
    name,
    size = 16,
    className,
}: {
    name: IconName
    size?: number
    className?: string
}): React.ReactElement {
    return (
        <svg
            className={className}
            width={size}
            height={size}
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
        >
            {SHAPES[name].map((shape, index) => {
                if (shape.startsWith("c:") || shape.startsWith("C:")) {
                    const [cx, cy, r] = shape.slice(2).split(",").map(Number)
                    return shape.startsWith("C:") ? (
                        <circle key={index} cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />
                    ) : (
                        <circle key={index} cx={cx} cy={cy} r={r} />
                    )
                }
                return <path key={index} d={shape} />
            })}
        </svg>
    )
}

/**
 * How a navigation row gets its icon when none is chosen: the first word in
 * its label (or id) that names a thing the set draws. The icon says what the
 * destination holds, not what it does; two rows never share one where it can
 * be helped; a destination this list does not know gets `list`.
 */
const NAV_WORDS: [RegExp, IconName][] = [
    [/\b(home|overview|today|start)\b/, "home"],
    [/\b(dashboard|summary)\b/, "dashboard"],
    [/\b(orders?|parcels?|packages?|products?|items?|stock|inventory)\b/, "box"],
    [/\b(shipments?|deliver(y|ies)|dispatch|freight)\b/, "truck"],
    [/\b(sailings?|vessels?|voyages?)\b/, "ship"],
    [/\b(routes?|lanes?|trips?)\b/, "route"],
    [/\b(places?|locations?|sites?|addresses|map|depots?|warehouses?)\b/, "places"],
    [/\b(bookings?|calendar|schedules?|appointments?)\b/, "calendar"],
    [/\b(invoices?|bills?|receipts?|statements?)\b/, "invoice"],
    [/\b(billing|plans?|subscriptions?|payments?|cards?)\b/, "billing"],
    [/\b(payouts?|revenue|finance|money|prices?|pricing|rates?|quotes?)\b/, "money"],
    [/\b(usage|limits?|budgets?|quotas?)\b/, "usage"],
    [/\b(reports?|analytics|metrics|insights)\b/, "chart"],
    [/\b(documents?|files?|templates?|contracts?)\b/, "file"],
    [/\b(projects?|folders?|workspaces?)\b/, "folder"],
    [/\b(groups?|collections?|layers?)\b/, "groups"],
    [/\b(tags?|labels?|categories)\b/, "tags"],
    [
        /\b(customers?|companies|accounts?|clients?|organi[sz]ations?|counterpart(y|ies)|suppliers?|shippers?)\b/,
        "building",
    ],
    [/\b(team|members?|users?|people|staff|drivers?)\b/, "team"],
    [/\b(profile|me)\b/, "user"],
    [/\b(api ?keys?|keys?|tokens?|credentials?)\b/, "key"],
    [/\b(secrets?|security|passwords?)\b/, "lock"],
    [/\b(webhooks?|integrations?|connections?)\b/, "webhook"],
    [/\b(events?|activity)\b/, "events"],
    [/\b(logs?|requests?)\b/, "logs"],
    [/\b(cli|terminal|console)\b/, "terminal"],
    [/\b(developers?|api|sdk)\b/, "code"],
    [/\b(database|data|tables?)\b/, "database"],
    [/\b(domains?|web|sites?)\b/, "globe"],
    [/\b(deploys?|deployments?|releases?)\b/, "rocket"],
    [/\b(audit|compliance|privacy)\b/, "audit"],
    [/\b(mail|email|messages?|inbox)\b/, "mail"],
    [/\b(notifications?|alerts?)\b/, "bell"],
    [/\b(docs|documentation|guides?|learn)\b/, "docs"],
    [/\b(support|help)\b/, "support"],
    [/\b(settings|preferences|configuration)\b/, "settings"],
    [/\b(mobile|ios|android|apps?)\b/, "phone"],
    [/\b(images?|photos?|media|gallery)\b/, "image"],
    [/\b(test|sandbox|tools?)\b/, "flask"],
]

export function navIconName(label: string, id = ""): IconName {
    const words = `${label} ${id.replace(/[/_-]+/g, " ")}`.toLowerCase()
    return NAV_WORDS.find(([pattern]) => pattern.test(words))?.[1] ?? "list"
}

/** The icon a navigation row gets from its label when none is chosen. */
export function NavIcon({ label, id }: { label: string; id?: string }): React.ReactElement {
    return <Icon name={navIconName(label, id)} />
}
