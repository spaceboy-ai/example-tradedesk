import { readFileSync } from "node:fs"
import { createServer, Server } from "node:http"
import { AddressInfo } from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { expect } from "chai"
import express from "express"
import { ProjectCreatedSchema } from "../../generated/Protobufs/base/project/v1/project_pb.js"
import {
    LAZY_LOADER_PROPERTY,
    lazyOnMessagePublished,
    lazyOnRequest,
    loadServedHandler,
} from "../../src/CloudFunctions/Lazy.js"
import {
    getRegisteredPubSubHandler,
    type MessagePublishedCloudEvent,
} from "../../src/DependencyWrappers/PubSubWrapper/PubSubHandlerRegistry.js"
import {
    DEFAULT_DEAD_LETTER_TOPIC,
    PROJECT_CREATED_TOPIC,
} from "../../src/DependencyWrappers/PubSubWrapper/TopicName.js"
import * as entry from "../../src/index.js"

// The function entry is evaluated by EVERY function instance, so it must
// declare triggers only and defer each handler's module graph to the first
// invocation (src/index.ts, CloudFunctions/Lazy.ts). These tests pin the
// shape, the discovered backend spec, and the lazy wrapper's behavior.

const indexSource = readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "index.ts"),
    "utf8",
)

type Endpoint = {
    httpsTrigger?: Record<string, unknown>
    eventTrigger?: { eventType: string; eventFilters: { topic: string }; retry: boolean }
}

function endpointOf(value: unknown): Endpoint {
    return (value as { __endpoint: Endpoint }).__endpoint
}

/** Each top-level `export const` statement of the entry, by export name. */
function exportStatements(): Map<string, string> {
    const statements = new Map<string, string>()
    const starts = [...indexSource.matchAll(/^export const ([a-zA-Z0-9_]+) =/gm)]
    starts.forEach((match, index) => {
        const end = index + 1 < starts.length ? starts[index + 1]!.index : indexSource.length
        statements.set(match[1]!, indexSource.slice(match.index, end))
    })
    return statements
}

