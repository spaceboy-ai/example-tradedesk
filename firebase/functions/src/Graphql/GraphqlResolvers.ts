import { GqlResolvers } from "../../generated/GraphqlResolverTypes.js"
import { RootFieldAuthorization } from "./GraphqlAuthorization.js"
import { aiAuthorization, aiResolvers } from "./Resolvers/Ai/AiResolvers.js"
import { cfoAuthorization, cfoResolvers } from "./Resolvers/Cfo/CfoResolvers.js"
import { creditAuthorization, creditResolvers } from "./Resolvers/Credit/CreditResolvers.js"
import { driveAuthorization, driveResolvers } from "./Resolvers/Drive/DriveResolvers.js"
import { entryAuthorization, entryResolvers } from "./Resolvers/Entry/EntryResolvers.js"
import {
    entrySchemaFormAuthorization,
    entrySchemaFormResolvers,
} from "./Resolvers/Entry/EntrySchemaFormResolvers.js"
import { songsAuthorization, songsResolvers } from "./Resolvers/Songs/SongsResolvers.js"
import {
    songsSchemaFormAuthorization,
    songsSchemaFormResolvers,
} from "./Resolvers/Songs/SongsSchemaFormResolvers.js"
import { flowAuthorization, flowResolvers } from "./Resolvers/Flow/FlowResolvers.js"
import { interpretAuthorization, interpretResolvers } from "./Resolvers/Interpret/InterpretResolvers.js"
import { accountAuthorization, accountResolvers } from "./Resolvers/Identity/AccountResolvers.js"
import { jobsAuthorization, jobsResolvers } from "./Resolvers/Jobs/JobsResolvers.js"
import { marketAuthorization, marketResolvers } from "./Resolvers/Market/MarketResolvers.js"
import { userAuthorization, userResolvers } from "./Resolvers/Identity/UserResolvers.js"
import {
    userSchemaFormAuthorization,
    userSchemaFormResolvers,
} from "./Resolvers/Identity/UserSchemaFormResolvers.js"
import { paymentsAuthorization, paymentsResolvers } from "./Resolvers/Payments/PaymentsResolvers.js"
import { pitchAuthorization, pitchResolvers } from "./Resolvers/Pitch/PitchResolvers.js"
import { projectAuthorization, projectResolvers } from "./Resolvers/Project/ProjectResolvers.js"
import {
    projectSchemaFormAuthorization,
    projectSchemaFormResolvers,
} from "./Resolvers/Project/ProjectSchemaFormResolvers.js"
import { pushAuthorization, pushResolvers } from "./Resolvers/Push/PushResolvers.js"
import { quickBooksAuthorization, quickBooksResolvers } from "./Resolvers/QuickBooks/QuickBooksResolvers.js"
import { saasAuthorization, saasResolvers } from "./Resolvers/Saas/SaasResolvers.js"
import { shopAuthorization, shopResolvers } from "./Resolvers/Shop/ShopResolvers.js"
import { storageAuthorization, storageResolvers } from "./Resolvers/Storage/StorageResolvers.js"
import { idScalar, instantScalar } from "./Scalars.js"

/**
 * Merges every domain's resolvers into the single map that the Apollo server
 * is built from.
 */
export function getGraphqlResolvers(): GqlResolvers {
    const domainResolvers = [
        accountResolvers,
        userResolvers,
        userSchemaFormResolvers,
        projectResolvers,
        projectSchemaFormResolvers,
        shopResolvers,
        saasResolvers,
        paymentsResolvers,
        quickBooksResolvers,
        cfoResolvers,
        creditResolvers,
        flowResolvers,
        entryResolvers,
        entrySchemaFormResolvers,
        songsResolvers,
        songsSchemaFormResolvers,
        interpretResolvers,
        pitchResolvers,
        storageResolvers,
        driveResolvers,
        jobsResolvers,
        pushResolvers,
        aiResolvers,
        marketResolvers,
    ]

    const merged: GqlResolvers = {
        Id: idScalar,
        Instant: instantScalar,
        Query: {},
        Mutation: {},
    }

    for (const resolvers of domainResolvers) {
        for (const [typeName, typeResolvers] of Object.entries(resolvers)) {
            const existing = (merged as Record<string, unknown>)[typeName]
            ;(merged as Record<string, unknown>)[typeName] = {
                ...(typeof existing === "object" && existing !== null ? existing : {}),
                ...(typeResolvers as object),
            }
        }
    }

    return merged
}

/**
 * Every domain's root-field authorization rules, merged. A root field needs
 * an entry here to be reachable at all: register a new domain's
 * `xyzAuthorization` next to its resolvers above (docs/authorization.md).
 */
const domainAuthorizations: RootFieldAuthorization[] = [
    accountAuthorization,
    userAuthorization,
    userSchemaFormAuthorization,
    projectAuthorization,
    projectSchemaFormAuthorization,
    shopAuthorization,
    saasAuthorization,
    paymentsAuthorization,
    quickBooksAuthorization,
    cfoAuthorization,
    creditAuthorization,
    flowAuthorization,
    entryAuthorization,
    entrySchemaFormAuthorization,
    songsAuthorization,
    songsSchemaFormAuthorization,
    interpretAuthorization,
    pitchAuthorization,
    storageAuthorization,
    driveAuthorization,
    jobsAuthorization,
    pushAuthorization,
    aiAuthorization,
    marketAuthorization,
]

let mergedAuthorization: RootFieldAuthorization | undefined

export function getRootFieldAuthorization(): RootFieldAuthorization {
    if (mergedAuthorization === undefined) {
        const merged: Required<RootFieldAuthorization> = { Query: {}, Mutation: {} }
        for (const authorization of domainAuthorizations) {
            Object.assign(merged.Query, authorization.Query)
            Object.assign(merged.Mutation, authorization.Mutation)
        }
        mergedAuthorization = merged
    }
    return mergedAuthorization
}
