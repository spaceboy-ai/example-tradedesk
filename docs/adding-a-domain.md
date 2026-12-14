# Adding a Domain

A complete worked example: a **Notes** domain with one table, a service, a GraphQL type with a list query and create/update/delete mutations, backend-built forms, a blackbox test and a signed-in page. Every file is listed; the code is the code that was run. Substitute your own entity for `Note`/`notes`.

Notes are private to their author. When several people must see the same rows (a family's tasks, a restaurant's bookings), build the same files and apply "Shared data" at the end: the rows belong to the account, and people join it by invitation.

When this doc and the Identity/Project exemplars disagree, the exemplars win: `firebase/functions/src/Services/Identity/`, `firebase/functions/src/Services/Project/`, `web/app/src/View/QueryView/Pages/Users/`.

## The file list

Create (12 files):

| File                                                                               | What it is                                |
| ---------------------------------------------------------------------------------- | ----------------------------------------- |
| `firebase/functions/migrations/<UTC timestamp>__create_notes.sql` (new)            | The table (SQL is the source of truth)    |
| `firebase/functions/src/Data/Notes/Note.ts` (new)                                  | Drizzle mirror of the table + zod schemas |
| `firebase/functions/src/Data/NotesDatabase.ts` (new)                               | The domain's database handle              |
| `firebase/functions/src/Services/Notes/NotesService.ts` (new)                      | Business rules and ownership checks       |
| `firebase/functions/src/Services/Notes/index.ts` (new)                             | Re-exports the service                    |
| `Graphql/Core/Notes/Notes.gql` (new)                                               | Type, connection and inputs               |
| `firebase/functions/src/Graphql/Resolvers/Notes/NotesResolvers.ts` (new)           | Query, mutation and field resolvers       |
| `firebase/functions/src/Graphql/Resolvers/Notes/NotesSchemaFormResolvers.ts` (new) | The create/edit forms                     |
| `firebase/functions/test/Notes/NotesTest.ts` (new)                                 | Blackbox tests through GraphQL            |
| `web/app/src/Graphql/Operations/Gql/Notes.ts` (new)                                | Client operations (codegen input)         |
| `web/app/src/View/Notes/NotesViewModel.ts` (new)                                   | The page's data and actions               |
| `web/app/src/View/Notes/NotesColumns.tsx` (new)                                    | The table columns                         |

Edit (6 seam files):

| File                                                            | The edit                                         |
| --------------------------------------------------------------- | ------------------------------------------------ |
| `firebase/functions/src/Data/TablePrefix.ts`                    | Register the row-id prefix: `notes: "note"`      |
| `Graphql/Core/Schema.gql`                                       | Add the root fields to `Query` and `Mutation`    |
| `firebase/functions/graphql-codegen.yaml`                       | Add a `mappers` entry for `Note`                 |
| `firebase/functions/src/Graphql/Resolvers/PartiallyResolved.ts` | Export `PartiallyResolvedNote`                   |
| `firebase/functions/src/Graphql/GraphqlResolvers.ts`            | Import and list the two resolver maps            |
| `repobot.project.json`                                          | Add the page as a `dashboard.destinations` entry |

Written for you: `npm run codegen` regenerates `firebase/functions/generated/` and `web/app/src/generated/`; `npm run scaffold:ia` creates `web/app/src/View/Notes/NotesPage.tsx` (new), which you then replace, and wires the route and sidebar entry inside the `<ia:…>` blocks of `App.tsx`, `Router.ts` and `shellNavSections.tsx`. Commit all of it.

Skip the two mapper edits (`graphql-codegen.yaml`, `PartiallyResolved.ts`) and the backend does not compile: without a mapper, codegen expects resolvers to return the full GraphQL shape (nested `author`, `createdTime`) instead of the database row.

## 1. Migration (SQL first)

`firebase/functions/migrations/20261126T120000__create_notes.sql` (new). The name is `<UTC timestamp YYYYMMDDTHHMMSS>__<what>.sql`; migrations apply in name order and are never edited after they ship. Every table has a text `id`, `row_created_at` and `row_updated_at`; enums are `text` with a `CHECK`.

```sql
-- Notes domain: short notes a signed-in user keeps.
-- Matches src/Data/Notes/Note.ts exactly.

CREATE TABLE notes (
    id text PRIMARY KEY,
    row_created_at timestamptz NOT NULL DEFAULT now(),
    row_updated_at timestamptz NOT NULL DEFAULT now(),
    author_user_id text NOT NULL,
    title text NOT NULL,
    body text
);

CREATE INDEX notes_author_user_id_idx ON notes (author_user_id);
```

## 2. Drizzle table (the TypeScript mirror)

`firebase/functions/src/Data/Notes/Note.ts` (new). It must match the SQL exactly: columns, nullability, indexes, constraints. CI runs a drift check (`firebase/functions/scripts/drift-check.sh`) that fails on any difference. `baseTable` adds `id`, `rowCreatedAt` and `rowUpdatedAt`.