describe("Lazy function entry", function () {
    it("imports no CloudFunctions handler module statically", function () {
        const staticImports = [...indexSource.matchAll(/^import[^;]*?from\s+"([^"]+)"/gms)].map((m) => m[1]!)
        expect(staticImports.filter((specifier) => specifier.startsWith("./CloudFunctions/"))).to.deep.equal([
            "./CloudFunctions/Lazy.js",
        ])
        expect(indexSource).not.to.match(/^export\s*\{/m)
    })

    it("keeps the modules every function loads free of computed imports", function () {
        // The platform's per-function deploy plan treats a function whose
        // module graph holds an import() with a computed path as depending on
        // ALL code. Lazy.ts is loaded by every function: it takes the warm-up
        // path from WarmUpPath.ts, never from WarmUp.ts (which imports the
        // deployed entry by a computed path and is reached only by jobs).
        const here = path.dirname(fileURLToPath(import.meta.url))
        const lazySource = readFileSync(
            path.join(here, "..", "..", "src", "CloudFunctions", "Lazy.ts"),
            "utf8",
        )
        expect(lazySource).to.include('from "../Services/Jobs/WarmUpPath.js"')
        expect(lazySource).not.to.match(/from "\.\.\/Services\/Jobs\/WarmUp\.js"/)
        const pathSource = readFileSync(
            path.join(here, "..", "..", "src", "Services", "Jobs", "WarmUpPath.ts"),
            "utf8",
        )
        expect(pathSource).not.to.match(/^import /m)
    })

    it("declares each export in its own statement with one literal dynamic import", function () {
        const statements = exportStatements()
        expect([...statements.keys()].sort()).to.deep.equal(Object.keys(entry).sort())
        for (const [name, statement] of statements) {
            const imports = [
                ...statement.matchAll(/import\(\s*"(\.\/CloudFunctions\/[A-Za-z0-9_]+\.js)"\s*\)/g),
            ]
            expect(
                imports,
                `${name} must load its module with one import("./CloudFunctions/X.js")`,
            ).to.have.length(1)
            expect(statement, `${name} must not compute its import path`).not.to.match(/import\(\s*[^"\s]/)
        }
    })

    it("discovers the same triggers and options as before lazy loading", function () {
        const httpNames = [
            "ai__request__chat",
            "ai__request__voice",
            "analytics__request__api",
            "auth__request__api",
            "documents__request__api",
            "graphql__request__api",
            "jobs__request__api",
            "payments__request__api",
            "storage__request__api",
        ]
        for (const name of httpNames) {
            const endpoint = endpointOf((entry as Record<string, unknown>)[name])
            expect(endpoint.httpsTrigger, name).to.deep.equal({})
            expect(endpoint.eventTrigger, name).to.equal(undefined)
        }
        const project = endpointOf(entry.project__message__created).eventTrigger!
        expect(project.eventType).to.equal("google.cloud.pubsub.topic.v1.messagePublished")
        expect(project.eventFilters.topic).to.equal(PROJECT_CREATED_TOPIC)
        expect(project.retry).to.equal(true)
        const deadLetter = endpointOf(entry.messages__message__dead_letter).eventTrigger!
        expect(deadLetter.eventFilters.topic).to.equal(DEFAULT_DEAD_LETTER_TOPIC)
        expect(deadLetter.retry).to.equal(false)
    })

    it("spells each event topic exactly as its protobuf type name", function () {
        expect(PROJECT_CREATED_TOPIC).to.equal(ProjectCreatedSchema.typeName)
    })

    it("registers the ProjectCreated handler for inline dispatch", function () {
        expect(getRegisteredPubSubHandler(PROJECT_CREATED_TOPIC)).to.be.a("function")
    })
})

describe("lazyOnRequest", function () {
    let server: Server | undefined

    afterEach(async function () {
        await new Promise<void>((resolve) =>
            server === undefined ? resolve() : server.close(() => resolve()),
        )
        server = undefined
    })

    async function serve(fn: ReturnType<typeof lazyOnRequest>): Promise<string> {
        const app = express()
        app.all("*", (request, response) => fn(request as never, response))
        server = createServer(app)
        await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", () => resolve()))
        return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
    }

    it("loads the handler on the first request, once", async function () {
        let loads = 0
        const fn = lazyOnRequest({ cors: true }, async () => {
            loads += 1
            const app = express()
            app.get("/hello", (_request, response) => {
                response.json({ ok: true })
            })
            return app
        })
        expect(loads).to.equal(0)
        const base = await serve(fn)
        const first = await fetch(`${base}/hello`)
        expect(first.status).to.equal(200)
        expect(await first.json()).to.deep.equal({ ok: true })
        await fetch(`${base}/hello`)
        expect(loads).to.equal(1)
    })

    it("answers GET /__warmup with 204 after loading, without running the handler", async function () {
        let loads = 0
        let handled = 0
        const fn = lazyOnRequest({ cors: true }, async () => {
            loads += 1
            return (_request, response) => {
                handled += 1
                response.status(500).end()
            }
        })
        const base = await serve(fn)
        const response = await fetch(`${base}/__warmup`)
        expect(response.status).to.equal(204)
        expect(loads).to.equal(1)
        expect(handled).to.equal(0)
    })

    it("retries a failed load on the next request", async function () {
        let attempts = 0
        const fn = lazyOnRequest({ cors: true }, async () => {
            attempts += 1
            if (attempts === 1) {
                throw new Error("transient load failure")
            }
            return (_request, response) => {
                response.status(200).end()
            }
        })
        const base = await serve(fn)
        const originalError = console.error
        console.error = () => undefined
        try {
            expect((await fetch(`${base}/`)).status).to.equal(500)
        } finally {
            console.error = originalError
        }
        expect((await fetch(`${base}/`)).status).to.equal(200)
        expect(attempts).to.equal(2)
    })
})

describe("lazyOnMessagePublished", function () {
    it("registers a dispatcher that loads the handler on the first message", async function () {
        const received: string[] = []
        let loads = 0
        lazyOnMessagePublished(
            { topic: "lazy-entry-test-topic" },
            async () => {
                loads += 1
                return async (event: MessagePublishedCloudEvent) => {
                    received.push(event.data.message.data)
                }
            },
            { registerAs: "lazy-entry-test-topic" },
        )
        expect(loads).to.equal(0)
        const dispatch = getRegisteredPubSubHandler("lazy-entry-test-topic")!
        await dispatch({ data: { message: { data: "Zmlyc3Q=" } } })
        await dispatch({ data: { message: { data: "c2Vjb25k" } } })
        expect(received).to.deep.equal(["Zmlyc3Q=", "c2Vjb25k"])
        expect(loads).to.equal(1)
    })

    describe("a handler that cannot load", function () {
        const broken = () => Promise.reject(new Error("Cannot find package 'left-pad'"))
        const deployed = {
            FUNCTION_TARGET: "acme_app__broken__request__api",
            K_SERVICE: "acme-app--broken--request--api",
        }

        it("stops the instance that serves it before it listens (HTTP, Pub/Sub and the dead-letter shape)", async function () {
            const exitCode = process.exitCode
            try {
                for (const fn of [
                    lazyOnRequest({}, broken as never),
                    lazyOnMessagePublished({ topic: "t", retry: true }, broken as never),
                    lazyOnMessagePublished({ topic: "dead-letter", retry: false }, broken as never),
                ]) {
                    await expect(
                        loadServedHandler(
                            {
                                broken__request__api: fn,
                                other__request__api: lazyOnRequest({}, broken as never),
                            },
                            deployed,
                        ),
                    ).to.be.rejectedWith("left-pad")
                    expect(process.exitCode).to.equal(1)
                    process.exitCode = exitCode
                }
            } finally {
                process.exitCode = exitCode
            }
        })

        it("loads only the served function's handler, and nothing locally, in tests or at discovery", async function () {
            let loaded = 0
            const ok = lazyOnRequest({}, async () => {
                loaded += 1
                return () => undefined
            })
            const entryLike = {
                broken__request__api: ok,
                other__request__api: lazyOnRequest({}, broken as never),
            }
            expect(await loadServedHandler(entryLike, deployed)).to.equal("broken__request__api")
            expect(loaded).to.equal(1)
            for (const env of [
                {},
                { ...deployed, FUNCTIONS_EMULATOR: "true" },
                { ...deployed, NODE_ENV: "test" },
                { ...deployed, FUNCTIONS_CONTROL_API: "true" },
            ]) {
                expect(
                    await loadServedHandler(
                        { broken__request__api: lazyOnRequest({}, broken as never) },
                        env,
                    ),
                ).to.equal(undefined)
            }
        })

        it("every export of the entry carries its loader (the platform checks them all at build)", function () {
            for (const [name, value] of Object.entries(entry)) {
                expect(
                    typeof (value as unknown as Record<string, unknown>)[LAZY_LOADER_PROPERTY],
                    name,
                ).to.equal("function")
            }
        })
    })
})
