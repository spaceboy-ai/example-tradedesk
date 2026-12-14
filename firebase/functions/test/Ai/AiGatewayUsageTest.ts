import { expect } from "chai"
import sinon from "sinon"
import { ElevenLabsApiWrapper } from "../../src/DependencyWrappers/ElevenLabsWrapper/index.js"
import {
    OpenAiApiWrapper,
    OpenAiModelTurnCallbacks,
    OpenAiModelTurnRequest,
} from "../../src/DependencyWrappers/OpenAiWrapper/index.js"
import { resetValidatedEnvForTests } from "../../src/Utils/Env.js"

const GATEWAY_URL = "https://gateway.test.example/ai_gateway__request__api"
const gatewayEnv = {
    AI_MODE: "gateway",
    ELEVENLABS_MODE: "gateway",
    AI_GATEWAY_URL: GATEWAY_URL,
    AI_GATEWAY_TOKEN: "v1.fake.gateway-token",
}
const ownKeyEnv = {
    AI_MODE: "openai",
    ELEVENLABS_MODE: "elevenlabs",
    OPENAI_API_KEY: "fake-openai-key",
    ELEVENLABS_API_KEY: "fake-elevenlabs-key",
}

const gatewayUsage = {
    endpoint: "RESPONSES",
    model: "gpt-5-mini",
    unit: "TOKENS",
    quantity: 30,
    inputTokens: 20,
    outputTokens: 10,
    costMicros: 125,
    costUsd: 0.000125,
}

/** Runs a block with env overrides (undefined deletes), resetting the validated-env cache around it. */
async function withEnv<T>(
    overrides: Record<string, string | undefined>,
    block: () => Promise<T>,
): Promise<T> {
    const originals = new Map(Object.keys(overrides).map((name) => [name, process.env[name]]))
    for (const [name, value] of Object.entries(overrides)) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
    }
    resetValidatedEnvForTests()
    try {
        return await block()
    } finally {
        for (const [name, original] of originals) {
            if (original === undefined) delete process.env[name]
            else process.env[name] = original
        }
        resetValidatedEnvForTests()
    }
}

function sse(records: { event?: string; data: unknown }[]): Response {
    const body = records
        .map(
            (record) =>
                `${record.event ? `event: ${record.event}\n` : ""}data: ${JSON.stringify(record.data)}\n\n`,
        )
        .join("")
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })
}

const turnRequest: OpenAiModelTurnRequest = {
    model: "gpt-5-mini",
    instructions: "Be brief.",
    input: [{ role: "user", content: "Hi" }],
    tools: [],
    reasoningEffort: "low",
}

const quietCallbacks: OpenAiModelTurnCallbacks = {
    onResponseCreated: () => undefined,
    onReasoningSummaryDelta: () => undefined,
    onReasoningSummaryDone: () => undefined,
    onAssistantTextDelta: () => undefined,
    onFunctionCallCreated: () => undefined,
}

const completedEvent = {
    type: "response.completed",
    response: { id: "resp_1", model: "gpt-5-mini", usage: { input_tokens: 20, output_tokens: 10 } },
}