```ts
import { index, text } from "drizzle-orm/pg-core"
import { createInsertSchema } from "drizzle-zod"
import { baseTable } from "../BaseTable.js"

/** A short note owned by the user who wrote it. */
export const notesTable = baseTable(
    "notes",
    {
        // A plain id, not a foreign key: users live in the Identity domain's
        // database module, and domains never join across each other.
        authorUserId: text("author_user_id").notNull(),
        title: text("title").notNull(),
        body: text("body"),
    },
    (table) => [index("notes_author_user_id_idx").on(table.authorUserId)],
)

export type Note = typeof notesTable.$inferSelect
export type NewNote = typeof notesTable.$inferInsert

export const noteInsertSchema = createInsertSchema(notesTable, {
    title: (schema) => schema.trim().min(1).max(200),
    body: (schema) => schema.trim().min(1).optional(),
}).omit({ id: true, rowCreatedAt: true, rowUpdatedAt: true })

export const noteUpdateSchema = noteInsertSchema.omit({ authorUserId: true }).partial()
```

`firebase/functions/src/Data/NotesDatabase.ts` (new). Every domain owns one database module; raw SQL helpers for the domain go here, never in the service.

```ts
import { createDomainDatabase } from "./BaseDatabase.js"
import { idempotencyKeysTable } from "./IdempotencyKeys.js"
import { notesTable } from "./Notes/Note.js"

// The Notes domain's database handle. Shares the common pool today; can be
// pointed at a dedicated database later without touching services or resolvers.
export const notesDb = createDomainDatabase({
    notesTable,
    idempotencyKeysTable,
})

export type NotesDatabase = typeof notesDb
```

In `firebase/functions/src/Data/TablePrefix.ts` add the id prefix (ids look like `note_…`); `baseTable("notes", …)` does not compile until the table name is registered here:

```ts
    // Notes
    notes: "note",
```

## 3. Service

`firebase/functions/src/Services/Notes/NotesService.ts` (new). A class with a singleton export and request-object methods. Validation is the drizzle-zod schema, creates go through `idempotentInsertAndGet`, failures are `RpcError` (never `Error`), and "who may do this" is checked here, not in the resolver.

```ts
import { eq, ilike } from "drizzle-orm"
import { Note, noteInsertSchema, notesTable, noteUpdateSchema } from "../../Data/Notes/Note.js"
import { notesDb } from "../../Data/NotesDatabase.js"
import {
    ConnectionParameters,
    getRowByIdOrThrow,
    idempotentInsertAndGet,
    listRows,
    ListRowsResult,
    updateRowReturning,
} from "../../Data/Utils/index.js"
import { RpcError } from "../../Utils/RpcError.js"

/**
 * Notes are private to their author. Every method takes the calling user's
 * id and enforces ownership here (layer 2 of docs/authorization.md); the
 * resolvers only pass the principal through.
 */
class NotesService {
    async listNotes(request: ListNotesRequest): Promise<ListRowsResult<Note>> {
        const search = request.filters?.search?.trim()
        return await listRows(notesDb, notesTable, request.connection, {
            filters: [
                eq(notesTable.authorUserId, request.requestingUserId),
                search != null && search.length > 0 ? ilike(notesTable.title, `%${search}%`) : undefined,
            ],
            sortColumnKeys: ["title", "rowCreatedAt", "rowUpdatedAt"],
        })
    }

    async getNoteByIdOrThrow(request: GetNoteRequest): Promise<Note> {
        const note = await getRowByIdOrThrow(notesDb, notesTable, request.noteId)
        if (note.authorUserId !== request.requestingUserId) {
            throw new RpcError("PERMISSION_DENIED", "Only the note's author may access it.")
        }
        return note
    }

    async createNote(request: CreateNoteRequest): Promise<Note> {
        const newNote = noteInsertSchema.parse({
            authorUserId: request.requestingUserId,
            title: request.fields.title,
            body: request.fields.body ?? null,
        })
        return await idempotentInsertAndGet(notesDb, notesTable, newNote, request.idempotencyKey)
    }

    async updateNote(request: UpdateNoteRequest): Promise<Note> {
        await this.getNoteByIdOrThrow({
            noteId: request.objectId,
            requestingUserId: request.requestingUserId,
        })
        const updateValue = noteUpdateSchema.parse({
            title: request.fields.title ?? undefined,
            body: request.fields.body,
        })
        return await updateRowReturning(notesDb, notesTable, request.objectId, updateValue)
    }

    async deleteNote(request: DeleteNoteRequest): Promise<void> {
        await this.getNoteByIdOrThrow({
            noteId: request.objectId,
            requestingUserId: request.requestingUserId,
        })
        await notesDb.delete(notesTable).where(eq(notesTable.id, request.objectId))
    }
}

export const notesService = new NotesService()

export interface ListNotesRequest {
    requestingUserId: string
    connection: ConnectionParameters
    filters?: { search?: string | null } | null
}

export interface GetNoteRequest {
    requestingUserId: string
    noteId: string
}

export interface CreateNoteRequest {
    requestingUserId: string
    idempotencyKey: string
    fields: { title: string; body?: string | null }
}

export interface UpdateNoteRequest {
    requestingUserId: string
    objectId: string
    idempotencyKey: string
    fields: { title?: string | null; body?: string | null }
}

export interface DeleteNoteRequest {
    requestingUserId: string
    objectId: string
}
```

