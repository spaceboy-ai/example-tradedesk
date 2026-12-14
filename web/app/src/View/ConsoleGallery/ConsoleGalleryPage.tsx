import { useUiTheme, type AppShellNavSection } from "@ui"
import {
    Button,
    Card,
    CodeChip,
    Columns,
    ConsoleShell,
    DataTable,
    Dialog,
    DocsArticle,
    DocsLayout,
    Facts,
    Field,
    FilterChip,
    FormDialog,
    FormGroup,
    Input,
    ListToolbar,
    Loading,
    Once,
    Page,
    PageHead,
    PromptCard,
    RecordList,
    RowActions,
    RowMenu,
    Rows,
    Samples,
    SearchField,
    Section,
    SecretField,
    Select,
    SettingRow,
    SiteFooter,
    SiteHeader,
    SitePage,
    State,
    StatTiles,
    Status,
    TextArea,
    Timeline,
    usePublishCrumbs,
    usePublishOrganisation,
    type TableColumn,
} from "@ui/console"
import React, { useEffect, useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { docsMarkdown, keys, money, shipments, statusTone, team, type Shipment } from "./consoleGalleryData"

/**
 * The console kit's gallery (/theme/console): the kit's screens over one
 * invented world, so you (and your agent) can see what the kit gives before
 * using any of it. `?screen=` picks a screen, `?folded=1` folds the rail,
 * `?mode=dark|light` sets the theme. The screens are also the kit's
 * exemplar screenshots (docs/design/exemplars/console/).
 */

type Screen =
    | "home"
    | "shipments"
    | "new"
    | "record"
    | "customers"
    | "webhooks"
    | "loading"
    | "error"
    | "keys"
    | "team"
    | "docs"
    | "site"

const SCREENS: Screen[] = [
    "home",
    "shipments",
    "new",
    "record",
    "customers",
    "webhooks",
    "loading",
    "error",
    "keys",
    "team",
    "docs",
    "site",
]

/** Wrenfield's invented mark: a W drawn from two strokes, in the tile's colour. */
function WrenfieldMark(): React.ReactElement {
    return (
        <svg viewBox="0 0 28 28" aria-hidden="true">
            <path
                d="M7 9l3.2 10L14 11l3.8 8L21 9"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    )
}

const sections: AppShellNavSection[] = [
    {
        id: "work",
        items: [
            { id: "home", label: "Home" },
            { id: "shipments", label: "Shipments", badgeText: "4" },
            { id: "customers", label: "Customers" },
            { id: "invoices", label: "Invoices" },
        ],
    },
    {
        id: "developers",
        title: "Developers",
        items: [
            { id: "keys", label: "API keys" },
            { id: "webhooks", label: "Webhooks" },
            { id: "logs", label: "Logs" },
            { id: "docs", label: "Docs" },
        ],
    },
    {
        id: "settings",
        title: "Settings",
        items: [
            { id: "team", label: "Team" },
            { id: "billing", label: "Billing" },
        ],
    },
]

const ACTIVE: Partial<Record<Screen, string>> = {
    new: "shipments",
    record: "shipments",
    loading: "invoices",
    error: "logs",
}

function shipmentColumns(open: (row: Shipment) => void): TableColumn<Shipment>[] {
    return [
        { id: "id", header: "Shipment", mono: true, render: (row) => row.id, sortValue: (row) => row.id },
        {
            id: "customer",
            header: "Customer",
            render: (row) => row.customer,
            sortValue: (row) => row.customer,
        },
        { id: "to", header: "Deliver to", quiet: true, render: (row) => row.to },
        { id: "service", header: "Service", render: (row) => row.service },
        {
            id: "status",
            header: "Status",
            render: (row) => <Status tone={statusTone[row.status]}>{row.status}</Status>,
            sortValue: (row) => row.status,
        },
        {
            id: "amount",
            header: "Amount",
            align: "right",
            render: (row) => money(row.amount),
            sortValue: (row) => row.amount,
        },
        {
            id: "actions",
            header: "Actions",
            actions: true,
            render: (row) => (
                <RowActions>
                    <Button size="xs" onClick={() => open(row)}>
                        Open
                    </Button>
                    <RowMenu
                        label={`More for ${row.id}`}
                        items={[
                            { label: "Copy tracking link", onSelect: () => undefined },
                            { label: "Change delivery address", onSelect: () => undefined },
                            { label: "Cancel shipment", danger: true, onSelect: () => undefined },
                        ]}
                    />
                </RowActions>
            ),
        },
    ]
}

function ShipmentForm({
    onDone,
    showErrors = false,
}: {
    onDone: () => void
    showErrors?: boolean
}): React.ReactElement {
    const [address, setAddress] = useState("")
    const [parcels, setParcels] = useState("2")
    const [service, setService] = useState("same-day")
    const [customer, setCustomer] = useState("Bellweather Bakery")
    // A save tried with the address empty shows what is wrong under that field.
    const [tried, setTried] = useState(showErrors)
    const missing = address.trim() === ""
    return (
        <form
            onSubmit={(event) => {
                event.preventDefault()
                setTried(true)
                if (!missing) onDone()
            }}
            style={{ display: "grid", gap: 14 }}
            noValidate
        >
            <FormGroup title="Collect from">
                <Field label="Customer" htmlFor="ship-customer">
                    <Select
                        id="ship-customer"
                        value={customer}
                        onValueChange={setCustomer}
                        options={["Bellweather Bakery", "Marlowe Optics", "Saltmarsh Coffee"].map((name) => ({
                            value: name,
                            label: name,
                        }))}
                    />
                </Field>
                <Field label="Ready from" htmlFor="ship-ready" hint="Today, Port Ashby time">
                    <Input id="ship-ready" defaultValue="14:30" />
                </Field>
            </FormGroup>
            <FormGroup title="Deliver to">
                <Field
                    label="Address"
                    htmlFor="ship-address"
                    wide
                    error={tried && missing ? "Enter the street and number." : undefined}
                >
                    <Input
                        id="ship-address"
                        placeholder="14 Gull Row"
                        value={address}
                        aria-invalid={tried && missing}
                        onChange={(event) => setAddress(event.target.value)}
                    />
                </Field>
                <Field label="Parcels" htmlFor="ship-parcels">
                    <Input
                        id="ship-parcels"
                        inputMode="numeric"
                        value={parcels}
                        onChange={(event) => setParcels(event.target.value)}
                    />
                </Field>
                <Field label="Service" htmlFor="ship-service">
                    <Select
                        id="ship-service"
                        value={service}
                        onValueChange={setService}
                        options={[
                            { value: "two-hour", label: "Two hour" },
                            { value: "same-day", label: "Same day" },
                            { value: "next-day", label: "Next day" },
                        ]}
                    />
                </Field>
                <Field label="Note for the courier" htmlFor="ship-note" wide>
                    <TextArea id="ship-note" rows={2} placeholder="Ring the side door" />
                </Field>
            </FormGroup>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
                <Button onClick={onDone}>Cancel</Button>
                <Button variant="primary" type="submit">
                    Book shipment
                </Button>
            </div>
        </form>
    )
}

function ShipmentsList({
    openRecord,
    dialogOpen,
}: {
    openRecord: (row: Shipment) => void
    dialogOpen: boolean
}): React.ReactElement {
    const [query, setQuery] = useState("")
    const [status, setStatus] = useState("")
    const [service, setService] = useState("")
    const [open, setOpen] = useState(dialogOpen)
    useEffect(() => setOpen(dialogOpen), [dialogOpen])
    const rows = useMemo(
        () =>
            shipments.filter(
                (row) =>
                    (query === "" ||
                        `${row.id} ${row.customer} ${row.to}`.toLowerCase().includes(query.toLowerCase())) &&
                    (status === "" || row.status === status) &&
                    (service === "" || row.service === service),
            ),
        [query, status, service],
    )
    return (
        <Page>
            <PageHead
                title="Shipments"
                sub="Every parcel booked through your keys, newest first."
                actions={
                    <Button variant="primary" onClick={() => setOpen(true)}>
                        New shipment
                    </Button>
                }
            />
            <Card flush region="list">
                <ListToolbar
                    label="Filter shipments"
                    active={query !== "" || status !== "" || service !== ""}
                    onReset={() => {
                        setQuery("")
                        setStatus("")
                        setService("")
                    }}
                >
                    <SearchField
                        value={query}
                        onChange={setQuery}
                        placeholder="Search id, customer or address"
                        label="Search shipments"
                    />
                    <FilterChip
                        name="Status"
                        value={status}
                        onChange={setStatus}
                        options={["Booked", "At depot", "Out for delivery", "Delivered", "Failed"].map(
                            (value) => ({ value, label: value }),
                        )}
                    />
                    <FilterChip
                        name="Service"
                        value={service}
                        onChange={setService}
                        options={["Two hour", "Same day", "Next day"].map((value) => ({
                            value,
                            label: value,
                        }))}
                    />
                </ListToolbar>
                {rows.length === 0 ? (
                    <State inCard title="No shipments match.">
                        <p>Try another status, or clear the search.</p>
                    </State>
                ) : (
                    <DataTable
                        label="Shipments"
                        framed={false}
                        columns={shipmentColumns(openRecord)}
                        rows={rows}
                        rowKey={(row) => row.id}
                        onRowClick={openRecord}
                        pageSize={8}
                    />
                )}
            </Card>
            <Dialog open={open} title="New shipment" onClose={() => setOpen(false)} wide>
                {open ? <ShipmentForm onDone={() => setOpen(false)} showErrors={dialogOpen} /> : null}
            </Dialog>
        </Page>
    )
}

function Home({
    openRecord,
    go,
}: {
    openRecord: (row: Shipment) => void
    go: (screen: Screen) => void
}): React.ReactElement {
    return (
        <Page>
            <PageHead
                title="Good afternoon, Ines"
                sub="Bellweather Bakery's deliveries across Port Ashby today."
                actions={
                    <FormDialog label="New shipment" title="New shipment" wide>
                        {(close) => <ShipmentForm onDone={close} />}
                    </FormDialog>
                }
            />
            <StatTiles
                tiles={[
                    { label: "Booked today", value: "23", note: "6 more than last Tuesday" },
                    { label: "Out for delivery", value: "4", note: "Due by 20:00" },
                    { label: "Delivered", value: "16", note: "Median 1 h 42 m" },
                    { label: "Spent today", value: money(487.3), note: "Invoiced on the 1st" },
                ]}
            />
            <Card
                flush
                title="Needs you"
                sub="Deliveries that failed or wait on an answer."
                actions={
                    <Button size="xs" onClick={() => go("shipments")}>
                        All shipments
                    </Button>
                }
            >
                <DataTable
                    label="Recent shipments"
                    framed={false}
                    columns={shipmentColumns(openRecord).filter((column) => column.id !== "service")}
                    rows={shipments.slice(0, 6)}
                    rowKey={(row) => row.id}
                    onRowClick={openRecord}
                />
            </Card>
        </Page>
    )
}

function Record({ back }: { back: () => void }): React.ReactElement {
    const row = shipments[0]
    usePublishCrumbs([{ label: row.id }])
    return (
        <Page>
            <PageHead
                back={{
                    href: "?screen=shipments",
                    label: "Shipments",
                    onClick: (event) => {
                        event.preventDefault()
                        back()
                    },
                }}
                title={`${row.parcels} ${row.parcels === 1 ? "parcel" : "parcels"} to ${row.to}`}
                id={row.id}
                status={<Status tone={statusTone[row.status]}>{row.status}</Status>}
                actions={
                    <>
                        <Button>Copy tracking link</Button>
                        <RowMenu
                            label="More actions"
                            items={[
                                { label: "Change delivery address", onSelect: () => undefined },
                                { label: "Cancel shipment", danger: true, onSelect: () => undefined },
                            ]}
                        />
                    </>
                }
            />
            <Facts
                items={[
                    { label: "Customer", value: row.customer },
                    { label: "Service", value: row.service },
                    { label: "Courier", value: "Mara Okafor", note: "Van 12" },
                    { label: "Due", value: "18:40", note: "On time" },
                    { label: "Amount", value: money(row.amount) },
                ]}
            />
            <Columns region="sections">
                <Card title="Journey">
                    <Timeline
                        items={[
                            {
                                title: "Booked",
                                when: "13:58",
                                body: "By the Checkout server key.",
                                state: "done",
                            },
                            {
                                title: "Collected",
                                when: "14:31",
                                body: "From Port Ashby depot, bay 3.",
                                state: "done",
                            },
                            {
                                title: "Out for delivery",
                                when: "16:05",
                                body: "Third of eleven stops.",
                                state: "now",
                            },
                            { title: "Delivered", body: "Signature or a photo at the door.", state: "todo" },
                        ]}
                    />
                </Card>
                <Card title="Details">
                    <Rows
                        items={[
                            { label: "Collect from", value: "Port Ashby depot" },
                            { label: "Deliver to", value: `${row.to}, Port Ashby` },
                            { label: "Parcels", value: `${row.parcels}, 4.2 kg` },
                            { label: "Reference", value: "BW-ORDER-30418", mono: true },
                            { label: "Booked by", value: "Checkout server" },
                        ]}
                    />
                </Card>
            </Columns>
        </Page>
    )
}

function Customers(): React.ReactElement {
    const rows = [
        "Bellweather Bakery",
        "Calder & Finch",
        "Harrow Lane Florists",
        "Marlowe Optics",
        "Northgate Pharmacy",
        "Quayside Records",
    ].map((name, index) => ({
        name,
        id: `cus_${(7310 + index * 13).toString(36).toUpperCase()}Q`,
        shipments: 41 - index * 6,
        spend: 1890 - index * 233,
    }))
    return (
        <Page>
            <PageHead
                title="Customers"
                sub="Who you deliver for, and what they have spent this month."
                actions={<Button variant="primary">Add customer</Button>}
            />
            <DataTable
                label="Customers"
                columns={[
                    { id: "name", header: "Name", render: (row) => row.name, sortValue: (row) => row.name },
                    { id: "id", header: "Id", render: (row) => <CodeChip value={row.id} /> },
                    {
                        id: "shipments",
                        header: "Shipments",
                        align: "right",
                        render: (row) => row.shipments,
                        sortValue: (row) => row.shipments,
                    },
                    {
                        id: "spend",
                        header: "This month",
                        align: "right",
                        render: (row) => money(row.spend),
                        sortValue: (row) => row.spend,
                    },
                ]}
                rows={rows}
                rowKey={(row) => row.id}
            />
        </Page>
    )
}

function Webhooks(): React.ReactElement {
    return (
        <Page>
            <PageHead title="Webhooks" sub="Where Wrenfield tells your servers that a shipment moved." />
            <Card flush region="list">
                <State
                    inCard
                    title="No webhooks yet."
                    action={<Button variant="primary">Add a webhook</Button>}
                    command={
                        <>
                            From your agent: <code>wrenfield webhooks add https://your.app/hooks</code>
                        </>
                    }
                    example={
                        <RecordList
                            items={[
                                {
                                    id: "1",
                                    title: "https://bellweather.example/hooks/wrenfield",
                                    meta: "shipment.updated · 312 sent this week",
                                },
                            ]}
                        />
                    }
                >
                    <p>
                        Add the address of your endpoint; each shipment.updated event is posted there, signed
                        with your key.
                    </p>
                </State>
            </Card>
        </Page>
    )
}

function Keys(): React.ReactElement {
    const [fresh, setFresh] = useState(true)
    return (
        <Page>
            <PageHead
                title="API keys"
                sub="Keys your servers and agents use to book shipments."
                actions={<Button variant="primary">Create key</Button>}
            />
            {fresh ? (
                <Once
                    title="Your new key, Local development"
                    value="wf_test_51Mx8JRA2kq7Tz4LwVb0Yc"
                    note="Copy it now: it is not shown again. Store it as WRENFIELD_KEY."
                    onDismiss={() => setFresh(false)}
                />
            ) : null}
            <DataTable
                label="API keys"
                columns={[
                    { id: "name", header: "Name", render: (row) => row.name },
                    {
                        id: "key",
                        header: "Key",
                        render: (row) => (
                            <SecretField
                                label={row.name}
                                preview={row.preview}
                                value={`${row.preview.replace("…", "51Mx")}`}
                            />
                        ),
                    },
                    { id: "created", header: "Created", quiet: true, render: (row) => row.created },
                    { id: "used", header: "Last used", quiet: true, render: (row) => row.used },
                    {
                        id: "actions",
                        header: "Actions",
                        actions: true,
                        render: () => (
                            <RowActions>
                                <Button size="xs">Rename</Button>
                                <Button size="xs" variant="danger">
                                    Revoke
                                </Button>
                            </RowActions>
                        ),
                    },
                ]}
                rows={keys}
                rowKey={(row) => row.id}
            />
            <Card title="Use a key from your agent">
                <Samples
                    sample={{
                        cli: "wrenfield login --key $WRENFIELD_KEY\nwrenfield shipments list --status out-for-delivery",
                        ts: '// npm install wrenfield\nconst wrenfield = new Wrenfield(process.env.WRENFIELD_KEY)\nconst out = await wrenfield.shipments.list({ status: "out-for-delivery" })',
                        curl: 'curl https://api.wrenfield.example/v1/shipments?status=out-for-delivery \\\n  --oauth2-bearer "$WRENFIELD_KEY"',
                    }}
                    after={{
                        label: "200 OK",
                        code: '{ "data": [{ "id": "SHP-4821", "status": "out_for_delivery", "due": "18:40" }] }',
                        language: "json",
                    }}
                />
            </Card>
        </Page>
    )
}

function Team(): React.ReactElement {
    const [digest, setDigest] = useState(true)
    const [sms, setSms] = useState(false)
    return (
        <Page>
            <PageHead
                title="Team"
                sub="Who can book and see Bellweather Bakery's shipments."
                actions={<Button variant="primary">Invite</Button>}
            />
            <DataTable
                label="Team"
                columns={[
                    { id: "name", header: "Name", render: (row) => row.name },
                    { id: "email", header: "Email", quiet: true, render: (row) => row.email },
                    { id: "role", header: "Role", render: (row) => row.role },
                    {
                        id: "actions",
                        header: "Actions",
                        actions: true,
                        render: (row) =>
                            row.role === "Owner" ? null : (
                                <RowActions>
                                    <Button size="xs">Change role</Button>
                                    <Button size="xs" variant="danger">
                                        Remove
                                    </Button>
                                </RowActions>
                            ),
                    },
                ]}
                rows={team}
                rowKey={(row) => row.email}
            />
            <Card title="Notifications">
                <div>
                    <SettingRow
                        title="Daily digest"
                        description="One email at 18:00 with the day's deliveries."
                        checked={digest}
                        onCheckedChange={setDigest}
                    />
                    <SettingRow
                        title="Text me when a delivery fails"
                        description="To the owner's phone, at most once an hour."
                        checked={sms}
                        onCheckedChange={setSms}
                    />
                </div>
            </Card>
        </Page>
    )
}

function Docs(): React.ReactElement {
    return (
        <DocsLayout
            name="Wrenfield"
            mark={<WrenfieldMark />}
            home="?screen=docs"
            current="book"
            headerLinks={[
                { label: "Quickstart", href: "?screen=docs" },
                { label: "API reference", href: "?screen=docs" },
            ]}
            actions={
                <Button variant="primary" size="sm">
                    Console
                </Button>
            }
            sections={[
                {
                    label: "Start",
                    links: [
                        { key: "quickstart", title: "Quickstart", href: "?screen=docs" },
                        { key: "keys", title: "Test and live keys", href: "?screen=docs" },
                    ],
                },
                {
                    label: "Shipments",
                    links: [
                        { key: "book", title: "Book a shipment", href: "?screen=docs" },
                        { key: "track", title: "Track a shipment", href: "?screen=docs" },
                        { key: "cancel", title: "Cancel or change", href: "?screen=docs" },
                    ],
                },
                {
                    label: "Reference",
                    links: [
                        { key: "webhooks", title: "Webhooks", href: "?screen=docs" },
                        { key: "errors", title: "Errors", href: "?screen=docs" },
                    ],
                },
            ]}
        >
            <DocsArticle
                kicker="Shipments"
                markdown={docsMarkdown}
                previous={{ title: "Test and live keys", href: "?screen=docs" }}
                next={{ title: "Track a shipment", href: "?screen=docs" }}
            />
        </DocsLayout>
    )
}

function Site(): React.ReactElement {
    return (
        <SitePage
            header={
                <SiteHeader
                    name="Wrenfield"
                    mark={<WrenfieldMark />}
                    links={[
                        { label: "Docs", href: "?screen=docs" },
                        { label: "Pricing", href: "?screen=site" },
                        { label: "Coverage", href: "?screen=site" },
                    ]}
                    signIn={{ label: "Sign in", href: "?screen=home" }}
                    action={{ label: "Get a test key", href: "?screen=keys" }}
                />
            }
            footer={
                <SiteFooter
                    name="Wrenfield"
                    mark={<WrenfieldMark />}
                    links={[
                        { label: "Docs", href: "?screen=docs" },
                        { label: "Pricing", href: "?screen=site" },
                        { label: "Status", href: "?screen=site" },
                        { label: "Terms", href: "?screen=site" },
                        { label: "Privacy", href: "?screen=site" },
                    ]}
                    note="Same-day couriers for Port Ashby, booked by your software or your agent."
                />
            }
        >
            <Section
                kicker="Couriers by API"
                title="Book a courier from your checkout in one call."
                sub="Wrenfield collects within the hour and tells your servers each time a parcel moves."
            >
                <div style={{ maxWidth: 640 }}>
                    <PromptCard
                        lead
                        text="Book a Wrenfield same-day courier for each paid order, using the key in WRENFIELD_KEY."
                    />
                </div>
            </Section>
            <Section
                band
                title="Three services, one price list."
                sub="Prices per shipment of up to five parcels, anywhere in Port Ashby."
            >
                <Facts
                    items={[
                        {
                            label: "Two hour",
                            value: money(14.5),
                            big: true,
                            note: "Collected within 30 minutes",
                        },
                        { label: "Same day", value: money(9.8), big: true, note: "Booked before 14:00" },
                        { label: "Next day", value: money(6.2), big: true, note: "Booked before 18:00" },
                    ]}
                />
            </Section>
        </SitePage>
    )
}

export default function ConsoleGalleryPage(): React.ReactElement {
    const [params, setParams] = useSearchParams()
    const theme = useUiTheme()
    const screen: Screen = SCREENS.find((entry) => entry === params.get("screen")) ?? "home"
    const [folded, setFolded] = useState(params.get("folded") === "1")
    const mode = params.get("mode")
    useEffect(() => {
        if ((mode === "dark" || mode === "light") && theme.mode !== mode) theme.setMode(mode)
    }, [mode, theme])
    const go = (next: Screen): void => {
        const copy = new URLSearchParams(params)
        copy.set("screen", next)
        setParams(copy)
        window.scrollTo(0, 0)
    }
    const openRecord = (): void => go("record")
    usePublishOrganisation({ id: "bw", name: "Bellweather Bakery", tag: "Test" })
    if (screen === "docs") return <Docs />
    if (screen === "site") return <Site />
    return (
        <ConsoleShell
            title="Wrenfield"
            brandIcon={<WrenfieldMark />}
            sections={sections}
            activeItemId={ACTIVE[screen] ?? screen}
            onItemSelect={(item) => (SCREENS.includes(item.id as Screen) ? go(item.id as Screen) : undefined)}
            collapsed={folded}
            onCollapsedChange={setFolded}
            profile={{
                label: "Ines Duarte",
                sublabel: "ines@bellweather.example",
                items: [{ id: "account", label: "Your account", onSelect: () => go("team") }],
                onSignOut: () => undefined,
            }}
        >
            {screen === "home" ? <Home openRecord={openRecord} go={go} /> : null}
            {screen === "shipments" || screen === "new" ? (
                <ShipmentsList openRecord={openRecord} dialogOpen={screen === "new"} />
            ) : null}
            {screen === "record" ? <Record back={() => go("shipments")} /> : null}
            {screen === "customers" ? <Customers /> : null}
            {screen === "webhooks" ? <Webhooks /> : null}
            {screen === "keys" ? <Keys /> : null}
            {screen === "team" ? <Team /> : null}
            {screen === "loading" ? (
                <Page>
                    <PageHead title="Invoices" sub="One invoice a month for every shipment booked." />
                    <Loading />
                </Page>
            ) : null}
            {screen === "error" ? (
                <Page>
                    <PageHead title="Logs" sub="Every request your keys made, for 30 days." />
                    <State
                        error
                        title="The logs did not load."
                        action={<Button onClick={() => go("error")}>Try again</Button>}
                    >
                        <p>
                            Wrenfield did not answer in time. Your shipments are not affected. Request id{" "}
                            <code>req_8M2Q4TZK</code>.
                        </p>
                    </State>
                </Page>
            ) : null}
        </ConsoleShell>
    )
}
