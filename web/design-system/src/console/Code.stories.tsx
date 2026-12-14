import type { Meta, StoryObj } from "@storybook/react"
import { CallCard, CodeBox, PromptCard, Samples, SecretField } from "./Code"

const meta: Meta = { title: "Console kit/Code" }
export default meta

type Story = StoryObj

/** One call, three clients, in that order; the choice holds across the site; what came back under it. */
export const ThreeClients: Story = {
    render: () => (
        <Samples
            sample={{
                cli: "larkfield orders list --status open",
                ts: 'const open = await larkfield.orders.list({ status: "open" })',
                curl: 'curl https://api.larkfield.example/v1/orders?status=open \\\n  --oauth2-bearer "$LARKFIELD_KEY"',
            }}
            after={{
                label: "200 OK",
                code: '{ "data": [{ "id": "ORD-2040", "total": 142 }] }',
                language: "json",
            }}
        />
    ),
}

export const File: Story = {
    render: () => (
        <CodeBox
            title="larkfield.config.json"
            language="json"
            code={'{\n  "shop": "fennel",\n  "currency": "EUR"\n}'}
            mark={{ from: 2, to: 2 }}
        />
    ),
}

export const Prompts: Story = {
    render: () => (
        <div style={{ display: "grid", gap: 16, maxWidth: 640 }}>
            <PromptCard lead text="Connect my shop to Larkfield and import last month's orders." />
            <CallCard label="Create your first order" text="larkfield orders create --customer cus_8QX2" />
            <SecretField label="Live key" preview="lk_live_…9JD4" value="lk_live_51Mx9JD4" />
        </div>
    ),
}
