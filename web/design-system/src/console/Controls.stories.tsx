import type { Meta, StoryObj } from "@storybook/react"
import { useState } from "react"
import {
    Button,
    Checkbox,
    Field,
    Form,
    FormGroup,
    Input,
    Select,
    SettingRow,
    Switch,
    TextArea,
} from "./Controls"

const meta: Meta = { title: "Console kit/Controls" }
export default meta

type Story = StoryObj

/** One primary per view (ink; the accent on hover), outlined secondary, danger in red text, plain underlined. */
export const Buttons: Story = {
    render: () => (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <Button variant="primary">Create order</Button>
            <Button>Export</Button>
            <Button variant="danger">Delete</Button>
            <Button variant="plain">Cancel</Button>
            <Button size="xs">Edit</Button>
            <Button size="md" variant="primary">
                Get started
            </Button>
            <Button disabled>Disabled</Button>
        </div>
    ),
}

/** Fields in labelled groups, two to a row, the error under the field. */
export const Groups: Story = {
    render: () => (
        <Form style={{ maxWidth: 560 }}>
            <FormGroup title="Customer">
                <Field label="Name" htmlFor="c-name">
                    <Input id="c-name" defaultValue="Ana Ruiz" />
                </Field>
                <Field label="Email" htmlFor="c-email" error="Enter an email address.">
                    <Input id="c-email" aria-invalid />
                </Field>
            </FormGroup>
            <FormGroup title="Delivery">
                <Field label="Country" htmlFor="c-country">
                    <Select
                        id="c-country"
                        value="pt"
                        onValueChange={() => undefined}
                        options={[
                            { value: "pt", label: "Portugal" },
                            { value: "es", label: "Spain" },
                        ]}
                    />
                </Field>
                <Field label="Postcode" htmlFor="c-post" hint="Four digits, a dash and three.">
                    <Input id="c-post" mono defaultValue="1100-148" />
                </Field>
                <Field label="Note" htmlFor="c-note" wide>
                    <TextArea id="c-note" rows={2} />
                </Field>
            </FormGroup>
        </Form>
    ),
}

export const Toggles: Story = {
    render: function Toggles() {
        const [on, setOn] = useState(true)
        return (
            <div style={{ maxWidth: 520, display: "grid", gap: 12 }}>
                <SettingRow
                    title="Daily summary"
                    description="One email at 18:00."
                    checked={on}
                    onCheckedChange={setOn}
                />
                <Switch checked={!on} onCheckedChange={(next) => setOn(!next)} aria-label="Inverse" />
                <Checkbox label="Remember this device" defaultChecked />
            </div>
        )
    },
}