`firebase/functions/src/Services/Notes/index.ts` (new):

```ts
export { notesService } from "./NotesService.js"
```

## 4. GraphQL schema

`Graphql/Core/Notes/Notes.gql` (new). List queries are connections (`nodes` + `pageInfo`); creates and updates take `{ idempotencyKey, fields }`. The `Create…Fields`/`Update…Fields` input names matter: the forms in step 6 are built from them.

```graphql
# Notes domain: short notes private to the signed-in user who wrote them.

type Note {
    id: Id!
    title: String!
    body: String
    author: User!
    createdTime: Instant!
    updatedTime: Instant!
}

type NoteConnection {
    nodes: [Note]!
    pageInfo: PageInfo!
}

input NoteConnectionInput {
    filters: NoteConnectionFilters
    connection: ConnectionInput!
}

input NoteConnectionFilters {
    "Case-insensitive substring match on the title."
    search: String
}

input CreateNoteInput {
    idempotencyKey: String!
    fields: CreateNoteFields!
}

input CreateNoteFields {
    title: String!
    body: String
}

input UpdateNoteInput {
    objectId: Id!
    idempotencyKey: String!
    fields: UpdateNoteFields!
}

input UpdateNoteFields {
    title: String
    body: String
}

input DeleteNoteInput {
    objectId: Id!
}
```

Codegen picks up every `.gql` file under `Graphql/Core/` by itself. In `Graphql/Core/Schema.gql` add only the root fields; each needs an authorization rule (step 5).

```graphql
type Query {
    notes(input: NoteConnectionInput!): NoteConnection!
    note(id: Id!): Note!
    noteCreateFormSchema: SchemaForm!
    noteUpdateFormSchema(input: SchemaFormUpdateInput!): SchemaForm!
    # …existing fields
}

type Mutation {
    createNote(input: CreateNoteInput!): Note!
    updateNote(input: UpdateNoteInput!): Note!
    deleteNote(input: DeleteNoteInput!): Boolean!
    # …existing fields
}
```

## 5. Resolvers

Two mapper edits first. In `firebase/functions/graphql-codegen.yaml`, under `mappers:`

```yaml
Note: "../src/Graphql/Resolvers/PartiallyResolved.js#PartiallyResolvedNote"
```

and in `firebase/functions/src/Graphql/Resolvers/PartiallyResolved.ts`:

```ts
import { Note } from "../../Data/Notes/Note.js"

export type PartiallyResolvedNote = Note
```

Now run `npm run codegen`.

`firebase/functions/src/Graphql/Resolvers/Notes/NotesResolvers.ts` (new). Root resolvers call the service and return rows; the `Note` field resolvers map row columns to schema fields and load relations through the per-request dataloaders on the context. Resolvers never touch the database.

```ts
import { GqlResolvers } from "../../../../generated/GraphqlResolverTypes.js"
import { notesService } from "../../../Services/Notes/index.js"
import { RpcError } from "../../../Utils/RpcError.js"
import { GraphqlRequestContext } from "../../GraphqlServer.js"

// The execution-level gate in GraphqlServer.ts enforces the rules declared
// in notesAuthorization below before any resolver runs (layer 1 of
// docs/authorization.md). Notes are per-user, so every operation also needs
// the caller's application user; the ownership check itself (layer 2) is in
// NotesService.
function requireUserId(context: GraphqlRequestContext): string {
    const userId = context.principal?.userId
    if (userId === undefined) {
        throw new RpcError("UNAUTHENTICATED", "Notes require an authenticated user.")
    }
    return userId
}

export const notesResolvers: GqlResolvers = {
    Query: {
        notes: async (_parent, { input }, context) => {
            return await notesService.listNotes({
                requestingUserId: requireUserId(context),
                connection: input.connection,
                filters: input.filters,
            })
        },

        note: async (_parent, { id }, context) => {
            return await notesService.getNoteByIdOrThrow({
                requestingUserId: requireUserId(context),
                noteId: id,
            })
        },
    },

    Mutation: {
        createNote: async (_parent, { input }, context) => {
            return await notesService.createNote({
                requestingUserId: requireUserId(context),
                idempotencyKey: input.idempotencyKey,
                fields: input.fields,
            })
        },

        updateNote: async (_parent, { input }, context) => {
            return await notesService.updateNote({
                requestingUserId: requireUserId(context),
                objectId: input.objectId,
                idempotencyKey: input.idempotencyKey,
                fields: input.fields,
            })
        },

        deleteNote: async (_parent, { input }, context) => {
            await notesService.deleteNote({
                requestingUserId: requireUserId(context),
                objectId: input.objectId,
            })
            return true
        },
    },

    // Field resolvers map row columns to schema fields and hydrate relations
    // through the per-request dataloaders; the parent is the database row.
    Note: {
        body: (note) => note.body ?? undefined,
        author: async (note, _args, context) => {
            return await context.userDataloader.load(note.authorUserId)
        },
        createdTime: (note) => note.rowCreatedAt,
        updatedTime: (note) => note.rowUpdatedAt,
    },
}
```

