import fs from "node:fs"
import path from "node:path"
import {
    ApolloServer,
    ApolloServerPlugin,
    GraphQLRequestContextExecutionDidStart,
    GraphQLRequestExecutionListener,
    GraphQLRequestListener,
} from "@apollo/server"
import { expressMiddleware } from "@apollo/server/express4"
import cors from "cors"
import DataLoader from "dataloader"
import express, { Express } from "express"
import { GraphQLFormattedError, OperationTypeNode, SelectionNode } from "graphql"
import { Account } from "../Data/Identity/Account.js"
import { User } from "../Data/Identity/User.js"
import { Project } from "../Data/Project/Project.js"
import { ProjectMembership } from "../Data/Project/ProjectMembership.js"
import {
    assertAccessTokenAllowsOperation,
    credentialMayActAsOperator,
} from "../Services/Identity/AccessTokenService.js"
import { accountService } from "../Services/Identity/AccountService.js"
import { operatorService } from "../Services/Identity/OperatorService.js"
import { principalService } from "../Services/Identity/PrincipalService.js"
import { requestClientFor } from "../Services/Identity/RequestClient.js"
import { userService } from "../Services/Identity/UserService.js"
import { projectMembershipService } from "../Services/Project/ProjectMembershipService.js"
import { projectService } from "../Services/Project/ProjectService.js"
import { Upload } from "../Data/Storage/Upload.js"
import { storageConfig } from "../Services/Storage/StorageConfig.js"
import { storageService } from "../Services/Storage/StorageService.js"
import { validatedEnv } from "../Utils/Env.js"
import { orderedBatchLoad, orderedGroupLoad } from "../Utils/DataLoaderUtils.js"
import { Actor, Principal } from "../Utils/Principal.js"
import { asRequestLevelAuthError, RpcError } from "../Utils/RpcError.js"
import { authorizeRootFields, isPublicSelection, RootOperationType } from "./GraphqlAuthorization.js"
import { getGraphqlResolvers, getRootFieldAuthorization } from "./GraphqlResolvers.js"

/**
 * The context passed to every GraphQL resolver: the authenticated principal
 * plus per-request dataloaders. The loaders are created fresh per request so
 * their caches never leak across requests, and they delegate to service batch
 * methods so resolvers never touch the database directly.
 */
export class GraphqlRequestContext {
    readonly principal: Principal | undefined
    /**
     * The request's Origin header (a browser page's origin), or undefined
     * (native apps, scripts, tests). liveTicket binds tickets to it.
     */
    readonly requestOrigin: string | undefined

    readonly accountDataloader: DataLoader<string, Account>
    readonly userDataloader: DataLoader<string, User>
    readonly projectDataloader: DataLoader<string, Project>
    /** One-to-many: a project id loads its memberships ([] when none). */
    readonly projectMembershipsDataloader: DataLoader<string, ProjectMembership[]>
    /** Upload rows for domains that bind them (drive entries' files/thumbs). */
    readonly uploadDataloader: DataLoader<string, Upload>

    private actorPromise: Promise<Actor> | undefined

    /**
     * Who the services act for on this request: the principal's application
     * user plus whether they are an operator (resolved once per request).
     * Resolvers pass it to service methods that decide per-resource access.
     */
    actor(): Promise<Actor> {
        this.actorPromise ??= operatorService.isOperator(this.principal).then((isOperator) => ({
            userId: this.principal?.userId,
            // A non-operator access token never acts as an operator, even
            // if a customised OperatorService says otherwise.
            isOperator: isOperator && credentialMayActAsOperator(this.principal),
        }))
        return this.actorPromise
    }

    constructor(principal: Principal | undefined, request?: { origin?: string }) {
        this.principal = principal
        this.requestOrigin = request?.origin
        this.accountDataloader = orderedBatchLoad((ids) => accountService.orderedBatchLoadAccountsByIds(ids))
        this.userDataloader = orderedBatchLoad((ids) => userService.orderedBatchLoadUsersByIds(ids))
        this.projectDataloader = orderedBatchLoad((ids) => projectService.orderedBatchLoadProjectsByIds(ids))
        this.projectMembershipsDataloader = orderedGroupLoad((projectIds) =>
            projectMembershipService.orderedBatchLoadMembershipsByProjectIds(projectIds),
        )
        this.uploadDataloader = orderedBatchLoad((ids) => storageService.orderedBatchLoadUploadsByIds(ids))
    }
}

