import { createServer, Server } from "node:http"
import { AddressInfo } from "node:net"
import { expect } from "chai"
import { SignJWT } from "jose"
import { buildGraphqlExpressApp } from "../../src/Graphql/GraphqlServer.js"
import { LOCAL_DEV_AUTH_SUBJECT } from "../../src/Services/Identity/PrincipalService.js"

interface GraphqlHttpBody {
    data?: Record<string, unknown> | null
    errors?: { message: string; extensions?: { code?: string; http?: unknown } }[]
}

/**
 * The HTTP status contract of graphql__request__api: an unauthenticated
 * request answers 401 (not Apollo's default 500 for a request-level failure)
 * with the JSON error body clients read `extensions.code` from; everything a
 * signed-in caller does is unchanged.
 */
describe("GraphQL HTTP status", function () {
    let server: Server
    let graphqlUrl: string

    beforeEach(function (done) {
        server = createServer(buildGraphqlExpressApp())
        server.listen(0, "127.0.0.1", () => {
            const address = server.address() as AddressInfo
            graphqlUrl = `http://127.0.0.1:${address.port}/`
            done()
        })
    })

    afterEach(function (done) {
        server.close(() => done())
    })

    async function post(
        query: string,
        headers: Record<string, string> = {},
    ): Promise<{ status: number; body: GraphqlHttpBody }> {
        const response = await fetch(graphqlUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...headers },
            body: JSON.stringify({ query }),
        })
        return { status: response.status, body: (await response.json()) as GraphqlHttpBody }
    }

    it("answers 401 with the JSON error body for an anonymous protected operation", async function () {
        const { status, body } = await post("{ currentUser { id } }")
        expect(status).to.equal(401)
        expect(body.errors?.[0].message).to.equal("This operation requires an authenticated caller.")
        expect(body.errors?.[0].extensions?.code).to.equal("UNAUTHENTICATED")
        // The status travels in the HTTP response, never in the body.
        expect(body.errors?.[0].extensions?.http).to.equal(undefined)
    })

    it("answers 401 for an invalid bearer token", async function () {
        const { status, body } = await post("{ currentUser { id } }", {
            Authorization: "Bearer not-a-real-token",
        })
        expect(status).to.equal(401)
        expect(body.errors?.[0].extensions?.code).to.equal("UNAUTHENTICATED")
    })

    it("keeps anonymous public operations at 200", async function () {
        const { status, body } = await post("{ __schema { queryType { name } } }")
        expect(status).to.equal(200)
        expect(body.errors).to.equal(undefined)
    })

    it("keeps authenticated operations at 200, including resolver-level errors", async function () {
        const secret = Buffer.from(process.env.LOCAL_AUTH_SECRET!, "hex")
        const sign = async (sub: string, email: string): Promise<string> =>
            await new SignJWT({ email })
                .setProtectedHeader({ alg: "HS256" })
                .setSubject(sub)
                .setIssuedAt()
                .setExpirationTime("1h")
                .sign(secret)

        const signedIn = await post("{ currentUser { id email } }", {
            Authorization: `Bearer ${await sign(LOCAL_DEV_AUTH_SUBJECT, "dev@local.test")}`,
        })
        expect(signedIn.status).to.equal(200)
        expect(signedIn.body.errors).to.equal(undefined)
        expect((signedIn.body.data?.currentUser as { email: string }).email).to.equal("dev@local.test")

        // A verified caller with no application user (local mode only): the
        // resolver's own UNAUTHENTICATED is a partial result, still HTTP 200.
        const userless = await post("{ currentUser { id } }", {
            Authorization: `Bearer ${await sign("no-app-user", "nobody@example.test")}`,
        })
        expect(userless.status).to.equal(200)
        expect(userless.body.errors?.[0].extensions?.code).to.equal("UNAUTHENTICATED")
    })
})
