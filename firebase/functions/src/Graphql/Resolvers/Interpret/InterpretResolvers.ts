import { GqlResolvers } from "../../../../generated/GraphqlResolverTypes.js"
import { interpretService } from "../../../Services/Interpret/InterpretService.js"
import { RpcError } from "../../../Utils/RpcError.js"
import { memberOnly, RootFieldAuthorization } from "../../GraphqlAuthorization.js"

export const interpretResolvers: GqlResolvers = {
    Mutation: {
        interpretDocument: async (_parent, { input }, context) => {
            const userId = context.principal?.userId
            if (userId === undefined) {
                throw new RpcError(
                    "UNAUTHENTICATED",
                    "Interpreting a document requires an authenticated user.",
                )
            }
            return await interpretService.interpretDocument({ userId, uploadId: input.uploadId })
        },
    },
}

/**
 * Who may call each root field (docs/authorization.md); enforced by the gate
 * in GraphqlServer.ts before any resolver here runs.
 */
export const interpretAuthorization: RootFieldAuthorization = {
    Mutation: {
        interpretDocument: memberOnly("interpretService.interpretDocument reads the upload as its owner", {
            guests: true,
        }),
    },
}
