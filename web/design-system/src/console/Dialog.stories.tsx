import type { Meta, StoryObj } from "@storybook/react"
import { useState } from "react"
import { Button, Field, FormGroup, Input } from "./Controls"
import { ConfirmDialog, FormDialog, Once, Sheet } from "./Dialog"

const meta: Meta = { title: "Console kit/Dialogs" }
export default meta

type Story = StoryObj

/** Create in a dialog, mounted fresh each time; it closes on save. */
export const CreateInADialog: Story = {
    render: () => (
        <FormDialog label="New customer" title="New customer" wide>
            {(close) => (
                <form
                    onSubmit={(event) => {
                        event.preventDefault()
                        close()
                    }}
                    style={{ display: "grid", gap: 14 }}
                >
                    <FormGroup title="Who">
                        <Field label="Name" htmlFor="d-name">
                            <Input id="d-name" />
                        </Field>
                        <Field label="Email" htmlFor="d-email">
                            <Input id="d-email" type="email" />
                        </Field>
                    </FormGroup>
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                        <Button onClick={close}>Cancel</Button>
                        <Button variant="primary" type="submit">
                            Save customer
                        </Button>
                    </div>
                </form>
            )}
        </FormDialog>
    ),
}

export const Confirm: Story = {
    render: function Confirm() {
        const [open, setOpen] = useState(false)
        return (
            <>
                <Button variant="danger" onClick={() => setOpen(true)}>
                    Delete
                </Button>
                <ConfirmDialog
                    open={open}
                    title="Delete ORD-2040?"
                    confirmLabel="Delete order"
                    danger
                    onConfirm={() => setOpen(false)}
                    onClose={() => setOpen(false)}
                >
                    The order and its history are removed. Payments already taken are not refunded.
                </ConfirmDialog>
            </>
        )
    },
}

/** A long form or a record: the full height at the right, title and actions pinned. */
export const SideSheet: Story = {
    render: function SideSheet() {
        const [open, setOpen] = useState(false)
        return (
            <>
                <Button onClick={() => setOpen(true)}>Open sheet</Button>
                <Sheet
                    open={open}
                    title="ORD-2040"
                    onClose={() => setOpen(false)}
                    actions={
                        <Button variant="primary" onClick={() => setOpen(false)}>
                            Done
                        </Button>
                    }
                >
                    <p>Everything about the order.</p>
                </Sheet>
            </>
        )
    },
}

export const ShownOnce: Story = {
    render: () => (
        <Once
            title="Your new key"
            value="lk_test_4Qm8T2xZr9"
            note="Copy it now: it is not shown again."
            onDismiss={() => undefined}
        />
    ),
}
