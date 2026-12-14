import type { Meta, StoryObj } from "@storybook/react"
import { DocsArticle, DocsLayout } from "./Docs"

const markdown = `# Orders

An order is what a customer bought, and what happens to it.

## List orders

\`\`\`bash
larkfield orders list
\`\`\`

\`\`\`ts
const orders = await larkfield.orders.list()
\`\`\`

## Statuses

| Status | Means |
| --- | --- |
| \`open\` | placed, not yet paid |
| \`paid\` | paid, not yet shipped |
`

const meta: Meta<typeof DocsLayout> = {
    title: "Console kit/Docs",
    component: DocsLayout,
    parameters: { layout: "fullscreen" },
    args: {
        name: "Larkfield",
        current: "orders",
        headerLinks: [{ label: "API reference", href: "#" }],
        sections: [
            { label: "Start", links: [{ key: "quickstart", title: "Quickstart", href: "#" }] },
            {
                label: "Guides",
                links: [
                    { key: "orders", title: "Orders", href: "#" },
                    { key: "refunds", title: "Refunds", href: "#" },
                ],
            },
        ],
        children: <DocsArticle kicker="Guides" markdown={markdown} next={{ title: "Refunds", href: "#" }} />,
    },
}
export default meta

/** Sections fixed on the left, an 860 px article, "On this page" on the right, previous and next. */
export const Article: StoryObj<typeof DocsLayout> = {}
