import { validatedEnv } from "../../Utils/Env.js"
import { RpcError } from "../../Utils/RpcError.js"
import {
    AI_GATEWAY_USAGE_EVENT,
    AiUsage,
    describeGatewayConfigurationError,
    gatewayUsageFromHeaders,
    parseGatewayUsage,
    providerTokenUsage,
} from "../AiGatewayProtocol.js"
import {
    OpenAiEmbeddingsRequest,
    OpenAiEmbeddingsResult,
    OpenAiFunctionCall,
    OpenAiModelTurn,
    OpenAiModelTurnCallbacks,
    OpenAiModelTurnRequest,
    OpenAiRealtimeClientSecret,
    OpenAiRealtimeSessionRequest,
    OpenAiWrapper,
} from "./OpenAiWrapper.js"

const OPENAI_API_BASE = "https://api.openai.com/v1"

/**
 * Where the wrapper sends its requests. The Responses-API protocol is
 * identical in both real modes; the endpoint is the only difference:
 *
 * - AI_MODE=openai:  api.openai.com with the account's own OPENAI_API_KEY;
 *   realtime client secrets mint at /realtime/client_secrets.
 * - AI_MODE=gateway: the platform's AI gateway (AI_GATEWAY_URL) with the
 *   per-environment AI_GATEWAY_TOKEN — keyless deploys, billed to the
 *   account's platform credits; the gateway's realtime mint route is
 *   /realtime/sessions.
 */
interface OpenAiEndpoint {
    baseUrl: string
    bearerToken: string
    realtimeSecretsPath: string
    /** True when calls go through the platform AI gateway (usage comes back with cost). */
    viaGateway: boolean
}

function resolveEndpoint(): OpenAiEndpoint {
    const env = validatedEnv()
    if (env.AI_MODE === "gateway") {
        const url = env.AI_GATEWAY_URL
        const token = env.AI_GATEWAY_TOKEN
        if (url === undefined || url === "" || token === undefined || token === "") {
            throw new RpcError(
                "FAILED_PRECONDITION",
                "AI_MODE=gateway needs AI_GATEWAY_URL and AI_GATEWAY_TOKEN (injected by the " +
                    "platform on deploy). Redeploy the environment, or run locally with " +
                    "AI_MODE=local (simulated assistant).",
            )
        }
        return {
            baseUrl: url.replace(/\/+$/, ""),
            bearerToken: token,
            realtimeSecretsPath: "/realtime/sessions",
            viaGateway: true,
        }
    }
    const apiKey = env.OPENAI_API_KEY
    if (apiKey === undefined || apiKey === "") {
        throw new RpcError(
            "FAILED_PRECONDITION",
            "OPENAI_API_KEY is not set. Connect an OpenAI key under Integrations and " +
                "redeploy, or run locally with AI_MODE=local (simulated assistant).",
        )
    }
    return {
        baseUrl: OPENAI_API_BASE,
        bearerToken: apiKey,
        realtimeSecretsPath: "/realtime/client_secrets",
        viaGateway: false,
    }
}

/**
 * The real OpenAI client, used when AI_MODE=openai (the account's own key
 * against api.openai.com) and AI_MODE=gateway (the platform's AI gateway
 * with a per-environment bearer token — same protocol, different endpoint;
 * see resolveEndpoint). Talks to the Responses API (streaming SSE) and the
 * Realtime client-secrets endpoint over raw fetch, mirroring the Stripe
 * wrapper's no-SDK approach. Credentials are injected by the platform at
 * deploy time when the deploy manifest declares the AI capability; locally
 * an OpenAI key can be set in firebase/functions/.env.local.
 */
export class OpenAiApiWrapper implements OpenAiWrapper {
    private readonly endpoint: OpenAiEndpoint

    constructor() {
        this.endpoint = resolveEndpoint()
    }

