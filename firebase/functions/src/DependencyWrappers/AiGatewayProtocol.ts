/**
 * What the platform AI gateway (AI_MODE=gateway / ELEVENLABS_MODE=gateway)
 * adds on top of the provider protocols it proxies: a usage report on every
 * delivered response, and two refusals that mean "the platform is not set
 * up", not "your request or key is wrong". Shared by the OpenAI and
 * ElevenLabs wrappers.
 */

/** Gateway route a usage report describes. */
export type AiUsageEndpoint =
    "RESPONSES" | "EMBEDDINGS" | "REALTIME_SESSION" | "SPEECH_TO_TEXT" | "TEXT_TO_SPEECH"

/** Unit a usage report's `quantity` is counted in. */
export type AiUsageUnit = "TOKENS" | "CHARACTERS" | "AUDIO_BYTES" | "SESSIONS"

/**
 * What one model or speech call used. Through the gateway (`source:
 * "gateway"`) this is exactly what the platform metered and debited from the
 * account's credits. On the account's own provider key (`source:
 * "provider"`) only the provider's token counts are known: the provider
 * bills the account directly, so there is no cost.
 */
export interface AiUsage {
    source: "gateway" | "provider"
    endpoint: AiUsageEndpoint
    model: string
    unit: AiUsageUnit
    /** Billed quantity in `unit` (tokens in + out, characters, audio bytes, 1 session). */
    quantity: number
    inputTokens: number
    outputTokens: number
    /** Integer USD micros debited from platform credits; gateway only. */
    costMicros?: number
    /** costMicros in USD, for display; gateway only. */
    costUsd?: number
}

/** Response header carrying the usage report on non-streamed gateway responses. */
export const AI_GATEWAY_USAGE_HEADER = "x-spaceboy-usage"

/** SSE event (and data `type`) of the usage report that ends a streamed gateway response. */
export const AI_GATEWAY_USAGE_EVENT = "spaceboy.usage"

const ENDPOINTS: ReadonlySet<string> = new Set([
    "RESPONSES",
    "EMBEDDINGS",
    "REALTIME_SESSION",
    "SPEECH_TO_TEXT",
    "TEXT_TO_SPEECH",
])
const UNITS: ReadonlySet<string> = new Set(["TOKENS", "CHARACTERS", "AUDIO_BYTES", "SESSIONS"])

/**
 * Reads a gateway usage report (the header JSON, or the `usage` object of
 * the spaceboy.usage event). Anything missing or malformed gives undefined;
 * usage reporting never fails a call.
 */
export function parseGatewayUsage(value: unknown): AiUsage | undefined {
    let candidate = value
    if (typeof candidate === "string") {
        try {
            candidate = JSON.parse(candidate) as unknown
        } catch {
            return undefined
        }
    }
    if (typeof candidate !== "object" || candidate === null) {
        return undefined
    }
    const report = candidate as Record<string, unknown>
    const { endpoint, model, unit } = report
    if (typeof endpoint !== "string" || !ENDPOINTS.has(endpoint)) return undefined
    if (typeof unit !== "string" || !UNITS.has(unit)) return undefined
    if (typeof model !== "string") return undefined
    const quantity = finiteNumber(report.quantity)
    const inputTokens = finiteNumber(report.inputTokens)
    const outputTokens = finiteNumber(report.outputTokens)
    const costMicros = finiteNumber(report.costMicros)
    if (quantity === undefined || inputTokens === undefined || outputTokens === undefined) return undefined
    if (costMicros === undefined) return undefined
    return {
        source: "gateway",
        endpoint: endpoint as AiUsageEndpoint,
        model,
        unit: unit as AiUsageUnit,
        quantity,
        inputTokens,
        outputTokens,
        costMicros,
        costUsd: finiteNumber(report.costUsd) ?? costMicros / 1_000_000,
    }
}

/** The usage report on a non-streamed gateway response, or undefined. */
export function gatewayUsageFromHeaders(headers: Headers | undefined): AiUsage | undefined {
    try {
        const header = headers?.get(AI_GATEWAY_USAGE_HEADER)
        return header === null || header === undefined ? undefined : parseGatewayUsage(header)
    } catch {
        return undefined
    }
}

/** Token usage reported by the provider itself (own key: no cost known). */
export function providerTokenUsage(
    endpoint: AiUsageEndpoint,
    model: string,
    inputTokens: unknown,
    outputTokens: unknown,
): AiUsage | undefined {
    const input = finiteNumber(inputTokens)
    const output = outputTokens === undefined ? 0 : finiteNumber(outputTokens)
    if (input === undefined || output === undefined) {
        return undefined
    }
    return {
        source: "provider",
        endpoint,
        model,
        unit: "TOKENS",
        quantity: input + output,
        inputTokens: input,
        outputTokens: output,
    }
}

/**
 * Plain wording for the gateway's own configuration refusals, or undefined
 * for any other error. 503 `gateway_not_configured` (the platform has no
 * provider key for this route) and 502 `upstream_key_rejected` (the
 * provider refused the platform's key) both mean the platform side is not
 * set up for this environment: nothing the app sent is wrong.
 */
export function describeGatewayConfigurationError(status: number, bodyText: string): string | undefined {
    let code: unknown
    let message: unknown
    try {
        const parsed = JSON.parse(bodyText) as { error?: { code?: unknown; message?: unknown } }
        code = parsed.error?.code
        message = parsed.error?.message
    } catch {
        return undefined
    }
    if (code !== "gateway_not_configured" && code !== "upstream_key_rejected") {
        return undefined
    }
    const detail = typeof message === "string" && message !== "" ? ` Gateway: ${message}` : ""
    return (
        `the platform's AI gateway is not set up for this environment (${status} ${code}); ` +
        `this is not a problem with your request or your key.${detail}`
    )
}

function finiteNumber(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined
}
