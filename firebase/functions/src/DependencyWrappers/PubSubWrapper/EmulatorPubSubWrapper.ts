import { checkArgument } from "../../Utils/RpcError.js"
import { getRegisteredPubSubHandler } from "./PubSubHandlerRegistry.js"
import { PubSubWrapper } from "./PubSubWrapper.js"

export * from "./PubSubHandlerRegistry.js"

/**
 * Emulator implementation: dispatches to the registered handler inline.
 * Awaiting publishBytes therefore awaits the complete downstream processing.
 */
export class EmulatorPubSubWrapper implements PubSubWrapper {
    public async publishBytes(topicName: string, bytes: Uint8Array): Promise<void> {
        const handler = getRegisteredPubSubHandler(topicName)
        checkArgument(handler !== undefined, `No message handler is registered for topic ${topicName}`)

        await handler({
            data: {
                message: {
                    data: Buffer.from(bytes).toString("base64"),
                },
            },
        })
    }
}
