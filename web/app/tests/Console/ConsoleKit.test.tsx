import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { DataTable, Field, FormDialog, Input, middleTruncate, navIconName } from "@ui/console"
import React from "react"
import { afterEach, describe, expect, it } from "vitest"

afterEach(() => cleanup())

describe("console kit", () => {
    it("chooses a navigation icon from the row's words, and a list icon otherwise", () => {
        expect(navIconName("API keys")).toBe("key")
        expect(navIconName("Webhooks")).toBe("webhook")
        expect(navIconName("Shipments")).toBe("truck")
        expect(navIconName("Team")).toBe("team")
        expect(navIconName("Settings")).toBe("settings")
        expect(navIconName("Overview", "/console")).toBe("home")
        expect(navIconName("Quarry yields")).toBe("list")
    })

    it("cuts an id in the middle, keeping its head and tail", () => {
        expect(middleTruncate("pay_7Q2KXM4N9JD4", 11)).toBe("pay_7Q…9JD4")
        expect(middleTruncate("short", 11)).toBe("short")
    })

    it("pages a long table and says which rows are shown", () => {
        const rows = Array.from({ length: 23 }, (_, index) => ({ id: `R${index + 1}` }))
        render(
            <DataTable
                label="Rows"
                columns={[{ id: "id", header: "Id", render: (row) => row.id }]}
                rows={rows}
                rowKey={(row) => row.id}
                pageSize={10}
            />,
        )
        expect(screen.getByText("1–10 of 23")).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Next" }))
        expect(screen.getByText("11–20 of 23")).toBeTruthy()
        expect(screen.getByText("R11")).toBeTruthy()
    })

    it("shows a field's error under it instead of its hint", () => {
        render(
            <Field label="Email" htmlFor="e" hint="We reply here." error="Enter an email address.">
                <Input id="e" aria-invalid />
            </Field>,
        )
        expect(screen.getByRole("alert").textContent).toBe("Enter an email address.")
        expect(screen.queryByText("We reply here.")).toBeNull()
    })

    it("mounts a dialog's form fresh each time it opens", () => {
        render(
            <FormDialog label="New" title="New customer">
                {(close) => (
                    <form>
                        <Input aria-label="Name" defaultValue="" />
                        <button type="button" onClick={close}>
                            Cancel
                        </button>
                    </form>
                )}
            </FormDialog>,
        )
        fireEvent.click(screen.getByRole("button", { name: "New" }))
        const first = screen.getByLabelText("Name") as HTMLInputElement
        fireEvent.change(first, { target: { value: "Ana" } })
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
        expect(screen.queryByRole("dialog")).toBeNull()
        fireEvent.click(screen.getByRole("button", { name: "New" }))
        expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("")
    })
})
