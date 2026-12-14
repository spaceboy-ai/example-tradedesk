import type { MessagePublishedCloudEvent } from "../DependencyWrappers/PubSubWrapper/PubSubHandlerRegistry.js"
import { deadLetterService } from "../Services/Messages/DeadLetterService.js"

/**
 * Served by `messages__message__dead_letter`, declared in src/index.ts on the
 * dead-letter topic with retry off: never retry dead letter consumption; the
 * topic retains messages for manual replay after the underlying bug is fixed.
 */
export async function handleDeadLetter(event: MessagePublishedCloudEvent): Promise<void> {
    deadLetterService.log(event)
}