## 6. Forms (built by the backend)

`firebase/functions/src/Graphql/Resolvers/Notes/NotesSchemaFormResolvers.ts` (new). The web app renders these with no form code of its own (`docs/forms.md`).

```ts
import { GqlResolvers } from "../../../../generated/GraphqlResolverTypes.js"
import { notesService } from "../../../Services/Notes/index.js"
import { RpcError } from "../../../Utils/RpcError.js"
import { buildSchemaForm } from "../../../Utils/SchemaForms.js"

const bodyOverride = {
    uiSchema: { "ui:widget": "textarea" },
}

// The create/edit forms are built here from the GraphQL input types; the web
// app renders them with no form code of its own (docs/forms.md).
export const notesSchemaFormResolvers: GqlResolvers = {
    Query: {
        noteCreateFormSchema: () => {
            return buildSchemaForm({
                baseSchemaKey: "CreateNoteFields",
                title: "Add note",
                displayOrder: ["title", "body"],
                overrides: { body: bodyOverride },
            })
        },

        noteUpdateFormSchema: async (_parent, { input }, context) => {
            const userId = context.principal?.userId
            if (userId === undefined) {
                throw new RpcError("UNAUTHENTICATED", "Notes require an authenticated user.")
            }
            const note = await notesService.getNoteByIdOrThrow({
                requestingUserId: userId,
                noteId: input.objectId,
            })
            return buildSchemaForm({
                baseSchemaKey: "UpdateNoteFields",
                title: "Edit note",
                displayOrder: ["title", "body"],
                overrides: { body: bodyOverride },
                defaultData: { title: note.title, body: note.body ?? undefined },
            })
        },
    },
}
```

Register both maps in `firebase/functions/src/Graphql/GraphqlResolvers.ts`:

```ts
import { notesAuthorization, notesResolvers } from "./Resolvers/Notes/NotesResolvers.js"
import {
    notesSchemaFormAuthorization,
    notesSchemaFormResolvers,
} from "./Resolvers/Notes/NotesSchemaFormResolvers.js"

const domainResolvers = [
    // …existing entries
    notesResolvers,
    notesSchemaFormResolvers,
]

const domainAuthorizations: RootFieldAuthorization[] = [
    // …existing entries
    notesAuthorization,
    notesSchemaFormAuthorization,
]
```

Each resolver file exports the rule for every root field it adds
(`docs/authorization.md`). A field without one is refused by the gate and
fails `test/Graphql/RootFieldAuthorizationTest.ts`. For per-user notes:

```ts
import { memberOnly, ownData, RootFieldAuthorization, stateless } from "../../GraphqlAuthorization.js"

export const notesAuthorization: RootFieldAuthorization = {
    Query: {
        notes: ownData(),
        note: memberOnly("notesService: the note's owner"),
    },
    Mutation: {
        createNote: ownData(),
        updateNote: memberOnly("notesService: the note's owner"),
        deleteNote: memberOnly("notesService: the note's owner"),
    },
}
```

(`notesSchemaFormAuthorization` likewise: `stateless()` for the create form,
`memberOnly(...)` for the update form, which reads the note.)

`npm --workspace firebase/functions run build` should now compile.

## 7. Backend test

`firebase/functions/test/Notes/NotesTest.ts` (new). Tests go through GraphQL as a signed-in user (`asUser`); each runs in a transaction that is rolled back. Run with an explicit test database (`docs/testing.md`, Running): `npm run migrate:test`, then `npm test`.

