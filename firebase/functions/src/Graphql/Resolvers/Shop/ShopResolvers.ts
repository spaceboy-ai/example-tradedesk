import { GqlResolvers } from "../../../../generated/GraphqlResolverTypes.js"
import { shopService } from "../../../Services/Shop/ShopService.js"
import { publicField, RootFieldAuthorization } from "../../GraphqlAuthorization.js"

/**
 * Shop resolvers: the storefront exemplar over the payments kernel. Every
 * operation here is public (buyers are anonymous); the execution-level gate
 * allows them via publicQueryRootFields / publicMutationRootFields in
 * GraphqlServer.ts. The shop resolves products from its own server-side
 * catalog and delegates checkout to the kernel (see ShopService).
 */
export const shopResolvers: GqlResolvers = {
    Query: {
        shopProduct: () => {
            return shopService.getProduct()
        },

        shopProducts: () => {
            return shopService.getProducts()
        },
    },

    Mutation: {
        createCheckoutSession: async (_parent, { input }) => {
            return await shopService.createCheckoutSession({
                idempotencyKey: input.idempotencyKey,
                fields: input.fields,
            })
        },
    },
}

/**
 * Who may call each root field (docs/authorization.md); enforced by the gate
 * in GraphqlServer.ts before any resolver here runs.
 */
export const shopAuthorization: RootFieldAuthorization = {
    Query: {
        shopProduct: publicField("The catalog is the storefront."),
        shopProducts: publicField("The catalog is the storefront."),
    },
    Mutation: {
        createCheckoutSession: publicField("Buyers never sign in; prices are server-side."),
    },
}