export type BaseApolloServer = ApolloServer<GraphqlRequestContext>

interface PendingGraphqlServer {
    apolloServer: BaseApolloServer
}

/**
 * The GraphQL SDL is the source of truth at /Graphql in the repo root;
 * prebuild.sh copies it into generated/Graphql so it ships with the deploy.
 */
function loadTypeDefs(): string {
    const graphqlDir = path.resolve(process.cwd(), "generated", "Graphql")
    return collectSdlFiles(graphqlDir)
        .map((file) => fs.readFileSync(file, "utf8"))
        .join("\n")
}

function collectSdlFiles(dir: string): string[] {
    return fs
        .readdirSync(dir, { withFileTypes: true })
        .flatMap((entry) => {
            const fullPath = path.join(dir, entry.name)
            if (entry.isDirectory()) return collectSdlFiles(fullPath)
            return entry.name.endsWith(".gql") ? [fullPath] : []
        })
        .sort()
}

function formatError(formattedError: GraphQLFormattedError): GraphQLFormattedError {
    // Keep extensions.code (RpcError statuses surface there) but never leak
    // stack traces to clients.
    const extensions = { ...formattedError.extensions }
    delete extensions.stacktrace
    return { ...formattedError, extensions }
}

/**
 * Partially constructs the GraphQL server. Tests execute operations against
 * the returned Apollo server directly (executeOperation with an explicit
 * contextValue); production wraps it in Express via buildGraphqlExpressApp.
 */
export function buildPendingGraphqlServer(): PendingGraphqlServer {
    const apolloServer: BaseApolloServer = new ApolloServer({
        typeDefs: loadTypeDefs(),
        resolvers: getGraphqlResolvers(),
        plugins: [authorizationPlugin],
        introspection: true,
        includeStacktraceInErrorResponses: true,
        formatError,
    })
    return { apolloServer }
}

/**
 * Layer 1 of the two-layer authorization model (see docs/authorization.md):
 * every operation is gated before any resolver runs, on the rule each root
 * field declares (GraphqlAuthorization.ts; the rules live next to each
 * domain's resolvers and are merged by getRootFieldAuthorization).
 *
 * - No principal: only operations whose every root field is declared
 *   publicField(...) (or is introspection) run; anything else is
 *   UNAUTHENTICATED.
 * - Signed in: each root field's rule is enforced (guests, operators,
 *   workspace-shared data), and a field with NO declared rule is refused, so
 *   a new field can never be reachable by omission.
 *
 * Layer 2 - per-resource checks like project membership - lives in the
 * services. To change who reaches a field, change its declared rule; never
 * weaken the gate itself.
 */
const authorizationPlugin: ApolloServerPlugin<GraphqlRequestContext> = {
    requestDidStart: async () => authorizationRequestListener,

    // Errors thrown from executionDidStart surface as opaque "Internal server
    // error" unless rethrown here; this workaround keeps the RpcError's
    // UNAUTHENTICATED code visible to clients. See
    // https://github.com/apollographql/apollo-server/issues/7278#issuecomment-1370386723.
    unexpectedErrorProcessingRequest: async ({ error }) => {
        throw error
    },
}

const authorizationRequestListener: GraphQLRequestListener<GraphqlRequestContext> = {
    async executionDidStart(
        requestContext: GraphQLRequestContextExecutionDidStart<GraphqlRequestContext>,
    ): Promise<GraphQLRequestExecutionListener<GraphqlRequestContext> | void> {
        await authorizeExecution(requestContext)
    },
}

