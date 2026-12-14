import type { Meta, StoryObj } from "@storybook/react"
import { useId, useState } from "react"
import { Field } from "./Controls"
import { Card } from "./Page"
import { ChoicePicker, FilterChip, ListToolbar, SearchField } from "./Toolbar"

const meta: Meta = { title: "Console kit/List toolbar" }
export default meta

type Story = StoryObj

/** Search first, a chip per filter (ink when set), Reset when anything is set. */
export const Toolbar: Story = {
    render: function Toolbar() {
        const [query, setQuery] = useState("")
        const [status, setStatus] = useState("paid")
        return (
            <Card flush>
                <ListToolbar
                    label="Filter orders"
                    active={query !== "" || status !== ""}
                    onReset={() => {
                        setQuery("")
                        setStatus("")
                    }}
                >
                    <SearchField
                        value={query}
                        onChange={setQuery}
                        placeholder="Search orders"
                        label="Search orders"
                    />
                    <FilterChip
                        name="Status"
                        value={status}
                        onChange={setStatus}
                        options={[
                            { value: "open", label: "Open" },
                            { value: "paid", label: "Paid" },
                        ]}
                    />
                </ListToolbar>
            </Card>
        )
    },
}

/** A choice among a few options, each with a line saying what it means. */
export const Picker: Story = {
    render: function Picker() {
        const [role, setRole] = useState<"admin" | "member" | "viewer">("member")
        const labelId = useId()
        return (
            <div style={{ maxWidth: 360 }}>
                <Field label={<span id={labelId}>Role</span>}>
                    <ChoicePicker
                        labelId={labelId}
                        value={role}
                        onChange={setRole}
                        choices={[
                            {
                                value: "admin",
                                label: "Admin",
                                description: "Everything, including billing and the team.",
                            },
                            { value: "member", label: "Member", description: "Creates and edits orders." },
                            { value: "viewer", label: "Viewer", description: "Reads; changes nothing." },
                        ]}
                    />
                </Field>
            </div>
        )
    },
}
