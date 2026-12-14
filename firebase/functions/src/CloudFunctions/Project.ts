import { fromBinary } from "@bufbuild/protobuf"
import { ProjectCreatedSchema } from "../../generated/Protobufs/base/project/v1/project_pb.js"
import type { MessagePublishedCloudEvent } from "../DependencyWrappers/PubSubWrapper/PubSubHandlerRegistry.js"
import { projectCreatedSubscriber } from "../Services/Project/ProjectCreatedSubscriber.js"

// Served by `project__message__created`, declared in src/index.ts: the entry
// subscribes it to the ProjectCreated topic and registers it (lazily) for
// the emulator and test PubSub wrappers' inline dispatch.
export async function handleProjectCreated(event: MessagePublishedCloudEvent): Promise<void> {
    const bytes = Buffer.from(event.data.message.data, "base64")
    const message = fromBinary(ProjectCreatedSchema, bytes)
    await projectCreatedSubscriber.handleProjectCreated(message)
}