```ts
import { expect } from "chai"
import { GqlNote, GqlNoteConnection } from "../../generated/GraphqlResolverTypes.js"
import { buildCreateUserFields, buildCreateUserInput } from "../Utils/Factories/UserFactory.js"
import { newIdempotencyKey } from "../Utils/Factories/RandomValues.js"
import { asUser, executeGql, executeGqlAt, firstGqlError } from "../Utils/Gql/GqlUtils.js"
import { addDefaults } from "../Utils/TestContext.js"

const noteFields = `id title body author { id } createdTime updatedTime`

const createNoteMutation = `mutation CreateNote($input: CreateNoteInput!) {
    createNote(input: $input) { ${noteFields} }
}`

const notesQuery = `query Notes($input: NoteConnectionInput!) {
    notes(input: $input) { nodes { ${noteFields} } pageInfo { hasNextPage } }
}`

const newestFirst = { pagination: { first: 10 }, sort: [{ fieldName: "rowCreatedAt", direction: "desc" }] }

// Blackbox through GraphQL, as the signed-in user (asUser). Each test runs in
// a transaction that is rolled back, so nothing leaks between tests.
describe("Notes", function () {
    it("creates a note and lists it for its author only", async function () {
        await addDefaults(this, ["account", "user"])
        const author = this.defaults.user!
        const stranger = await this.identityHelper.createAndGetUser(
            buildCreateUserInput({ fields: buildCreateUserFields({ accountId: this.defaults.account!.id }) }),
        )

        const created = await executeGqlAt<GqlNote>(
            this.apolloServer,
            createNoteMutation,
            {
                input: {
                    idempotencyKey: newIdempotencyKey(),
                    fields: { title: "  Buy milk ", body: "Oat." },
                },
            },
            "createNote",
            asUser(author),
        )
        expect(created.id).to.match(/^note_/)
        expect(created.title).to.equal("Buy milk")
        expect(created.author.id).to.equal(author.id)

        const mine = await executeGqlAt<GqlNoteConnection>(
            this.apolloServer,
            notesQuery,
            { input: { connection: newestFirst } },
            "notes",
            asUser(author),
        )
        expect(mine.nodes.map((note) => note?.id)).to.deep.equal([created.id])

        const theirs = await executeGqlAt<GqlNoteConnection>(
            this.apolloServer,
            notesQuery,
            { input: { connection: newestFirst } },
            "notes",
            asUser(stranger),
        )
        expect(theirs.nodes).to.have.length(0)

        const refused = await executeGql(
            this.apolloServer,
            `mutation DeleteNote($input: DeleteNoteInput!) { deleteNote(input: $input) }`,
            { input: { objectId: created.id } },
            asUser(stranger),
        )
        expect(firstGqlError(refused).code).to.equal("PERMISSION_DENIED")
    })

    it("refuses a blank title", async function () {
        await addDefaults(this, ["account", "user"])
        const response = await executeGql(
            this.apolloServer,
            createNoteMutation,
            { input: { idempotencyKey: newIdempotencyKey(), fields: { title: "   " } } },
            asUser(this.defaults.user!),
        )
        expect(firstGqlError(response).message).to.not.equal("")
    })
})
```

## 8. Client operations

`web/app/src/Graphql/Operations/Gql/Notes.ts` (new). `gql` documents live only in this directory. They are codegen input: `npm run codegen` turns each into a typed hook (`useNotesQuery`, `useCreateNoteMutation`, …) in `web/app/src/generated/graphql/types.ts`. The form queries alias the root field to `schema`.

```ts
import { gql } from "@apollo/client"

//
// Codegen inputs only (exported to satisfy noUnusedLocals; never import). See Identity.ts.
// The form-schema queries alias their root field to "schema" (see Forms.ts).
//

export const _NoteFields = gql`
    fragment NoteFields on Note {
        id
        title
        body
        createdTime
        updatedTime
    }
`

export const _Notes = gql`
    query Notes($input: NoteConnectionInput!) {
        notes(input: $input) {
            nodes {
                ...NoteFields
            }
            pageInfo {
                hasPreviousPage
                hasNextPage
                startCursor
                endCursor
            }
        }
    }
`

export const _CreateNote = gql`
    mutation CreateNote($input: CreateNoteInput!) {
        createNote(input: $input) {
            ...NoteFields
        }
    }
`

export const _UpdateNote = gql`
    mutation UpdateNote($input: UpdateNoteInput!) {
        updateNote(input: $input) {
            ...NoteFields
        }
    }
`

export const _DeleteNote = gql`
    mutation DeleteNote($input: DeleteNoteInput!) {
        deleteNote(input: $input)
    }
`

export const _NoteCreateFormSchema = gql`
    query NoteCreateFormSchema {
        schema: noteCreateFormSchema {
            ...SchemaFormFields
        }
    }
`

export const _NoteUpdateFormSchema = gql`
    query NoteUpdateFormSchema($input: SchemaFormUpdateInput!) {
        schema: noteUpdateFormSchema(input: $input) {
            ...SchemaFormFields
        }
    }
`
```

Run `npm run codegen` again.

## 9. The page

Add the destination to `repobot.project.json` (the first destination is where users land after sign-in):

```json
"dashboard": {
    "destinations": [
        { "id": "notes", "path": "/notes", "label": "Notes", "blueprint": "table", "description": "Your notes." }
    ]
}
```

Run `npm run scaffold:ia`. It creates a stub `web/app/src/View/Notes/NotesPage.tsx` (new) (and `NotesPage.styles.css.ts`) and wires the route under the auth gate and the sidebar entry. Do not edit inside the `<ia:…>` blocks it manages. Replace the stub with the list-page kit (delete the unused `NotesPage.styles.css.ts`):

`web/app/src/View/Notes/NotesPage.tsx` (new):

```tsx
import { UiQueryView, UiQueryViewFormModal } from "@ui"
import React from "react"
import { useNotesViewModel } from "./NotesViewModel"

export default function NotesPage(): React.ReactElement {
    const { queryView, formModal } = useNotesViewModel()
    return (
        <>
            <UiQueryView viewModel={queryView} />
            {formModal ? <UiQueryViewFormModal {...formModal} /> : null}
        </>
    )
}
```

`web/app/src/View/Notes/NotesColumns.tsx` (new):

