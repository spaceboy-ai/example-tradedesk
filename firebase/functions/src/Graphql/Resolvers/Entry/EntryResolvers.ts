import { GqlResolvers } from "../../../../generated/GraphqlResolverTypes.js"
import { entryService } from "../../../Services/Entry/EntryService.js"
import { RootFieldAuthorization, workspaceShared } from "../../GraphqlAuthorization.js"

// APP-WIDE EXAMPLE: every signed-in user of the app (anyone who signs up)
// sees and edits this one workbook. Do not copy it for data that belongs to
// a person or a team: follow docs/adding-a-domain.md (Notes, then "Shared
// data") instead.
//
// Every Entry operation is authenticated by the execution-level gate in
// GraphqlServer.ts (layer 1 of docs/authorization.md): none of these root
// fields are in the public sets, so no resolver here can be reached
// anonymously. The workbook is workspace-global, so no per-resource check
// (layer 2) applies.
export const entryResolvers: GqlResolvers = {
    Query: {
        entryFields: async () => {
            return await entryService.listEntryFields()
        },

        entryRecords: async (_parent, { input }) => {
            return await entryService.listEntryRecords({
                connection: input.connection,
                filters: input.filters,
            })
        },
    },

    Mutation: {
        createEntryField: async (_parent, { input }) => {
            return await entryService.createEntryField({
                idempotencyKey: input.idempotencyKey,
                fields: input.fields,
            })
        },

        updateEntryField: async (_parent, { input }) => {
            return await entryService.updateEntryField({
                objectId: input.objectId,
                idempotencyKey: input.idempotencyKey,
                fields: input.fields,
            })
        },

        deleteEntryField: async (_parent, { input }) => {
            await entryService.deleteEntryField({ objectId: input.objectId })
            return true
        },

        createEntryRecord: async (_parent, { input }) => {
            return await entryService.createEntryRecord({
                idempotencyKey: input.idempotencyKey,
                fields: input.fields,
            })
        },

        updateEntryRecord: async (_parent, { input }) => {
            return await entryService.updateEntryRecord({
                objectId: input.objectId,
                idempotencyKey: input.idempotencyKey,
                fields: input.fields,
            })
        },

        deleteEntryRecord: async (_parent, { input }) => {
            await entryService.deleteEntryRecord({ objectId: input.objectId })
            return true
        },
    },

    EntryField: {
        options: (field) => field.options ?? undefined,
        createdTime: (field) => field.rowCreatedAt,
    },

    EntryRecord: {
        // The wire shape is the JSON encoding of the jsonb cells column.
        valuesJson: (record) => JSON.stringify(record.values),
        createdTime: (record) => record.rowCreatedAt,
        updatedTime: (record) => record.rowUpdatedAt,
    },
}

/**
 * Who may call each root field (docs/authorization.md); enforced by the gate
 * in GraphqlServer.ts before any resolver here runs.
 */
export const entryAuthorization: RootFieldAuthorization = {
    Query: {
        entryFields: workspaceShared(
            "APP-WIDE demo: every signed-in user of the app sees this one workbook. Team data uses accountData().",
            {
                guests: true,
            },
        ),
        entryRecords: workspaceShared(
            "APP-WIDE demo: every signed-in user of the app sees this one workbook. Team data uses accountData().",
            {
                guests: true,
            },
        ),
    },
    Mutation: {
        createEntryField: workspaceShared(
            "APP-WIDE demo: every signed-in user of the app sees this one workbook. Team data uses accountData().",
            {
                guests: true,
            },
        ),
        updateEntryField: workspaceShared(
            "APP-WIDE demo: every signed-in user of the app sees this one workbook. Team data uses accountData().",
            {
                guests: true,
            },
        ),
        deleteEntryField: workspaceShared(
            "APP-WIDE demo: every signed-in user of the app sees this one workbook. Team data uses accountData().",
            {
                guests: true,
            },
        ),
        createEntryRecord: workspaceShared(
            "APP-WIDE demo: every signed-in user of the app sees this one workbook. Team data uses accountData().",
            {
                guests: true,
            },
        ),
        updateEntryRecord: workspaceShared(
            "APP-WIDE demo: every signed-in user of the app sees this one workbook. Team data uses accountData().",
            {
                guests: true,
            },
        ),
        deleteEntryRecord: workspaceShared(
            "APP-WIDE demo: every signed-in user of the app sees this one workbook. Team data uses accountData().",
            {
                guests: true,
            },
        ),
    },
}
