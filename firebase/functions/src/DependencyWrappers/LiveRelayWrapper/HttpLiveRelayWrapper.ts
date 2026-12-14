import { LiveRelayTarget, LiveRelayWrapper } from "./LiveRelayWrapper.js"

/** A relay call that has not answered in this time is abandoned (logged, never thrown). */
const RELAY_TIMEOUT_MS = 3000

/** The real relay over HTTPS. Logs never include the key or the data. */
export class HttpLiveRelayWrapper implements LiveRelayWrapper {
    async publish(target: LiveRelayTarget, request: { topic: string; data?: unknown }): Promise<void> {
        const body =
            request.data === undefined
                ? { topic: request.topic }
                : { topic: request.topic, data: request.data }
        await this.post(target, "/publish", body, `publish ${request.topic}`)
    }

    async disconnectUser(target: LiveRelayTarget, userId: string): Promise<void> {
        await this.post(target, "/control", { action: "disconnectUser", userId }, "disconnectUser")
    }

    private async post(target: LiveRelayTarget, route: string, body: object, what: string): Promise<void> {
        try {
            const response = await fetch(`${target.url}${route}`, {
                method: "POST",
                headers: {
                    authorization: `Bearer ${target.publishKey}`,
                    "content-type": "application/json",
                },
                // A string body, so fetch sends Content-Length (the relay refuses chunked bodies).
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
            })
            if (!response.ok) {
                const code = await relayErrorCode(response)
                console.warn(`[Live] relay refused ${what}: HTTP ${response.status}${code ? ` ${code}` : ""}`)
            }
        } catch (error) {
            console.warn(
                `[Live] relay unreachable for ${what}: ${error instanceof Error ? error.message : String(error)}`,
            )
        }
    }
}

/** The relay's refusal code (`{error: {code}}`), if it sent one. */
async function relayErrorCode(response: Response): Promise<string | undefined> {
    try {
        const json = (await response.json()) as { error?: { code?: unknown } }
        return typeof json.error?.code === "string" ? json.error.code.slice(0, 64) : undefined
    } catch {
        return undefined
    }
}