```tsx
import { type DataTableColumn } from "@ui"
import { formatInstant } from "../../Utils/Dates"

export interface NoteRow {
    id: string
    title: string
    body: string
    createdTime: string
}

// Sortable columns re-query server-side: the view model maps these column
// ids to the connection's sort fieldNames (see NotesViewModel).
export function buildNotesColumns(): DataTableColumn<NoteRow>[] {
    return [
        { id: "title", header: "Title", render: (row) => row.title, sortable: true },
        { id: "body", header: "Note", render: (row) => row.body },
        {
            id: "createdTime",
            header: "Created",
            width: 140,
            sortable: true,
            render: (row) => formatInstant(row.createdTime),
        },
    ]
}
```

`web/app/src/View/Notes/NotesViewModel.ts` (new). `UiQueryViewModel` requires `search` and `onSearchChange` (the search box is part of the kit); connection queries do not pick up new rows from the cache, so every mutation passes `refetchQueries: ["Notes"]`.

```ts
import { useToast, type DataTableSort, type UiQueryViewFormModalProps, type UiQueryViewModel } from "@ui"
import { useMemo, useState } from "react"
import {
    useCreateNoteMutation,
    useDeleteNoteMutation,
    useNoteCreateFormSchemaLazyQuery,
    useNotesQuery,
    useNoteUpdateFormSchemaLazyQuery,
    useUpdateNoteMutation,
    type CreateNoteFields,
    type NoteConnectionInput,
    type NotesQuery,
    type UpdateNoteFields,
} from "../../generated/graphql/types"
import { buildNotesColumns, type NoteRow } from "./NotesColumns"

const PAGE_SIZE = 25

/** Sortable column ids mapped to the connection's server-side sort fields. */
const SORT_FIELD_BY_COLUMN: Record<string, string> = {
    title: "title",
    createdTime: "rowCreatedAt",
}

const DEFAULT_SORT: DataTableSort = { columnId: "createdTime", direction: "desc" }

type ModalState = { mode: "create" } | { mode: "edit"; noteId: string }

export interface NotesViewModel {
    queryView: UiQueryViewModel<NoteRow>
    formModal: UiQueryViewFormModalProps | null
}

export function useNotesViewModel(): NotesViewModel {
    const [search, setSearch] = useState("")
    const [tableSort, setTableSort] = useState<DataTableSort>(DEFAULT_SORT)
    const [modal, setModal] = useState<ModalState | null>(null)
    const [loadingMore, setLoadingMore] = useState(false)
    const [submitError, setSubmitError] = useState<string>()
    const toast = useToast()

    const input = useMemo(() => buildNotesInput(search, tableSort), [search, tableSort])
    const notesQuery = useNotesQuery({ variables: { input } })

    // network-only: cached form schemas would carry stale defaultData after edits.
    const [fetchCreateSchema, createSchemaState] = useNoteCreateFormSchemaLazyQuery({
        fetchPolicy: "network-only",
    })
    const [fetchUpdateSchema, updateSchemaState] = useNoteUpdateFormSchemaLazyQuery({
        fetchPolicy: "network-only",
    })
    const [createNote, createState] = useCreateNoteMutation()
    const [updateNote, updateState] = useUpdateNoteMutation()
    const [deleteNote] = useDeleteNoteMutation()

    const rows = useMemo(() => transformNoteRows(notesQuery.data), [notesQuery.data])
    const pageInfo = notesQuery.data?.notes.pageInfo

    const loadMore = async (): Promise<void> => {
        if (!pageInfo?.hasNextPage || pageInfo.endCursor == null) {
            return
        }
        setLoadingMore(true)
        try {
            await notesQuery.fetchMore({
                variables: { input: buildNotesInput(search, tableSort, pageInfo.endCursor) },
                updateQuery: (previous, { fetchMoreResult }) => ({
                    notes: {
                        ...fetchMoreResult.notes,
                        nodes: [...previous.notes.nodes, ...fetchMoreResult.notes.nodes],
                    },
                }),
            })
        } finally {
            setLoadingMore(false)
        }
    }

    const openCreate = (): void => {
        setSubmitError(undefined)
        setModal({ mode: "create" })
        void fetchCreateSchema()
    }

    const openEdit = (noteId: string): void => {
        setSubmitError(undefined)
        setModal({ mode: "edit", noteId })
        void fetchUpdateSchema({ variables: { input: { objectId: noteId } } })
    }

    const remove = async (noteId: string): Promise<void> => {
        try {
            // Connection queries don't pick up changes from the normalized
            // cache; refetch the active Notes query (see createApolloClient).
            await deleteNote({ variables: { input: { objectId: noteId } }, refetchQueries: ["Notes"] })
            toast.publish({ title: "Note deleted", tone: "success" })
        } catch (caught) {
            toast.publish({
                title: caught instanceof Error ? caught.message : "Deleting failed.",
                tone: "danger",
            })
        }
    }

    const submit = async (formData: Record<string, unknown>): Promise<void> => {
        if (!modal) {
            return
        }
        setSubmitError(undefined)
        try {
            if (modal.mode === "create") {
                await createNote({
                    variables: {
                        input: {
                            idempotencyKey: crypto.randomUUID(),
                            fields: formData as unknown as CreateNoteFields,
                        },
                    },
                    refetchQueries: ["Notes"],
                })
                toast.publish({ title: "Note added", tone: "success" })
            } else {
                await updateNote({
                    variables: {
                        input: {
                            objectId: modal.noteId,
                            idempotencyKey: crypto.randomUUID(),
                            fields: formData as unknown as UpdateNoteFields,
                        },
                    },
                    refetchQueries: ["Notes"],
                })
                toast.publish({ title: "Note saved", tone: "success" })
            }
            setModal(null)
        } catch (caught) {
            setSubmitError(caught instanceof Error ? caught.message : "Saving failed.")
        }
    }

    const queryView: UiQueryViewModel<NoteRow> = {
        title: "Notes",
        columns: useMemo(buildNotesColumns, []),
        rows,
        loading: notesQuery.loading,
        error: notesQuery.error?.message,
        onRetry: () => void notesQuery.refetch(),
        // search and onSearchChange are required by UiQueryViewModel.
        search,
        onSearchChange: setSearch,
        searchPlaceholder: "Search by title...",
        primaryAction: { label: "Add note", onClick: openCreate },
        rowActions: (row) => [
            { id: "edit", label: "Edit", onSelect: () => openEdit(row.id) },
            { id: "delete", label: "Delete", onSelect: () => void remove(row.id) },
        ],
        hasNextPage: pageInfo?.hasNextPage ?? false,
        onLoadMore: () => void loadMore(),
        loadingMore,
        emptyState: {
            title: "No notes yet",
            description: search ? "Try a different search." : "Add your first note to get started.",
        },
        tableSort,
        onTableSortChange: (sort) => {
            if (SORT_FIELD_BY_COLUMN[sort.columnId] !== undefined) {
                setTableSort(sort)
            }
        },
    }

    const schemaState = modal?.mode === "create" ? createSchemaState : updateSchemaState

    const formModal: UiQueryViewFormModalProps | null = modal
        ? {
              open: true,
              title: modal.mode === "create" ? "Add note" : "Edit note",
              schemaForm: schemaState.data?.schema,
              loading: schemaState.loading,
              error: schemaState.error?.message,
              submitting: createState.loading || updateState.loading,
              submitError,
              onSubmit: submit,
              onClose: () => setModal(null),
          }
        : null

    return { queryView, formModal }
}

function buildNotesInput(search: string, tableSort: DataTableSort, after?: string): NoteConnectionInput {
    const trimmedSearch = search.trim()
    return {
        filters: trimmedSearch.length > 0 ? { search: trimmedSearch } : undefined,
        connection: {
            pagination: { first: PAGE_SIZE, after },
            sort: [
                {
                    fieldName: SORT_FIELD_BY_COLUMN[tableSort.columnId] ?? "rowCreatedAt",
                    direction: tableSort.direction,
                },
            ],
        },
    }
}

function transformNoteRows(data: NotesQuery | undefined): NoteRow[] {
    if (!data) {
        return []
    }
    return data.notes.nodes.flatMap((note) => {
        if (!note) {
            return []
        }
        return [{ id: note.id, title: note.title, body: note.body ?? "", createdTime: note.createdTime }]
    })
}
```

