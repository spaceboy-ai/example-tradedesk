import { GqlResolvers } from "../../../../generated/GraphqlResolverTypes.js"
import { projectService } from "../../../Services/Project/ProjectService.js"
import { buildSchemaForm } from "../../../Utils/SchemaForms.js"
import { memberOnly, RootFieldAuthorization, stateless } from "../../GraphqlAuthorization.js"

const descriptionOverride = {
    uiSchema: { "ui:widget": "textarea" },
}

export const projectSchemaFormResolvers: GqlResolvers = {
    Query: {
        projectCreateFormSchema: () => {
            return buildSchemaForm({
                baseSchemaKey: "CreateProjectFields",
                title: "Create Project",
                displayOrder: ["name", "description"],
                overrides: {
                    description: descriptionOverride,
                },
            })
        },

        projectUpdateFormSchema: async (_parent, { input }, context) => {
            const project = await projectService.getProjectForUpdate(input.objectId, await context.actor())
            return buildSchemaForm({
                baseSchemaKey: "UpdateProjectFields",
                title: "Update Project",
                displayOrder: ["name", "description", "doArchive"],
                overrides: {
                    description: descriptionOverride,
                    // Archiving is an explicit action, not a form field.
                    doArchive: { omit: true },
                },
                defaultData: {
                    name: project.name,
                    description: project.description ?? undefined,
                },
            })
        },
    },
}

/**
 * Who may call each root field (docs/authorization.md); enforced by the gate
 * in GraphqlServer.ts before any resolver here runs.
 */
export const projectSchemaFormAuthorization: RootFieldAuthorization = {
    Query: {
        projectCreateFormSchema: stateless(),
        projectUpdateFormSchema: memberOnly("projectService.getProjectForUpdate: OWNER or EDITOR"),
    },
}
