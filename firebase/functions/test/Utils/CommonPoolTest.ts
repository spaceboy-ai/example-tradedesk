import { expect } from "chai"
import { commonPool } from "../../src/Data/CommonPool.js"

describe("commonPool", () => {
    it("never closes an idle client under test (the suite runs on one pooled client)", () => {
        expect(process.env.NODE_ENV).to.equal("test")
        const options = (commonPool() as unknown as { options: { idleTimeoutMillis?: number } }).options
        expect(options.idleTimeoutMillis).to.equal(0)
    })

    it("answers a query", async () => {
        const result = await commonPool().query("select 1 as one")
        expect(result.rows[0].one).to.equal(1)
    })
})