The same kit covers facet filters (`filters`), status badges and row actions; `web/app/src/View/QueryView/Pages/Projects/` shows them. For a dashboard-style page compose `StatCard`, `ChartCard` and `ActivityFeed` over the same queries (`docs/design-system.md`).

## 10. Gate, commit, ship

```bash
npm run check:all      # codegen, lint, typecheck, build, web tests, prettier
npm test               # backend tests (needs the test database, step 7)
git add -A && git commit -m "Add notes"
spaceboy push
```

`check:all` regenerates code, so run it before you commit and commit what it wrote. The migration is applied to the deployed database by the deploy.

Only when the project targets iOS/Android (`platforms` in `repobot.deploy.json`): run `npm run graphql:ios:prebuild` / `npm run graphql:android:prebuild` and add the screen there too (`docs/ios-app.md`, `docs/android-app.md`). A web-only project stops here.

## Shared data (everyone in the account sees the rows)

The account is the team (`docs/authorization.md`, "Shared data"). The owner invites people on the Team page (`/team`, linked from Settings); they open the emailed or copied link signed in with the invited address, see who invites them, and join the account as members. Five changes to the Notes files make notes shared by everyone in the account; everything else stays as above. Three calls from `firebase/functions/src/Services/Identity/AccountScope.ts` do the scoping, so every domain does it the same way.

1. Migration and Drizzle table: add `account_id text NOT NULL` and an index on it (`accountId: text("account_id").notNull()`, `index("notes_account_id_idx").on(table.accountId)`). Keep `author_user_id` for "who wrote it".
2. Service: every request carries `accountId: CallerAccountId` (the type `accountCaller` returns; a plain `string` from an argument does not compile). Lists filter with `inAccount`; every by-id read, update and delete goes through `getAccountRowOrThrow`, which answers NOT_FOUND for a row in another account.

