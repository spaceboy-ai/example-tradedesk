import { expect } from "chai"
import { eq } from "drizzle-orm"
import { GqlUser } from "../../generated/GraphqlResolverTypes.js"
import { authIdentitiesTable } from "../../src/Data/Identity/AuthIdentity.js"
import { identityDb } from "../../src/Data/IdentityDatabase.js"
import { operatorService } from "../../src/Services/Identity/OperatorService.js"
import { Principal } from "../../src/Utils/Principal.js"
import { RpcError } from "../../src/Utils/RpcError.js"
import { buildAddProjectMemberInput, buildCreateProjectInput } from "../Utils/Factories/ProjectFactory.js"
import { newIdempotencyKey, randomName } from "../Utils/Factories/RandomValues.js"
import { buildCreateUserFields, buildCreateUserInput } from "../Utils/Factories/UserFactory.js"
import { asUser, executeGql, testHarnessPrincipal } from "../Utils/Gql/GqlUtils.js"
import { addDefaults } from "../Utils/TestContext.js"

const page = { pagination: { first: 50 }, sort: [] }

/**
 * Sign-up is open on every app, so "signed in" proves nothing about what a
 * caller may read. These tests act as an ordinary signed-up user (and as a
 * guest) against every field that used to answer across users, accounts or
 * projects, and as an operator against the same fields.
 */
