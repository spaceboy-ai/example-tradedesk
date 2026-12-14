import { GqlResolvers } from "../../../../generated/GraphqlResolverTypes.js"
import { projectMembershipService } from "../../../Services/Project/ProjectMembershipService.js"
import { projectService } from "../../../Services/Project/ProjectService.js"
import { RpcError } from "../../../Utils/RpcError.js"
import { memberOnly, ownData, RootFieldAuthorization } from "../../GraphqlAuthorization.js"

export const projectResolvers: GqlResolvers = {
    Query: {
        project: async (_parent, { id }, context) => {
            return await projectService.getProjectForActor(id, await context.actor())
        },

        projects: async (_parent, { input }, context) => {
            return await projectService.listProjects({
                actor: await context.actor(),
                connection: input.connection,
                filters: input.filters,
            })
        },
    },

    Mutation: {
        createProject: async (_parent, { input }, context) => {
            const userId = context.principal?.userId
            if (userId === undefined) {
                throw new RpcError("UNAUTHENTICATED", "Creating a project requires an authenticated user.")
            }
            return await projectService.createProject({
                idempotencyKey: input.idempotencyKey,
                createdByUserId: userId,
                fields: input.fields,
            })
        },

        updateProject: async (_parent, { input }, context) => {
            const userId = context.principal?.userId
            if (userId === undefined) {
                throw new RpcError("UNAUTHENTICATED", "Updating a project requires an authenticated user.")
            }
            return await projectService.updateProject({
                objectId: input.objectId,
                idempotencyKey: input.idempotencyKey,
                actingUserId: userId,
                fields: input.fields,
            })
        },

        addProjectMember: async (_parent, { input }, context) => {
            return await projectMembershipService.addProjectMember({
                actor: await context.actor(),
                idempotencyKey: input.idempotencyKey,
                fields: input.fields,
            })
        },

        updateProjectMember: async (_parent, { input }, context) => {
            const userId = context.principal?.userId
            if (userId === undefined) {
                throw new RpcError(
                    "UNAUTHENTICATED",
                    "Changing a member's role requires an authenticated user.",
                )
            }
            return await projectMembershipService.updateProjectMember({
                objectId: input.objectId,
                idempotencyKey: input.idempotencyKey,
                actingUserId: userId,
                fields: input.fields,
            })
        },

        removeProjectMember: async (_parent, { input }, context) => {
            const userId = context.principal?.userId
            if (userId === undefined) {
                throw new RpcError("UNAUTHENTICATED", "Removing a member requires an authenticated user.")
            }
            await projectMembershipService.removeProjectMember({
                objectId: input.objectId,
                actingUserId: userId,
            })
            return true
        },
    },

    Project: {
        // Field resolvers hydrate relations via per-request dataloaders; the
        // parent row only carries ids.
        createdBy: async (project, _args, context) => {
            return await context.userDataloader.load(project.createdByUserId)
        },
        memberships: async (project, _args, context) => {
            // Through the grouped loader, not getMembershipsForProject:
            // a page of N projects resolves memberships in one query.
            return await context.projectMembershipsDataloader.load(project.id)
        },
        createdTime: (project) => project.rowCreatedAt,
        archivedAt: (project) => project.archivedAt ?? undefined,
        description: (project) => project.description ?? undefined,
    },

    ProjectMembership: {
        user: async (membership, _args, context) => {
            return await context.userDataloader.load(membership.userId)
        },
        project: async (membership, _args, context) => {
            return await context.projectDataloader.load(membership.projectId)
        },
        createdTime: (membership) => membership.rowCreatedAt,
    },
}

/**
 * Who may call each root field (docs/authorization.md); enforced by the gate
 * in GraphqlServer.ts before any resolver here runs.
 */
export const projectAuthorization: RootFieldAuthorization = {
    Query: {
        project: memberOnly("projectService.getProjectForActor: any project role"),
        projects: ownData(),
    },
    Mutation: {
        createProject: ownData(),
        updateProject: memberOnly("projectService.updateProject: OWNER or EDITOR"),
        addProjectMember: memberOnly("projectMembershipService.addProjectMember: OWNER"),
        updateProjectMember: memberOnly("projectMembershipService.updateProjectMember: OWNER"),
        removeProjectMember: memberOnly("projectMembershipService.removeProjectMember: OWNER"),
    },
}
