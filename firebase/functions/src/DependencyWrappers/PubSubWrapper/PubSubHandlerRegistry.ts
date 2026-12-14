// The in-process registry of PubSub message handlers. Dependency-free on
// purpose: the function entry (src/index.ts) registers lazy dispatchers here
// at load, and must not pull in the PubSub client or the GraphQL stack.

// The subset of a PubSub CloudEvent that message handlers consume.
export type MessagePublishedCloudEvent = {
    data: {
        message: {
            data: string // base64-encoded protobuf bytes
        }
    }
}

export type PubSubHandler = (event: MessagePublishedCloudEvent) => Promise<void>

const handlersByTopicName = new Map<string, PubSubHandler>()

/**
 * The function entry registers every message handler here at load (lazily:
 * the handler module loads on the first dispatch). The emulator wrapper (and
 * the test harness's TestPubSubWrapper) dispatch published messages to these
 * handlers inline, so event-driven flows work end-to-end without a PubSub
 * emulator.
 */
export function registerPubSubHandler(topicName: string, handler: PubSubHandler): void {
    handlersByTopicName.set(topicName, handler)
}

export function getRegisteredPubSubHandler(topicName: string): PubSubHandler | undefined {
    return handlersByTopicName.get(topicName)
}