describe("AI gateway usage and errors", function () {
    describe("OpenAI streamModelTurn", function () {
        it("returns the gateway's spaceboy.usage report, cost included", async function () {
            sinon
                .stub(globalThis, "fetch")
                .resolves(
                    sse([
                        { data: { type: "response.created", response: { id: "resp_1" } } },
                        { data: completedEvent },
                        { event: "spaceboy.usage", data: { type: "spaceboy.usage", usage: gatewayUsage } },
                    ]),
                )
            const turn = await withEnv(gatewayEnv, () =>
                new OpenAiApiWrapper().streamModelTurn(turnRequest, quietCallbacks),
            )
            expect(turn.responseId).to.equal("resp_1")
            expect(turn.usage).to.deep.equal({ source: "gateway", ...gatewayUsage })
        })

        it("falls back to response.completed tokens (no cost) on the account's own key", async function () {
            sinon
                .stub(globalThis, "fetch")
                .resolves(
                    sse([
                        { data: { type: "response.created", response: { id: "resp_1" } } },
                        { data: completedEvent },
                    ]),
                )
            const turn = await withEnv(ownKeyEnv, () =>
                new OpenAiApiWrapper().streamModelTurn(turnRequest, quietCallbacks),
            )
            expect(turn.usage).to.deep.equal({
                source: "provider",
                endpoint: "RESPONSES",
                model: "gpt-5-mini",
                unit: "TOKENS",
                quantity: 30,
                inputTokens: 20,
                outputTokens: 10,
            })
        })

        it("leaves usage undefined when the gateway's report is missing or malformed", async function () {
            const fetchStub = sinon.stub(globalThis, "fetch")
            fetchStub.onFirstCall().resolves(
                sse([
                    { data: { type: "response.created", response: { id: "resp_1" } } },
                    { data: completedEvent },
                    {
                        event: "spaceboy.usage",
                        data: { type: "spaceboy.usage", usage: { endpoint: "NOPE" } },
                    },
                ]),
            )
            fetchStub
                .onSecondCall()
                .resolves(sse([{ data: { type: "response.created", response: { id: "resp_2" } } }]))
            await withEnv(gatewayEnv, async () => {
                const wrapper = new OpenAiApiWrapper()
                const malformed = await wrapper.streamModelTurn(turnRequest, quietCallbacks)
                expect(malformed.usage).to.equal(undefined)
                const missing = await wrapper.streamModelTurn(turnRequest, quietCallbacks)
                expect(missing.responseId).to.equal("resp_2")
                expect(missing.usage).to.equal(undefined)
            })
        })
    })

    describe("OpenAI createEmbeddings", function () {
        const embeddingsBody = { data: [{ index: 0, embedding: [0.1, 0.2] }], usage: { prompt_tokens: 4 } }

        it("reads the x-spaceboy-usage header and keeps the existing fields", async function () {
            const usage = {
                ...gatewayUsage,
                endpoint: "EMBEDDINGS",
                model: "text-embedding-3-small",
                outputTokens: 0,
            }
            sinon
                .stub(globalThis, "fetch")
                .resolves(
                    Response.json(embeddingsBody, { headers: { "x-spaceboy-usage": JSON.stringify(usage) } }),
                )
            const result = await withEnv(gatewayEnv, () =>
                new OpenAiApiWrapper().createEmbeddings({
                    model: "text-embedding-3-small",
                    input: ["hello"],
                    dimensions: 2,
                }),
            )
            expect(result.embeddings).to.deep.equal([[0.1, 0.2]])
            expect(result.inputTokens).to.equal(4)
            expect(result.usage).to.deep.equal({ source: "gateway", ...usage })
        })

        it("ignores an unparseable header", async function () {
            sinon
                .stub(globalThis, "fetch")
                .resolves(Response.json(embeddingsBody, { headers: { "x-spaceboy-usage": "{not json" } }))
            const result = await withEnv(gatewayEnv, () =>
                new OpenAiApiWrapper().createEmbeddings({
                    model: "text-embedding-3-small",
                    input: ["hello"],
                    dimensions: 2,
                }),
            )
            expect(result.embeddings).to.have.length(1)
            expect(result.usage).to.equal(undefined)
        })
    })

    describe("gateway configuration refusals", function () {
        function refusal(status: number, code: string): Response {
            return Response.json(
                { error: { http_code: status, code, message: "AI_GATEWAY_OPENAI_API_KEY is not set." } },
                { status },
            )
        }

        it("says 503 gateway_not_configured is the platform's setup, not the caller's key", async function () {
            sinon.stub(globalThis, "fetch").resolves(refusal(503, "gateway_not_configured"))
            await withEnv(gatewayEnv, async () => {
                const error = await new OpenAiApiWrapper().streamModelTurn(turnRequest, quietCallbacks).then(
                    () => undefined,
                    (caught: unknown) => caught as Error,
                )
                expect(error?.message).to.contain("not set up for this environment")
                expect(error?.message).to.contain("gateway_not_configured")
                expect(error?.message).to.contain("not a problem with your request or your key")
            })
        })

        it("says the same for 502 upstream_key_rejected on speech", async function () {
            sinon.stub(globalThis, "fetch").resolves(refusal(502, "upstream_key_rejected"))
            await withEnv(gatewayEnv, async () => {
                const error = await new ElevenLabsApiWrapper()
                    .textToSpeech({ text: "Hi", voiceId: "voice1", modelId: "eleven_multilingual_v2" })
                    .then(
                        () => undefined,
                        (caught: unknown) => caught as Error,
                    )
                expect(error?.message).to.contain("upstream_key_rejected")
                expect(error?.message).to.contain("not set up for this environment")
            })
        })
    })

    describe("ElevenLabs", function () {
        it("returns usage from the header on text-to-speech and speech-to-text", async function () {
            const ttsUsage = { ...gatewayUsage, endpoint: "TEXT_TO_SPEECH", unit: "CHARACTERS", quantity: 2 }
            const sttUsage = { ...gatewayUsage, endpoint: "SPEECH_TO_TEXT", unit: "AUDIO_BYTES", quantity: 3 }
            const fetchStub = sinon.stub(globalThis, "fetch")
            fetchStub.onFirstCall().resolves(
                new Response(new Uint8Array([1, 2, 3]), {
                    headers: { "content-type": "audio/mpeg", "x-spaceboy-usage": JSON.stringify(ttsUsage) },
                }),
            )
            fetchStub
                .onSecondCall()
                .resolves(
                    Response.json(
                        { text: "hello" },
                        { headers: { "x-spaceboy-usage": JSON.stringify(sttUsage) } },
                    ),
                )
            await withEnv(gatewayEnv, async () => {
                const wrapper = new ElevenLabsApiWrapper()
                const speech = await wrapper.textToSpeech({
                    text: "Hi",
                    voiceId: "voice1",
                    modelId: "eleven_multilingual_v2",
                })
                expect([...speech.audio]).to.deep.equal([1, 2, 3])
                expect(speech.usage?.unit).to.equal("CHARACTERS")
                expect(speech.usage?.costMicros).to.equal(125)
                const transcript = await wrapper.speechToText({
                    audio: Buffer.from([9]),
                    mimeType: "audio/webm",
                    fileName: "speech.webm",
                })
                expect(transcript.text).to.equal("hello")
                expect(transcript.usage?.endpoint).to.equal("SPEECH_TO_TEXT")
            })
        })

        const timestampsPayload = {
            audio_base64: Buffer.from([7, 8]).toString("base64"),
            alignment: {
                characters: ["H", "i"],
                character_start_times_seconds: [0, 0.1],
                character_end_times_seconds: [0.1, 0.25],
            },
            normalized_alignment: {
                characters: ["H", "i"],
                character_start_times_seconds: [0, 0.1],
                character_end_times_seconds: [0.1, 0.25],
            },
        }

        it("speaks with timestamps through the gateway", async function () {
            const fetchStub = sinon.stub(globalThis, "fetch").resolves(Response.json(timestampsPayload))
            const result = await withEnv(gatewayEnv, () =>
                new ElevenLabsApiWrapper().textToSpeechWithTimestamps("voice 1", {
                    text: "Hi",
                    model_id: "eleven_multilingual_v2",
                }),
            )
            const [url, init] = fetchStub.firstCall.args as [string, RequestInit]
            expect(url).to.equal(`${GATEWAY_URL}/text-to-speech/voice%201/with-timestamps`)
            expect((init.headers as Record<string, string>).authorization).to.equal(
                `Bearer ${gatewayEnv.AI_GATEWAY_TOKEN}`,
            )
            expect(JSON.parse(init.body as string)).to.deep.equal({
                text: "Hi",
                model_id: "eleven_multilingual_v2",
            })
            expect([...result.audio]).to.deep.equal([7, 8])
            expect(result.mimeType).to.equal("audio/mpeg")
            expect(result.alignment).to.deep.equal([
                { character: "H", startSeconds: 0, endSeconds: 0.1 },
                { character: "i", startSeconds: 0.1, endSeconds: 0.25 },
            ])
            expect(result.normalizedAlignment).to.have.length(2)
            expect(result.usage).to.equal(undefined)
        })

        it("speaks with timestamps on the account's own key", async function () {
            const fetchStub = sinon.stub(globalThis, "fetch").resolves(Response.json(timestampsPayload))
            const result = await withEnv(ownKeyEnv, () =>
                new ElevenLabsApiWrapper().textToSpeechWithTimestamps("voice1", { text: "Hi" }),
            )
            const [url, init] = fetchStub.firstCall.args as [string, RequestInit]
            expect(url).to.equal("https://api.elevenlabs.io/v1/text-to-speech/voice1/with-timestamps")
            expect((init.headers as Record<string, string>)["xi-api-key"]).to.equal(
                ownKeyEnv.ELEVENLABS_API_KEY,
            )
            expect(result.alignment).to.have.length(2)
        })
    })
})
