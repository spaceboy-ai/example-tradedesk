import { expect } from "chai"
import { DbTargetRefusal, describeDbTarget, resolveDbTarget } from "../../src/Utils/DbTarget.js"

const defaultUrl = "postgres://postgres:postgres@127.0.0.1:5433/postgres"
const full = {
    DB_HOST: "10.0.0.7",
    DB_PORT: "55980",
    DB_NAME: "scratch",
    DB_USER: "me",
    DB_PASSWORD: "s3cret-pw",
}

describe("DbTarget", () => {
    it("accepts a full DATABASE_URL without any opt-in", () => {
        const t = resolveDbTarget({
            env: { DATABASE_URL: "postgres://u:s3cret-pw@h:55980/d" },
            defaultUrl,
        })
        expect(t).to.include({ host: "h", port: "55980", database: "d", user: "u", source: "explicit" })
    })

    it("accepts all DB_* variables and prefers the first URL variable", () => {
        const t = resolveDbTarget({ env: full, defaultUrl })
        expect(t).to.include({ host: "10.0.0.7", port: "55980", database: "scratch", source: "explicit" })
        const m = resolveDbTarget({
            env: {
                ...full,
                MIGRATE_DATABASE_URL: "postgres://a:b@m:1/x",
                DATABASE_URL: "postgres://a:b@n:2/y",
            },
            urlVars: ["MIGRATE_DATABASE_URL", "DATABASE_URL"],
            defaultUrl,
        })
        expect(m.host).to.equal("m")
    })

    it("refuses a partial configuration instead of mixing in defaults", () => {
        expect(() => resolveDbTarget({ env: { DB_PORT: "55980" }, defaultUrl })).to.throw(
            DbTargetRefusal,
            /DB_HOST/,
        )
        expect(() => resolveDbTarget({ env: { ...full, DB_PASSWORD: undefined }, defaultUrl })).to.throw(
            DbTargetRefusal,
            /missing: DB_PASSWORD/,
        )
    })

    it("refuses a URL without a port, even with the opt-in absent", () => {
        expect(() => resolveDbTarget({ env: { DATABASE_URL: "postgres://u:p@h/d" }, defaultUrl })).to.throw(
            DbTargetRefusal,
            /not a full URL/,
        )
    })

    it("refuses the default without an opt-in and names the variables to set", () => {
        expect(() => resolveDbTarget({ env: {}, defaultUrl })).to.throw(
            DbTargetRefusal,
            /Scripts refuse to guess a database[\s\S]*DATABASE_URL[\s\S]*DB_HOST[\s\S]*ALLOW_DEFAULT_DB=1/,
        )
    })

    it("uses the default only with ALLOW_DEFAULT_DB=1 or --use-default-db", () => {
        const a = resolveDbTarget({ env: { ALLOW_DEFAULT_DB: "1" }, defaultUrl })
        const b = resolveDbTarget({ env: {}, argv: ["--use-default-db"], defaultUrl })
        for (const t of [a, b]) expect(t).to.include({ port: "5433", source: "default" })
        expect(describeDbTarget(a)).to.contain("BUILT-IN DEFAULT")
    })

    it("never prints the password", () => {
        for (const t of [
            resolveDbTarget({ env: full, defaultUrl }),
            resolveDbTarget({ env: { DATABASE_URL: "postgres://u:s3cret-pw@h:1/d" }, defaultUrl }),
            resolveDbTarget({ env: {}, argv: ["--use-default-db"], defaultUrl }),
        ]) {
            const line = describeDbTarget(t)
            expect(line).to.not.contain("s3cret-pw").and.not.contain("postgres:postgres")
            expect(line).to.contain(`host=${t.host}`).and.contain(`port=${t.port}`)
        }
    })
})
