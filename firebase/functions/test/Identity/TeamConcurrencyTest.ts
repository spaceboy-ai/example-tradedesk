import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { expect } from "chai"

const functionsRoot = fileURLToPath(new URL("../..", import.meta.url))

// The races of security review M3, on real concurrent connections: see
// TeamRaces.ts for why they run in a child process.
describe("Accounts as teams: concurrent changes", function () {
    it("keep an owner, never accept a revoked invitation, and keep one pending invitation per address", function () {
        this.timeout(120_000)
        const output = execFileSync(process.execPath, ["--import", "tsx/esm", "test/Identity/TeamRaces.ts"], {
            cwd: functionsRoot,
            env: { ...process.env, NODE_ENV: "development", APP_BASE_URL: "" },
            encoding: "utf8",
        })
        const result = JSON.parse(output.trim().split("\n").pop()!) as { broken: Record<string, number> }
        expect(result.broken).to.deep.equal({
            twoOwnersLeave: 0,
            ownersDemoteEachOther: 0,
            revokeRacesAccept: 0,
            duplicateInvites: 0,
        })
    })
})