async function authorizeExecution(
    requestContext: GraphQLRequestContextExecutionDidStart<GraphqlRequestContext>,
): Promise<void> {
    const operationType = rootOperationType(requestContext)
    // A read-only personal access token is refused on every mutation, public
    // ones included, before any other rule (AccessTokenService).
    assertAccessTokenAllowsOperation(requestContext.contextValue.principal, operationType)
    const fieldNames = rootFieldNames(requestContext)
    const authorization = getRootFieldAuthorization()
    if (operationType !== undefined && isPublicSelection(authorization, operationType, fieldNames)) {
        return
    }
    const principal = requestContext.contextValue.principal
    if (principal === undefined) {
        // Request-level: the HTTP response is 401 with this error as its
        // JSON body, not Apollo's default 500 for a failed request.
        throw new RpcError("UNAUTHENTICATED", "This operation requires an authenticated caller.", {
            requestLevel: true,
        })
    }
    if (operationType === undefined) {
        throw new RpcError("PERMISSION_DENIED", "Subscriptions are not served.", { requestLevel: true })
    }
    await authorizeRootFields({
        authorization,
        operationType,
        fieldNames,
        principal,
        isOperator: async () => (await requestContext.contextValue.actor()).isOperator,
    })
}

function rootOperationType(
    requestContext: GraphQLRequestContextExecutionDidStart<GraphqlRequestContext>,
): RootOperationType | undefined {
    switch (requestContext.operation.operation) {
        case OperationTypeNode.QUERY:
            return "Query"
        case OperationTypeNode.MUTATION:
            return "Mutation"
        default:
            return undefined
    }
}

function rootFieldNames(
    requestContext: GraphQLRequestContextExecutionDidStart<GraphqlRequestContext>,
): Set<string> {
    const fieldNames = new Set<string>()
    const fragmentSelectionsByName = new Map<string, readonly SelectionNode[]>()
    for (const definition of requestContext.document.definitions) {
        if (definition.kind === "FragmentDefinition") {
            fragmentSelectionsByName.set(definition.name.value, definition.selectionSet.selections)
        }
    }
    addFieldNamesFromSelections(
        requestContext.operation.selectionSet.selections,
        fieldNames,
        fragmentSelectionsByName,
    )
    return fieldNames
}

function addFieldNamesFromSelections(
    selections: readonly SelectionNode[],
    fieldNames: Set<string>,
    fragmentSelectionsByName: Map<string, readonly SelectionNode[]>,
): void {
    for (const selection of selections) {
        if (selection.kind === "Field") {
            fieldNames.add(selection.name.value)
            continue
        }
        if (selection.kind === "InlineFragment") {
            addFieldNamesFromSelections(
                selection.selectionSet.selections,
                fieldNames,
                fragmentSelectionsByName,
            )
            continue
        }
        if (selection.kind === "FragmentSpread") {
            const fragmentSelections = fragmentSelectionsByName.get(selection.name.value)
            if (fragmentSelections !== undefined) {
                addFieldNamesFromSelections(fragmentSelections, fieldNames, fragmentSelectionsByName)
            }
        }
    }
}

/**
 * Builds the Express app that graphql__request__api serves. Authentication
 * happens here: the Bearer token is verified and the principal hydrated
 * before any resolver runs.
 */
export function buildGraphqlExpressApp(): Express {
    const { apolloServer } = buildPendingGraphqlServer()
    apolloServer.startInBackgroundHandlingStartupErrorsByLoggingAndFailingAllRequests()

    const expressApp = express()
    expressApp.use(
        cors<cors.CorsRequest>(),
        // writeFile carries file bytes base64 inside the JSON body (~4/3
        // inflation plus the operation document), so the limit derives from
        // the storage kernel's cap instead of the 100kb body-parser default.
        express.json({ limit: Math.ceil(storageConfig.maxSizeBytes * (4 / 3)) + 1024 * 1024 }),
        expressMiddleware(apolloServer, {
            context: async ({ req }) => {
                // Fail fast with an actionable message when env is misconfigured.
                validatedEnv()
                try {
                    // readOnlyEnforced: authorizeExecution refuses a
                    // read-only access token's mutations. client: an
                    // access token's use records the caller's IP and
                    // User-Agent.
                    const principal = await principalService.principalFromAuthorizationHeader(
                        req.headers.authorization,
                        { readOnlyEnforced: true, client: requestClientFor(req) },
                    )
                    const origin = req.headers.origin
                    return new GraphqlRequestContext(principal, {
                        origin: typeof origin === "string" ? origin : undefined,
                    })
                } catch (error) {
                    // An invalid or expired bearer token answers 401 (403 for
                    // a refused one) with the JSON error body, not 500.
                    throw asRequestLevelAuthError(error)
                }
            },
        }),
    )
    return expressApp
}