```ts
import { CallerAccountId, getAccountRowOrThrow, inAccount } from "../Identity/AccountScope.js"

    async listNotes(request: ListNotesRequest): Promise<ListRowsResult<Note>> {
        return await listRows(notesDb, notesTable, request.connection, {
            filters: [inAccount(notesTable, request.accountId)],
            sortColumnKeys: ["title", "rowCreatedAt", "rowUpdatedAt"],
        })
    }

    async getNoteByIdOrThrow(request: GetNoteRequest): Promise<Note> {
        return await getAccountRowOrThrow(notesDb, notesTable, request.noteId, request.accountId)
    }

    async createNote(request: CreateNoteRequest): Promise<Note> {
        const newNote = noteInsertSchema.parse({
            accountId: request.accountId,
            authorUserId: request.requestingUserId,
            title: request.fields.title,
            body: request.fields.body ?? null,
        })
        return await idempotentInsertAndGet(notesDb, notesTable, newNote, request.idempotencyKey)
    }
```

`updateNote` and `deleteNote` call `getNoteByIdOrThrow({ noteId, accountId })` first, as before. Omit `accountId` from `noteUpdateSchema` like `authorUserId`.

3. Resolvers: take both ids from the server-side principal with `accountCaller` (never from arguments) and pass `accountId` to every service call.

```ts
import { accountCaller } from "../../../Services/Identity/AccountScope.js"

        notes: async (_parent, { input }, context) => {
            const { accountId } = accountCaller(context.principal)
            return await notesService.listNotes({ accountId, connection: input.connection, filters: input.filters })
        },
```

4. Rules (in `NotesResolvers.ts`, replacing the `notesAuthorization` of step 6): `accountData()` for the list and create fields, `memberOnly("notesService: same account")` for the by-id ones.

```ts
export const notesAuthorization: RootFieldAuthorization = {
    Query: { notes: accountData(), note: memberOnly("notesService: same account") },
    Mutation: {
        createNote: accountData(),
        updateNote: memberOnly("notesService: same account"),
        deleteNote: memberOnly("notesService: same account"),
    },
}
```

5. Test: two people in one account share; someone in another account sees nothing and cannot read, change or delete a row by id. `asUser(user)` acts with the account the user is in at the time of the call; `inviteToAccount` and `acceptAccountInvitation` (with `leaveCurrentAccount: true`) put a second person into it (see `test/Identity/TeamTest.ts` for the calls).

```ts
it("people in the account share notes; another account sees none", async function () {
    const owner = await signUp(this) // its own account, like a real sign-up
    const partner = await signUp(this)
    const stranger = await signUp(this)
    const link = await executeGqlAt<GqlAccountInvitationLink>(
        this.apolloServer,
        `mutation($input: InviteToAccountInput!) { inviteToAccount(input: $input) { acceptUrl } }`,
        { input: { email: partner.email } },
        "inviteToAccount",
        asUser(owner),
    )
    const token = new URL(link.acceptUrl, "https://x.test").searchParams.get("invitation")!
    await executeGqlAt<GqlUser>(
        this.apolloServer,
        `mutation($input: AcceptAccountInvitationInput!) { acceptAccountInvitation(input: $input) { id } }`,
        { input: { token, leaveCurrentAccount: true } },
        "acceptAccountInvitation",
        asUser(partner),
    )

    const created = await executeGqlAt<GqlNote>(
        this.apolloServer,
        createNoteMutation,
        { input: { idempotencyKey: newIdempotencyKey(), fields: { title: "Buy milk" } } },
        "createNote",
        asUser(owner),
    )
    const list = { input: { connection: { pagination: { first: 10 }, sort: [] } } }
    const seen = await executeGqlAt<GqlNoteConnection>(
        this.apolloServer,
        notesQuery,
        list,
        "notes",
        asUser(partner),
    )
    expect(seen.nodes.map((note) => note?.id)).to.deep.equal([created.id])

    const theirs = await executeGqlAt<GqlNoteConnection>(
        this.apolloServer,
        notesQuery,
        list,
        "notes",
        asUser(stranger),
    )
    expect(theirs.nodes).to.have.length(0)
    for (const attempt of [
        `query { note(id: "${created.id}") { id } }`,
        `mutation { updateNote(input: { objectId: "${created.id}", idempotencyKey: "k", fields: { title: "Mine" } }) { id } }`,
        `mutation { deleteNote(input: { objectId: "${created.id}" }) }`,
    ]) {
        const refused = await executeGql(this.apolloServer, attempt, {}, asUser(stranger))
        expect(firstGqlError(refused).code).to.equal("NOT_FOUND")
    }
})
```

`signUp` creates an account and a user in it (`this.identityHelper.createAndGetAccount()`, then `createAndGetUser` with that `accountId`).

To check it on the deployed app, declare two personas in `spaceboy.verify.json`, the second with `"roles": ["teammate-of:owner"]`, and run a step as `owner` before the steps as the teammate.

Never use `workspaceShared(...)` for this: it means every signed-in user of the app sees the rows. The shipped Entry and Songs examples use it because they are app-wide demos; they are not the pattern for a person's or a team's data.

## Never

- Never skip the migration and rely on Drizzle to create tables.
- Never put business logic in resolvers or SQL in services outside the domain's database module.
- Never hand-build the create/edit form in the web app.
- Never join across domains: store the other domain's id and load it through its service or dataloader.
