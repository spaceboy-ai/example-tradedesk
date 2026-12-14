import { expect } from "chai"
import {
    isWithinWarmUpWindow,
    parseWarmUpHours,
    warmUpSiblingFunctions,
    warmUpUrls,
    functionsRegion,
} from "../../src/Services/Jobs/WarmUp.js"

const at = (hour: number): Date => new Date(Date.UTC(2026, 10, 28, hour, 30))

function quietly<T>(block: () => Promise<T>): Promise<T> {
    const originalWarn = console.warn
    console.warn = () => undefined
    return block().finally(() => {
        console.warn = originalWarn
    })
}

describe("Jobs warm-up", function () {
    it("is off unless JOBS_WARMUP_HOURS holds a valid UTC window", async function () {
        expect(parseWarmUpHours(undefined)).to.equal(undefined)
        expect(parseWarmUpHours("  ")).to.equal(undefined)
        expect(parseWarmUpHours("13-23")).to.deep.equal({ startHour: 13, endHour: 23 })
        expect(parseWarmUpHours("0-24")).to.deep.equal({ startHour: 0, endHour: 24 })
        await quietly(async () => {
            for (const invalid of ["always", "9", "25-3", "5-5", "-1-4", "7-25"]) {
                expect(parseWarmUpHours(invalid), invalid).to.equal(undefined)
            }
        })
    })

    it("matches hours inside the window, including windows that wrap midnight", function () {
        const day = { startHour: 13, endHour: 23 }
        expect(isWithinWarmUpWindow(day, at(13))).to.equal(true)
        expect(isWithinWarmUpWindow(day, at(22))).to.equal(true)
        expect(isWithinWarmUpWindow(day, at(23))).to.equal(false)
        expect(isWithinWarmUpWindow(day, at(3))).to.equal(false)
        const night = { startHour: 22, endHour: 6 }
        expect(isWithinWarmUpWindow(night, at(23))).to.equal(true)
        expect(isWithinWarmUpWindow(night, at(2))).to.equal(true)
        expect(isWithinWarmUpWindow(night, at(12))).to.equal(false)
        expect(isWithinWarmUpWindow({ startHour: 0, endHour: 24 }, at(23))).to.equal(true)
    })

    it("targets every other HTTP function on the cloudfunctions.net host", function () {
        expect(
            warmUpUrls({
                httpFunctionNames: [
                    "p__graphql__request__api",
                    "p__jobs__request__api",
                    "p__auth__request__api",
                ],
                selfName: "p__jobs__request__api",
                projectId: "demo-project",
                region: "europe-west1",
            }),
        ).to.deep.equal([
            "https://europe-west1-demo-project.cloudfunctions.net/p__graphql__request__api/__warmup",
            "https://europe-west1-demo-project.cloudfunctions.net/p__auth__request__api/__warmup",
        ])
    })

    it("pings the siblings inside the window and nothing outside it", async function () {
        const requested: string[] = []
        const fakeFetch = (async (url: string | URL | Request) => {
            requested.push(String(url))
            return new Response(null, { status: 204 })
        }) as typeof fetch
        const dependencies = {
            env: {
                JOBS_WARMUP_HOURS: "13-23",
                GCLOUD_PROJECT: "demo",
                GCP_REGION: "us-central1",
                FUNCTION_TARGET: "jobs__request__api",
            },
            fetch: fakeFetch,
            httpFunctionNames: async () => ["graphql__request__api", "jobs__request__api"],
        }
        expect(await warmUpSiblingFunctions({ ...dependencies, now: at(3) })).to.equal(0)
        expect(requested).to.deep.equal([])
        expect(await warmUpSiblingFunctions({ ...dependencies, now: at(14) })).to.equal(1)
        expect(requested).to.deep.equal([
            "https://us-central1-demo.cloudfunctions.net/graphql__request__api/__warmup",
        ])
        expect(
            await warmUpSiblingFunctions({
                ...dependencies,
                env: { GCLOUD_PROJECT: "demo", GCP_REGION: "us-central1" },
                now: at(14),
            }),
        ).to.equal(0)
    })

    it("never rejects, whatever fails", async function () {
        const failingFetch = (async () => {
            throw new Error("network down")
        }) as typeof fetch
        const env = { JOBS_WARMUP_HOURS: "0-24", GCLOUD_PROJECT: "demo", GCP_REGION: "us-central1" }
        expect(
            await warmUpSiblingFunctions({
                env,
                now: at(1),
                fetch: failingFetch,
                httpFunctionNames: async () => ["a"],
            }),
        ).to.equal(1)
        await quietly(async () => {
            expect(
                await warmUpSiblingFunctions({
                    env,
                    now: at(1),
                    httpFunctionNames: async () => {
                        throw new Error("entry unreadable")
                    },
                }),
            ).to.equal(0)
            expect(await warmUpSiblingFunctions({ env: { JOBS_WARMUP_HOURS: "0-24" }, now: at(1) })).to.equal(
                0,
            )
        })
    })

    it("stays off in tests and the emulator when reading the real environment", async function () {
        expect(await warmUpSiblingFunctions()).to.equal(0)
    })

    it("takes the region from configuration and skips the warm-up without one", async function () {
        expect(functionsRegion({ GCP_REGION: "europe-west1" })).to.equal("europe-west1")
        expect(functionsRegion({ FUNCTION_REGION: "asia-east1" })).to.equal("asia-east1")
        expect(functionsRegion({})).to.equal(undefined)
        expect(functionsRegion({ GCP_REGION: "not a region" })).to.equal(undefined)
        let pinged = 0
        const count = await warmUpSiblingFunctions({
            env: { JOBS_WARMUP_HOURS: "0-24", GCLOUD_PROJECT: "demo" },
            now: new Date(),
            fetch: (async () => {
                pinged += 1
                return new Response(null, { status: 204 })
            }) as typeof fetch,
            httpFunctionNames: async () => ["a__request__api", "b__request__api"],
        })
        expect(count).to.equal(0)
        expect(pinged).to.equal(0)
    })
})