describe("Cross-user and cross-account access", function () {
    let stranger: GqlUser

    beforeEach(async function () {
        await addDefaults(this, ["account", "user", "project"])
        // A second sign-up: their own account, no relation to the defaults.
        const otherAccount = await this.identityHelper.createAndGetAccount()
        stranger = await this.identityHelper.createAndGetUser(
            buildCreateUserInput({ fields: buildCreateUserFields({ accountId: otherAccount.id }) }),
        )
    })

    /**
     * Runs an operation and reports how it ended: "OK", or the error code
     * (the gate rejects the whole request; services answer with an error).
     */
    async function outcome(
        context: Mocha.Context,
        principal: Principal,
        query: string,
        variables: Record<string, unknown> = {},
    ): Promise<{ code: string; data?: Record<string, unknown> | null }> {
        try {
            const response = await executeGql(context.apolloServer, query, variables, principal)
            if (response.body.kind !== "single") throw new Error("Unexpected incremental response.")
            const { errors, data } = response.body.singleResult
            if (errors !== undefined && errors.length > 0) {
                return { code: String(errors[0].extensions?.code) }
            }
            return { code: "OK", data }
        } catch (error) {
            if (error instanceof RpcError) return { code: error.status }
            throw error
        }
    }

    function guestOf(user: GqlUser): Principal {
        return { ...asUser(user), isGuest: true }
    }

    const usersQuery = `query($input: UserConnectionInput!) { users(input: $input) { nodes { id email } } }`
    const accountsQuery = `query($input: AccountConnectionInput!) { accounts(input: $input) { nodes { id name } } }`
    const projectsQuery = `query($input: ProjectConnectionInput!) { projects(input: $input) { nodes { id } } }`
    const projectQuery = `query($id: Id!) { project(id: $id) { id name createdBy { email } memberships { user { email } } } }`

    describe("users and accounts", function () {
        it("does not list users to a signed-in user", async function () {
            const result = await outcome(this, asUser(stranger), usersQuery, { input: { connection: page } })
            expect(result.code).to.equal("PERMISSION_DENIED")
        })

        it("does not list accounts to a signed-in user", async function () {
            const result = await outcome(this, asUser(stranger), accountsQuery, {
                input: { connection: page },
            })
            expect(result.code).to.equal("PERMISSION_DENIED")
        })

        it("does not let a signed-in user create accounts or users", async function () {
            const createAccount = await outcome(
                this,
                asUser(stranger),
                `mutation($input: CreateAccountInput!) { createAccount(input: $input) { id } }`,
                { input: { idempotencyKey: newIdempotencyKey(), fields: { name: randomName("Account") } } },
            )
            expect(createAccount.code).to.equal("PERMISSION_DENIED")

            // The pre-registration capture: plant a row with someone else's
            // email in your own account, and their first sign-in joins you.
            const createUser = await outcome(
                this,
                asUser(stranger),
                `mutation($input: CreateUserInput!) { createUser(input: $input) { id } }`,
                {
                    input: buildCreateUserInput({
                        fields: buildCreateUserFields({ accountId: this.defaults.account!.id }),
                    }),
                },
            )
            expect(createUser.code).to.equal("PERMISSION_DENIED")

            const form = await outcome(
                this,
                asUser(stranger),
                `query { userCreateFormSchema { jsonSchema } }`,
            )
            expect(form.code).to.equal("PERMISSION_DENIED")
        })

        it("lets a user read their own record", async function () {
            const result = await outcome(
                this,
                asUser(stranger),
                `query { currentUser { id email account { id } } }`,
            )
            expect(result.code).to.equal("OK")
            expect((result.data!.currentUser as GqlUser).id).to.equal(stranger.id)
        })

        const updateUserMutation = `mutation($input: UpdateUserInput!) { updateUser(input: $input) { id displayName status } }`

        it("does not let a user change another user", async function () {
            const result = await outcome(this, asUser(stranger), updateUserMutation, {
                input: {
                    objectId: this.defaults.user!.id,
                    idempotencyKey: newIdempotencyKey(),
                    fields: { status: "DISABLED" },
                },
            })
            expect(result.code).to.equal("PERMISSION_DENIED")

            const form = await outcome(
                this,
                asUser(stranger),
                `query($input: SchemaFormUpdateInput!) { userUpdateFormSchema(input: $input) { defaultData } }`,
                { input: { objectId: this.defaults.user!.id } },
            )
            expect(form.code).to.equal("PERMISSION_DENIED")
        })

        it("lets a user rename themselves but not change their own status", async function () {
            const renamed = await outcome(this, asUser(stranger), updateUserMutation, {
                input: {
                    objectId: stranger.id,
                    idempotencyKey: newIdempotencyKey(),
                    fields: { displayName: "New Name" },
                },
            })
            expect(renamed.code).to.equal("OK")
            expect((renamed.data!.updateUser as GqlUser).displayName).to.equal("New Name")

            const status = await outcome(this, asUser(stranger), updateUserMutation, {
                input: {
                    objectId: stranger.id,
                    idempotencyKey: newIdempotencyKey(),
                    fields: { status: "DISABLED" },
                },
            })
            expect(status.code).to.equal("PERMISSION_DENIED")

            const form = await outcome(
                this,
                asUser(stranger),
                `query($input: SchemaFormUpdateInput!) { userUpdateFormSchema(input: $input) { defaultData } }`,
                { input: { objectId: stranger.id } },
            )
            expect(form.code).to.equal("OK")
        })
    })

    describe("projects", function () {
        it("does not show a project to a non-member", async function () {
            const result = await outcome(this, asUser(stranger), projectQuery, {
                id: this.defaults.project!.id,
            })
            expect(result.code).to.equal("PERMISSION_DENIED")

            const form = await outcome(
                this,
                asUser(stranger),
                `query($input: SchemaFormUpdateInput!) { projectUpdateFormSchema(input: $input) { defaultData } }`,
                { input: { objectId: this.defaults.project!.id } },
            )
            expect(form.code).to.equal("PERMISSION_DENIED")
        })

        it("shows a project to its members", async function () {
            const result = await outcome(this, asUser(this.defaults.user!), projectQuery, {
                id: this.defaults.project!.id,
            })
            expect(result.code).to.equal("OK")
        })

        it("lists only the caller's own projects", async function () {
            const mine = await this.projectHelper.createProject(buildCreateProjectInput(), stranger)

            const result = await outcome(this, asUser(stranger), projectsQuery, {
                input: { connection: { ...page, sort: [{ fieldName: "name", direction: "asc" }] } },
            })
            expect(result.code).to.equal("OK")
            const ids = (result.data!.projects as { nodes: { id: string }[] }).nodes.map((node) => node.id)
            expect(ids).to.deep.equal([mine.id])
        })

        it("does not let a non-owner add members (no self-promotion to OWNER)", async function () {
            const addMember = `mutation($input: AddProjectMemberInput!) { addProjectMember(input: $input) { id role } }`
            const selfPromotion = await outcome(this, asUser(stranger), addMember, {
                input: buildAddProjectMemberInput({
                    projectId: this.defaults.project!.id,
                    userId: stranger.id,
                    role: "OWNER",
                }),
            })
            expect(selfPromotion.code).to.equal("PERMISSION_DENIED")

            const byOwner = await outcome(this, asUser(this.defaults.user!), addMember, {
                input: buildAddProjectMemberInput({
                    projectId: this.defaults.project!.id,
                    userId: stranger.id,
                    role: "VIEWER",
                }),
            })
            expect(byOwner.code).to.equal("OK")
        })
    })

    describe("ledgers", function () {
        it("does not show the purchases ledger or job runs to a signed-in user", async function () {
            const purchases = await outcome(
                this,
                asUser(stranger),
                `query($input: PurchaseConnectionInput!) { purchases(input: $input) { nodes { buyerEmail } } }`,
                {
                    input: {
                        connection: { ...page, sort: [{ fieldName: "rowCreatedAt", direction: "desc" }] },
                    },
                },
            )
            expect(purchases.code).to.equal("PERMISSION_DENIED")

            const jobRuns = await outcome(this, asUser(stranger), `query { jobRuns { jobName error } }`)
            expect(jobRuns.code).to.equal("PERMISSION_DENIED")
        })
    })

    describe("guests", function () {
        it("reach their own record and nothing about users, accounts or projects", async function () {
            const guest = guestOf(stranger)
            expect((await outcome(this, guest, `query { currentUser { id } }`)).code).to.equal("OK")
            expect((await outcome(this, guest, usersQuery, { input: { connection: page } })).code).to.equal(
                "PERMISSION_DENIED",
            )
            expect(
                (
                    await outcome(this, guest, projectsQuery, {
                        input: { connection: { ...page, sort: [{ fieldName: "name", direction: "asc" }] } },
                    })
                ).code,
            ).to.equal("PERMISSION_DENIED")
            expect(
                (await outcome(this, guest, projectQuery, { id: this.defaults.project!.id })).code,
            ).to.equal("PERMISSION_DENIED")
        })
    })

    describe("operators", function () {
        const originalOperators = process.env.OPERATOR_EMAILS
        const originalAuthMode = process.env.AUTH_MODE
        const originalShared = process.env.WORKSPACE_SHARED_ACCESS

        afterEach(function () {
            process.env.OPERATOR_EMAILS = originalOperators
            process.env.AUTH_MODE = originalAuthMode
            if (originalShared === undefined) delete process.env.WORKSPACE_SHARED_ACCESS
            else process.env.WORKSPACE_SHARED_ACCESS = originalShared
        })

        it("list users, accounts and every project once the app names them", async function () {
            process.env.OPERATOR_EMAILS = ` ${stranger.email.toUpperCase()} , someone@example.test`

            const users = await outcome(this, asUser(stranger), usersQuery, { input: { connection: page } })
            expect(users.code).to.equal("OK")
            const accounts = await outcome(this, asUser(stranger), accountsQuery, {
                input: { connection: page },
            })
            expect(accounts.code).to.equal("OK")
            const project = await outcome(this, asUser(stranger), projectQuery, {
                id: this.defaults.project!.id,
            })
            expect(project.code).to.equal("OK")
        })

        it("are nobody when the app configures none", async function () {
            process.env.OPERATOR_EMAILS = ""
            const result = await outcome(this, testHarnessPrincipal, usersQuery, {
                input: { connection: page },
            })
            expect(result.code).to.equal("PERMISSION_DENIED")
        })

        it("are never guests, even with a listed email", async function () {
            process.env.OPERATOR_EMAILS = stranger.email
            expect(await operatorService.isOperator(guestOf(stranger))).to.equal(false)
        })

        it("need a verified email on the identity that signed in (built-in auth)", async function () {
            process.env.OPERATOR_EMAILS = stranger.email
            process.env.AUTH_MODE = "builtin"

            // A token for the listed email with no identity behind it.
            expect(await operatorService.isOperator(asUser(stranger))).to.equal(false)

            const [unverified] = await identityDb
                .insert(authIdentitiesTable)
                .values({ email: stranger.email })
                .returning()
            const principal = { ...asUser(stranger), authSubject: unverified.id }
            expect(await operatorService.isOperator(principal)).to.equal(false)

            await identityDb
                .update(authIdentitiesTable)
                .set({ emailVerifiedAt: new Date() })
                .where(eq(authIdentitiesTable.id, unverified.id))
            expect(await operatorService.isOperator(principal)).to.equal(true)
        })

        it("alone reach workspace-shared data when WORKSPACE_SHARED_ACCESS=operators", async function () {
            const songsQuery = `query($input: SongConnectionInput!) { songs(input: $input) { nodes { id } } }`
            const variables = {
                input: { connection: { ...page, sort: [{ fieldName: "title", direction: "asc" }] } },
            }
            expect((await outcome(this, asUser(stranger), songsQuery, variables)).code).to.equal("OK")

            process.env.WORKSPACE_SHARED_ACCESS = "operators"
            expect((await outcome(this, asUser(stranger), songsQuery, variables)).code).to.equal(
                "PERMISSION_DENIED",
            )
            expect((await outcome(this, testHarnessPrincipal, songsQuery, variables)).code).to.equal("OK")
        })
    })
})
