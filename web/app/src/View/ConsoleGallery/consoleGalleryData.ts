/**
 * The console gallery's invented world: Wrenfield, a same-day courier API
 * in the made-up harbour city of Port Ashby. Every name, id, address and
 * amount here is invented, and they agree across screens.
 */

export type ShipmentStatus = "Delivered" | "Out for delivery" | "At depot" | "Booked" | "Failed"

export interface Shipment {
    id: string
    customer: string
    from: string
    to: string
    service: "Same day" | "Next day" | "Two hour"
    status: ShipmentStatus
    parcels: number
    amount: number
    booked: string
}

const customers = [
    "Bellweather Bakery",
    "Calder & Finch",
    "Harrow Lane Florists",
    "Marlowe Optics",
    "Northgate Pharmacy",
    "Quayside Records",
    "Saltmarsh Coffee",
    "Tern Street Tailors",
]
const streets = [
    "14 Gull Row",
    "2 Kiln Yard",
    "88 Mast Street",
    "31 Ropewalk",
    "7 Lantern Quay",
    "56 Chandler Way",
    "19 Tidemill Lane",
    "40 Saltpan Road",
    "9 Ferry Steps",
    "63 Anchor Hill",
]
const statuses: ShipmentStatus[] = [
    "Out for delivery",
    "Delivered",
    "At depot",
    "Booked",
    "Delivered",
    "Out for delivery",
    "Delivered",
    "Failed",
    "Delivered",
    "Booked",
]
const services: Shipment["service"][] = ["Same day", "Two hour", "Next day", "Same day"]

export const shipments: Shipment[] = Array.from({ length: 23 }, (_, index) => {
    const hour = 16 - Math.floor(index / 3)
    const minute = (index * 17) % 60
    return {
        id: `SHP-${(4821 - index * 7).toString().padStart(4, "0")}`,
        customer: customers[(index * 3) % customers.length],
        from: "Port Ashby depot",
        to: streets[index % streets.length],
        service: services[index % services.length],
        status: statuses[index % statuses.length],
        parcels: 1 + ((index * 5) % 4),
        amount: [18.4, 26.9, 12.5, 31.0, 22.75, 9.8][index % 6] + Math.floor(index / 6) * 2,
        booked: `Today ${hour.toString().padStart(2, "0")}:${minute.toString().padStart(2, "0")}`,
    }
})

export const money = (value: number): string =>
    new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(value)

export const statusTone: Record<ShipmentStatus, "ok" | "run" | "muted" | "bad" | "info"> = {
    Delivered: "ok",
    "Out for delivery": "run",
    "At depot": "info",
    Booked: "muted",
    Failed: "bad",
}

export const keys = [
    {
        id: "key_live_main",
        name: "Checkout server",
        preview: "wf_live_…7Q2K",
        created: "12 Sep",
        used: "2 minutes ago",
    },
    {
        id: "key_live_ops",
        name: "Dispatch board",
        preview: "wf_live_…M4XD",
        created: "3 Oct",
        used: "Today 09:12",
    },
    {
        id: "key_test_dev",
        name: "Local development",
        preview: "wf_test_…8JRA",
        created: "21 Oct",
        used: "Yesterday",
    },
]

export const team = [
    { name: "Ines Duarte", email: "ines@bellweather.example", role: "Owner" },
    { name: "Tomas Lindqvist", email: "tomas@bellweather.example", role: "Admin" },
    { name: "Ravi Menon", email: "ravi@bellweather.example", role: "Developer" },
]

export const docsMarkdown = `# Book a shipment

A shipment is one collection and one delivery. Book it with the address and
the parcels; Wrenfield sends a courier and tells you, by webhook, each time
it moves.

## Book one

\`\`\`bash
wrenfield shipments create --to "14 Gull Row, Port Ashby" --parcels 2 --service same-day
\`\`\`

\`\`\`ts
const shipment = await wrenfield.shipments.create({
  to: "14 Gull Row, Port Ashby",
  parcels: 2,
  service: "same-day",
})
\`\`\`

\`\`\`bash
curl https://api.wrenfield.example/v1/shipments \\
  --oauth2-bearer "$WRENFIELD_KEY" \\
  -d to="14 Gull Row, Port Ashby" -d parcels=2 -d service=same-day
\`\`\`

What comes back is the shipment, \`booked\`, with the time the courier will
collect it.

## Services

| Service | Collected | Delivered by |
| --- | --- | --- |
| \`two-hour\` | within 30 minutes | two hours after collection |
| \`same-day\` | before 14:00 | 20:00 the same day |
| \`next-day\` | before 18:00 | 12:00 the next day |

## When it moves

Each change of state is a \`shipment.updated\` event to your webhook. A
delivery that fails is tried once more the next morning.

> Test keys (\`wf_test_…\`) book shipments that move on their own, so you can
> watch the whole journey without a courier.
`