    async streamModelTurn(
        request: OpenAiModelTurnRequest,
        callbacks: OpenAiModelTurnCallbacks,
    ): Promise<OpenAiModelTurn> {
        const response = await fetch(`${this.endpoint.baseUrl}/responses`, {
            method: "POST",
            headers: {
                authorization: `Bearer ${this.endpoint.bearerToken}`,
                "content-type": "application/json",
            },
            body: JSON.stringify({
                model: request.model,
                instructions: request.instructions,
                input: request.input,
                tools: request.tools,
                previous_response_id: request.previousResponseId,
                reasoning: { effort: request.reasoningEffort, summary: "auto" },
                stream: true,
                store: true,
            }),
        })
        if (!response.ok || response.body === null) {
            const errorText = await response.text()
            throw openAiRequestError(errorText, response.status)
        }

        let responseId: string | undefined
        const functionCalls: OpenAiFunctionCall[] = []
        let gatewayUsage: AiUsage | undefined
        let providerUsage: AiUsage | undefined

        for await (const event of sseEvents(response.body)) {
            switch (event.type) {
                case "response.created":
                    responseId = stringAtPath(event, ["response", "id"])
                    if (responseId !== undefined) {
                        callbacks.onResponseCreated(responseId)
                    }
                    break
                case "response.output_text.delta": {
                    const delta = stringAtPath(event, ["delta"])
                    if (delta !== undefined) {
                        callbacks.onAssistantTextDelta(delta)
                    }
                    break
                }
                case "response.reasoning_summary_text.delta": {
                    const itemId = stringAtPath(event, ["item_id"])
                    const delta = stringAtPath(event, ["delta"])
                    if (itemId !== undefined && delta !== undefined) {
                        callbacks.onReasoningSummaryDelta(itemId, delta)
                    }
                    break
                }
                case "response.output_item.done": {
                    const item = event.item as Record<string, unknown> | undefined
                    if (item === undefined) {
                        break
                    }
                    if (item.type === "reasoning" && typeof item.id === "string") {
                        callbacks.onReasoningSummaryDone(item.id)
                    }
                    if (
                        item.type === "function_call" &&
                        typeof item.call_id === "string" &&
                        typeof item.name === "string"
                    ) {
                        const functionCall: OpenAiFunctionCall = {
                            callId: item.call_id,
                            name: item.name,
                            argumentsJson: typeof item.arguments === "string" ? item.arguments : "{}",
                        }
                        functionCalls.push(functionCall)
                        callbacks.onFunctionCallCreated(functionCall)
                    }
                    break
                }
                case "response.completed": {
                    const completed = event.response as
                        { model?: unknown; usage?: Record<string, unknown> | null } | null | undefined
                    providerUsage = providerTokenUsage(
                        "RESPONSES",
                        typeof completed?.model === "string" ? completed.model : request.model,
                        completed?.usage?.input_tokens,
                        completed?.usage?.output_tokens,
                    )
                    break
                }
                case AI_GATEWAY_USAGE_EVENT:
                    gatewayUsage = parseGatewayUsage(event.usage)
                    break
                case "response.failed":
                case "error": {
                    const message =
                        stringAtPath(event, ["response", "error", "message"]) ??
                        stringAtPath(event, ["error", "message"]) ??
                        stringAtPath(event, ["message"]) ??
                        "The model request failed."
                    throw new RpcError("UNAVAILABLE", `OpenAI: ${message}`)
                }
                default:
                    break
            }
        }

        if (responseId === undefined) {
            throw new RpcError("UNAVAILABLE", "OpenAI: the stream ended without a response id.")
        }
        // Through the gateway only its own report counts (it carries the cost
        // debited); on the account's own key the provider's token count is
        // all there is.
        const usage = this.endpoint.viaGateway ? gatewayUsage : providerUsage
        return { responseId, functionCalls, usage }
    }

    async createEmbeddings(request: OpenAiEmbeddingsRequest): Promise<OpenAiEmbeddingsResult> {
        // The same endpoint split as chat: api.openai.com/v1/embeddings on a
        // BYO key, or the platform gateway's /embeddings route (identical
        // protocol, per-environment bearer token) when AI_MODE=gateway.
        const response = await fetch(`${this.endpoint.baseUrl}/embeddings`, {
            method: "POST",
            headers: {
                authorization: `Bearer ${this.endpoint.bearerToken}`,
                "content-type": "application/json",
            },
            body: JSON.stringify({
                model: request.model,
                input: request.input,
                dimensions: request.dimensions,
            }),
        })
        if (!response.ok) {
            const errorText = await response.text()
            throw openAiRequestError(errorText, response.status)
        }
        const payload = (await response.json()) as {
            data?: { index?: number; embedding?: number[] }[]
            usage?: { prompt_tokens?: number }
        }
        const data = payload.data ?? []
        if (data.length !== request.input.length) {
            throw new RpcError(
                "UNAVAILABLE",
                `OpenAI: expected ${request.input.length} embeddings, got ${data.length}.`,
            )
        }
        const embeddings: number[][] = new Array<number[]>(data.length)
        for (const [position, item] of data.entries()) {
            if (!Array.isArray(item.embedding)) {
                throw new RpcError("UNAVAILABLE", "OpenAI: an embedding entry carried no vector.")
            }
            embeddings[item.index ?? position] = item.embedding
        }
        return {
            embeddings,
            inputTokens: payload.usage?.prompt_tokens ?? 0,
            usage: this.endpoint.viaGateway
                ? gatewayUsageFromHeaders(response.headers)
                : providerTokenUsage("EMBEDDINGS", request.model, payload.usage?.prompt_tokens, 0),
        }
    }

