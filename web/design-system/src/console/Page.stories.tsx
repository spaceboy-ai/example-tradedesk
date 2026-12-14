import type { Meta, StoryObj } from "@storybook/react"
import { Button } from "./Controls"
import {
    Alert,
    Card,
    Facts,
    HelpTip,
    Loading,
    Page,
    PageHead,
    Rows,
    State,
    StatTiles,
    Status,
    Tabs,
    Tag,
    Timeline,
} from "./Page"

const meta: Meta = { title: "Console kit/Page" }
export default meta

type Story = StoryObj

/** Title, one line, one primary action; stat tiles with a line of context each. */
export const Home: Story = {
    render: () => (
        <Page>
            <PageHead
                title="Today"
                sub="Orders across your two shops."
                actions={<Button variant="primary">New order</Button>}
            />
            <StatTiles
                tiles={[
                    { label: "Orders", value: "128", note: "+14 on last week" },
                    { label: "Revenue", value: "€9,412", note: "Paid out Friday" },
                    { label: "Refunds", value: "3", note: "€86 in total" },
                    { label: "Stock alerts", value: "5", note: "Below reorder level" },
                ]}
            />
        </Page>
    ),
}

/** A record: back link, id in mono, status beside the title, facts, sections. */
export const Record: Story = {
    render: () => (
        <Page>
            <PageHead
                back={{ href: "#", label: "Orders" }}
                title="Order for Ana Ruiz"
                id="ORD-2040"
                status={<Status tone="ok">Paid</Status>}
                actions={<Button>Refund</Button>}
            />
            <Facts
                items={[
                    { label: "Total", value: "€142.00" },
                    { label: "Items", value: "3" },
                    { label: "Placed", value: "12 Nov, 09:14" },
                    { label: "Channel", value: "Web shop" },
                ]}
            />
            <Card title="History">
                <Timeline
                    items={[
                        { title: "Placed", when: "09:14", state: "done" },
                        { title: "Paid", when: "09:15", state: "done" },
                        { title: "Packed", when: "11:02", body: "By Kofi.", state: "now" },
                        { title: "Shipped", state: "todo" },
                    ]}
                />
            </Card>
            <Card title="Customer">
                <Rows
                    items={[
                        { label: "Email", value: "ana@fennel.example" },
                        { label: "Customer id", value: "cus_8QX2", mono: true },
                    ]}
                />
            </Card>
        </Page>
    ),
}

/** Empty (what it is and the action that fills it), loading (the frame, quiet bars), failed (what to do). */
export const States: Story = {
    render: () => (
        <Page>
            <State
                title="No orders yet."
                action={<Button variant="primary">Create an order</Button>}
                command={
                    <>
                        From your agent: <code>larkfield orders create</code>
                    </>
                }
            >
                <p>Orders you create or receive from your shop appear here.</p>
            </State>
            <Loading />
            <State error title="The orders did not load." action={<Button>Try again</Button>}>
                <p>The server did not answer in time. Nothing was changed.</p>
            </State>
            <Alert tone="note">Prices include VAT.</Alert>
        </Page>
    ),
}

export const Bits: Story = {
    render: () => (
        <Page>
            <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
                <Status tone="ok">Paid</Status>
                <Status tone="run">Packing</Status>
                <Status tone="bad">Failed</Status>
                <Status>Draft</Status>
                <Tag>Beta</Tag>
                <Tag tone="note">Test</Tag>
                <span>
                    Margin{" "}
                    <HelpTip label="What margin means">Revenue less the cost of goods, before fees.</HelpTip>
                </span>
            </div>
            <Tabs
                value="all"
                onValueChange={() => undefined}
                tabs={[
                    { id: "all", label: "All" },
                    { id: "open", label: "Open" },
                    { id: "paid", label: "Paid" },
                ]}
            />
        </Page>
    ),
}
