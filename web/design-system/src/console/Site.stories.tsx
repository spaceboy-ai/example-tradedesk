import type { Meta, StoryObj } from "@storybook/react"
import { Icon, iconNames } from "./icons"
import { Section, SiteFooter, SiteHeader, SitePage } from "./Site"

const meta: Meta = { title: "Console kit/Site frame and icons", parameters: { layout: "fullscreen" } }
export default meta

type Story = StoryObj

/** The quiet header (mark, a few links, Sign in, one small action) and footer (one row, one sentence). */
export const Frame: Story = {
    render: () => (
        <SitePage
            header={
                <SiteHeader
                    name="Larkfield"
                    links={[
                        { label: "Docs", href: "#" },
                        { label: "Pricing", href: "#" },
                    ]}
                    signIn={{ label: "Sign in", href: "#" }}
                    action={{ label: "Start free", href: "#" }}
                />
            }
            footer={
                <SiteFooter
                    name="Larkfield"
                    links={[
                        { label: "Docs", href: "#" },
                        { label: "Terms", href: "#" },
                    ]}
                    note="Order handling for small shops."
                />
            }
        >
            <Section
                kicker="Orders"
                title="Every order, one place."
                sub="From your shop, your marketplace and the counter."
            />
        </SitePage>
    ),
}

/** The icon set: 16 px line drawings, 1.5 px strokes in the current colour. */
export const Icons: Story = {
    render: () => (
        <div
            style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))",
                gap: 12,
                padding: 24,
            }}
        >
            {iconNames.map((name) => (
                <div key={name} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12 }}>
                    <Icon name={name} />
                    {name}
                </div>
            ))}
        </div>
    ),
}
