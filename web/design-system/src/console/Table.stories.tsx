import type { Meta, StoryObj } from "@storybook/react"
import { Button } from "./Controls"
import { Card, Status } from "./Page"
import { DataTable, RowActions, RowMenu, type TableColumn } from "./Table"

interface Order {
    id: string
    customer: string
    status: "Paid" | "Open" | "Refunded"
    total: number
}

const rows: Order[] = Array.from({ length: 27 }, (_, index) => ({
    id: `ORD-${2040 - index}`,
    customer: ["Ana Ruiz", "Kofi Mensah", "Lena Vogt", "Omar Haddad"][index % 4],
    status: (["Paid", "Open", "Refunded"] as const)[index % 3],
    total: 24 + ((index * 37) % 180),
}))

const columns: TableColumn<Order>[] = [
    { id: "id", header: "Order", mono: true, render: (row) => row.id, sortValue: (row) => row.id },
    { id: "customer", header: "Customer", render: (row) => row.customer, sortValue: (row) => row.customer },
    {
        id: "status",
        header: "Status",
        render: (row) => (
            <Status tone={row.status === "Paid" ? "ok" : row.status === "Open" ? "run" : "muted"}>
                {row.status}
            </Status>
        ),
    },
    {
        id: "total",
        header: "Total",
        align: "right",
        render: (row) => `€${row.total}.00`,
        sortValue: (row) => row.total,
    },
    {
        id: "actions",
        header: "Actions",
        actions: true,
        render: (row) => (
            <RowActions>
                <Button size="xs">Edit</Button>
                <RowMenu
                    label={`More for ${row.id}`}
                    items={[
                        { label: "Duplicate", onSelect: () => undefined },
                        { label: "Delete", danger: true, onSelect: () => undefined },
                    ]}
                />
            </RowActions>
        ),
    },
]

const meta: Meta<typeof DataTable<Order>> = {
    title: "Console kit/DataTable",
    component: DataTable,
    args: { columns, rows, rowKey: (row: Order) => row.id, pageSize: 10, label: "Orders" },
}
export default meta

type Story = StoryObj<typeof DataTable<Order>>

/** Sortable, paged with the row range; under 900 px each row is a block of labelled lines. */
export const Default: Story = {}
/** Inside a flush card (the card draws the frame). */
export const InCard: Story = {
    render: (args) => (
        <Card flush title="Orders" sub="This week">
            <DataTable {...args} framed={false} />
        </Card>
    ),
}
/** Scrolls in its own frame with the first column frozen; compact rows. */
export const Scrolling: Story = { args: { scroll: true, frozen: 1, density: "compact" } }
/** Rows that open to show their detail. */
export const Expandable: Story = {
    args: { expandable: { renderExpanded: (row: Order) => <p>Placed by {row.customer}.</p> } },
}
