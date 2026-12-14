import { GqlResolvers } from "../../../../generated/GraphqlResolverTypes.js"
import { userService } from "../../../Services/Identity/UserService.js"
import { buildSchemaForm } from "../../../Utils/SchemaForms.js"
import { memberOnly, operatorOnly, RootFieldAuthorization } from "../../GraphqlAuthorization.js"

export const userSchemaFormResolvers: GqlResolvers = {
    Query: {
        userCreateFormSchema: () => {
            return buildSchemaForm({
                baseSchemaKey: "CreateUserFields",
                title: "Create User",
                displayOrder: ["accountId", "email", "displayName"],
            })
        },

        userUpdateFormSchema: async (_parent, { input }, context) => {
            const user = await userService.getUserForActor(input.objectId, await context.actor())
            return buildSchemaForm({
                baseSchemaKey: "UpdateUserFields",
                title: "Update User",
                // The avatar is set by the Settings upload flow (storage
                // kernel), never typed as a raw id.
                overrides: { avatarUploadId: { omit: true } },
                defaultData: {
                    displayName: user.displayName,
                    status: user.status,
                },
            })
        },
    },
}

/**
 * Who may call each root field (docs/authorization.md); enforced by the gate
 * in GraphqlServer.ts before any resolver here runs.
 */
export const userSchemaFormAuthorization: RootFieldAuthorization = {
    Query: {
        userCreateFormSchema: operatorOnly(),
        userUpdateFormSchema: memberOnly("userService.getUserForActor: your own user, or an operator"),
    },
}
