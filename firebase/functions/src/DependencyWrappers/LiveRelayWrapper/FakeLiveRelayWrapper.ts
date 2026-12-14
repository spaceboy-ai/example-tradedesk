import { LiveRelayTarget, LiveRelayWrapper } from "./LiveRelayWrapper.js"

export type RecordedLiveRelayCall =
    | { kind: "publish"; publishKey: string; topic: string; data?: unknown }
    | { kind: "disconnectUser"; publishKey: string; userId: string }

/** Records relay calls instead of making them (tests). */
export class FakeLiveRelayWrapper implements LiveRelayWrapper {
    readonly calls: RecordedLiveRelayCall[] = []

    async publish(target: LiveRelayTarget, request: { topic: string; data?: unknown }): Promise<void> {
        this.calls.push({
            kind: "publish",
            publishKey: target.publishKey,
            topic: request.topic,
            ...(request.data === undefined ? {} : { data: request.data }),
        })
    }

    async disconnectUser(target: LiveRelayTarget, userId: string): Promise<void> {
        this.calls.push({ kind: "disconnectUser", publishKey: target.publishKey, userId })
    }

    clear(): void {
        this.calls.length = 0
    }
}
