import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect } from "chai"
import { capabilityDeclared, readDeclaredCapabilities } from "./ProjectCapabilities.js"

describe("ProjectCapabilities", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capabilities-test-"))

    it("treats a tree without repobot.deploy.json (the kernel) as declaring everything", () => {
        const declared = readDeclaredCapabilities(path.join(dir, "missing.json"))
        expect(declared).to.equal(undefined)
        expect(capabilityDeclared("DATABASE", declared)).to.equal(true)
    })

    it("reads a project's declared capabilities", () => {
        const manifest = path.join(dir, "render.json")
        writeFileSync(manifest, JSON.stringify({ clientOnly: false, capabilities: ["BACKEND"] }))
        const declared = readDeclaredCapabilities(manifest)
        expect(capabilityDeclared("BACKEND", declared)).to.equal(true)
        expect(capabilityDeclared("DATABASE", declared)).to.equal(false)
    })

    it("treats a manifest without a capabilities list as declaring none", () => {
        const manifest = path.join(dir, "bare.json")
        writeFileSync(manifest, JSON.stringify({ clientOnly: true }))
        expect(capabilityDeclared("DATABASE", readDeclaredCapabilities(manifest))).to.equal(false)
    })
})