    async createRealtimeClientSecret(
        request: OpenAiRealtimeSessionRequest,
    ): Promise<OpenAiRealtimeClientSecret> {
        const response = await fetch(`${this.endpoint.baseUrl}${this.endpoint.realtimeSecretsPath}`, {
            method: "POST",
            headers: {
                authorization: `Bearer ${this.endpoint.bearerToken}`,
                "content-type": "application/json",
            },
            body: JSON.stringify({
                session: {
                    type: "realtime",
                    model: request.model,
                    instructions: request.instructions,
                    output_modalities: ["audio"],
                    audio: {
                        input: { format: { type: "audio/pcm", rate: 24000 } },
                        output: { format: { type: "audio/pcm", rate: 24000 }, voice: request.voice },
                    },
                },
            }),
        })
        if (!response.ok) {
            const errorText = await response.text().catch(() => "")
            throw new RpcError(
                "UNAVAILABLE",
                `OpenAI: ${
                    describeGatewayConfigurationError(response.status, errorText) ??
                    `realtime session failed with status ${response.status}.`
                }`,
            )
        }
        const payload = (await response.json()) as { value?: string; expires_at?: number }
        if (payload.value === undefined || payload.value === "") {
            throw new RpcError("UNAVAILABLE", "OpenAI: realtime session returned no client secret.")
        }
        return {
            clientSecret: payload.value,
            expiresAtSeconds: payload.expires_at,
            model: request.model,
            voice: request.voice,
        }
    }
}

/**
 * Parses an SSE byte stream into JSON event payloads. The Responses API sends
 * `event: <type>` + `data: <json>` records; the JSON carries its own `type`
 * field, so only data lines matter.
 */
async function* sseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<Record<string, unknown>> {
    const decoder = new TextDecoder()
    let buffer = ""
    const reader = body.getReader()
    try {
        while (true) {
            const { done, value } = await reader.read()
            if (done) {
                break
            }
            buffer += decoder.decode(value, { stream: true })
            let newlineIndex: number
            while ((newlineIndex = buffer.indexOf("\n")) >= 0) {
                const line = buffer.slice(0, newlineIndex).trim()
                buffer = buffer.slice(newlineIndex + 1)
                if (!line.startsWith("data:")) {
                    continue
                }
                const data = line.slice("data:".length).trim()
                if (data === "" || data === "[DONE]") {
                    continue
                }
                let parsed: unknown
                try {
                    parsed = JSON.parse(data)
                } catch {
                    continue
                }
                if (typeof parsed === "object" && parsed !== null) {
                    yield parsed as Record<string, unknown>
                }
            }
        }
    } finally {
        reader.releaseLock()
    }
}

function stringAtPath(object: Record<string, unknown>, path: string[]): string | undefined {
    let current: unknown = object
    for (const key of path) {
        if (typeof current !== "object" || current === null) {
            return undefined
        }
        current = (current as Record<string, unknown>)[key]
    }
    return typeof current === "string" ? current : undefined
}

function openAiRequestError(errorText: string, status: number): RpcError {
    const gatewayMessage = describeGatewayConfigurationError(status, errorText)
    return new RpcError("UNAVAILABLE", `OpenAI: ${gatewayMessage ?? extractErrorMessage(errorText, status)}`)
}

function extractErrorMessage(errorText: string, status: number): string {
    try {
        const parsed = JSON.parse(errorText) as { error?: { message?: string } }
        if (parsed.error?.message !== undefined) {
            return parsed.error.message
        }
    } catch {
        // Fall through to the generic message.
    }
    return `request failed with status ${status}.`
}
