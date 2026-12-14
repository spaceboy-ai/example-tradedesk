import { GqlResolvers } from "../../../../generated/GraphqlResolverTypes.js"
import { accountService } from "../../../Services/Identity/AccountService.js"
import { operatorOnly, RootFieldAuthorization } from "../../GraphqlAuthorization.js"

export const accountResolvers: GqlResolvers = {
    Query: {
        accounts: async (_parent, { input }) => {
            return await accountService.listAccounts({
                connection: input.connection,
                filters: input.filters,
            })
        },
    },

    Mutation: {
        createAccount: async (_parent, { input }) => {
            return await accountService.createAccount({
                idempotencyKey: input.idempotencyKey,
                fields: input.fields,
            })
        },
    },

    Account: {
        createdTime: (account) => account.rowCreatedAt,
    },
}

/**
 * Who may call each root field (docs/authorization.md); enforced by the gate
 * in GraphqlServer.ts before any resolver here runs.
 */
export const accountAuthorization: RootFieldAuthorization = {
    Query: {
        accounts: operatorOnly(),
    },
    Mutation: {
        createAccount: operatorOnly(),
    },
}
