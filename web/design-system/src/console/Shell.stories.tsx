import type { Meta, StoryObj } from "@storybook/react"
import { ConsoleShell } from "./Shell"
import { Page, PageHead, StatTiles } from "./Page"

const sections = [
    {
        id: "work",
        items: [
            { id: "/home", label: "Home" },
            { id: "/orders", label: "Orders", badgeText: "3" },
            { id: "/customers", label: "Customers" },
        ],
    },
    {
        id: "dev",
        title: "Developers",
        items: [
            { id: "/keys", label: "API keys" },
            { id: "/webhooks", label: "Webhooks" },
            { id: "/logs", label: "Logs" },
        ],
    },
    {
        id: "settings",
        title: "Settings",
        items: [
            { id: "/team", label: "Team" },
            { id: "/billing", label: "Billing" },
        ],
    },
]

const meta: Meta<typeof ConsoleShell> = {
    title: "Console kit/Shell",
    component: ConsoleShell,
    parameters: { layout: "fullscreen" },
    args: {
        title: "Larkfield",
        sections,
        activeItemId: "/orders",
        onItemSelect: () => undefined,
        organisation: { id: "o1", name: "Fennel Street Market", role: "Owner" },
        profile: { label: "Ana Ruiz", sublabel: "ana@fennel.example", onSignOut: () => undefined },
        children: (
            <Page>
                <PageHead title="Orders" sub="Every order placed this week." />
                <StatTiles
                    tiles={[
                        { label: "Open", value: "12", note: "3 due today" },
                        { label: "Shipped", value: "48", note: "This week" },
                        { label: "Returned", value: "2", note: "Both refunded" },
                    ]}
                />
            </Page>
        ),
    },
}
export default meta

type Story = StoryObj<typeof ConsoleShell>

export const Open: Story = {}
/** Folded by its mark: 64 px, every icon where it was, names beside the rail on hover. */
export const Folded: Story = { args: { collapsed: true } }
/** Test data marked once, beside the organisation's name. */
export const TestTag: Story = {
    args: { organisation: { id: "o1", name: "Fennel Street Market", tag: "Test" } },
}
