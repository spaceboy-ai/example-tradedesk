import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import BlankPage from "../../../src/View/Blank/BlankPage"

describe("BlankPage (blank starter)", () => {
    it("renders the neutral empty page: one resting cursor, no copy, no platform branding", () => {
        const { container } = render(<BlankPage />)
        expect(
            screen.getByRole("img", {
                name: "An empty page with a resting cursor, waiting for the app to be built",
            }),
        ).toBeTruthy()
        // Copy-free: no wordmark, headline, or prompt chip.
        expect(container.querySelector("h1")).toBeNull()
        expect(container.textContent?.trim()).toBe("")
        expect(container.innerHTML.toLowerCase()).not.toContain("spaceboy")
        expect(container.querySelector("svg")).toBeNull()
    })
})
