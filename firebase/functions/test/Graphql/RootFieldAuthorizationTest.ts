import { expect } from "chai"
import {
    authorizeRootFields,
    RootFieldAuthorization,
    RootFieldRule,
} from "../../src/Graphql/GraphqlAuthorization.js"
import { getRootFieldAuthorization } from "../../src/Graphql/GraphqlResolvers.js"
import { executeGqlAt, testHarnessPrincipal } from "../Utils/Gql/GqlUtils.js"

interface RootFields {
    Query: string[]
    Mutation: string[]
}

/**
 * The guard that keeps a new root field from shipping unprotected: every
 * Query and Mutation field in the schema must declare who may call it
 * (docs/authorization.md). The gate already refuses an undeclared field at
 * run time; this fails the build for it.
 */
describe("Root field authorization rules", function () {
    async function schemaRootFields(context: Mocha.Context): Promise<RootFields> {
        const schema = await executeGqlAt<{
            queryType: { fields: { name: string }[] }
            mutationType: { fields: { name: string }[] }
        }>(
            context.apolloServer,
            `query { __schema { queryType { fields { name } } mutationType { fields { name } } } }`,
            {},
            "__schema",
        )
        return {
            Query: schema.queryType.fields.map((field) => field.name),
            Mutation: schema.mutationType.fields.map((field) => field.name),
        }
    }

    function rulesWhere(predicate: (rule: RootFieldRule) => boolean): string[] {
        const authorization = getRootFieldAuthorization()
        return (["Query", "Mutation"] as const)
            .flatMap((type) =>
                Object.entries(authorization[type] ?? {})
                    .filter(([, rule]) => predicate(rule))
                    .map(([fieldName]) => `${type}.${fieldName}`),
            )
            .sort()
    }

    it("declares a rule for every root field in the schema", async function () {
        const rootFields = await schemaRootFields(this)
        const authorization = getRootFieldAuthorization()
        const undeclared = (["Query", "Mutation"] as const).flatMap((type) =>
            rootFields[type]
                .filter((fieldName) => !Object.hasOwn(authorization[type] ?? {}, fieldName))
                .map((fieldName) => `${type}.${fieldName}`),
        )
        expect(
            undeclared,
            "Root fields without an authorization rule. Declare one next to the resolver " +
                "(export const xyzAuthorization) and register it in GraphqlResolvers.ts; " +
                "see docs/authorization.md.",
        ).to.deep.equal([])
    })

    it("declares no rule for a field the schema does not have", async function () {
        const rootFields = await schemaRootFields(this)
        const authorization = getRootFieldAuthorization()
        const stale = (["Query", "Mutation"] as const).flatMap((type) =>
            Object.keys(authorization[type] ?? {})
                .filter((fieldName) => !rootFields[type].includes(fieldName))
                .map((fieldName) => `${type}.${fieldName}`),
        )
        expect(stale).to.deep.equal([])
    })

    it("keeps every rule well-formed", function () {
        expect(rulesWhere((rule) => rule.note.trim() === "")).to.deep.equal([])
        // Guests never reach operator fields; public fields are open to all.
        expect(rulesWhere((rule) => rule.access === "operator" && rule.guests)).to.deep.equal([])
        expect(rulesWhere((rule) => (rule.access === "public") !== (rule.scope === "public"))).to.deep.equal(
            [],
        )
        expect(rulesWhere((rule) => (rule.access === "operator") !== (rule.scope === "all"))).to.deep.equal(
            [],
        )
    })

    // Opening a field to the internet is a deliberate, reviewed act: adding a
    // publicField(...) rule must also change this list.
    it("pins the fields that need no sign-in", function () {
        expect(rulesWhere((rule) => rule.access === "public")).to.deep.equal([
            "Mutation.completeTestCheckoutSession",
            "Mutation.createAiVoiceSession",
            "Mutation.createCheckoutSession",
            "Query.checkoutSession",
            "Query.shopProduct",
            "Query.shopProducts",
        ])
    })

    // Likewise for data every signed-in caller shares: only the shipped
    // single-workspace example domains. A new domain scopes its rows to the
    // caller (ownData / memberOnly) or is operatorOnly.
    it("pins the domains whose rows every signed-in caller shares", function () {
        const sharedDomains = new Set(
            rulesWhere((rule) => rule.scope === "workspace").map((name) => {
                const fieldName = name.split(".")[1]
                for (const domain of ["cfo", "entry", "song", "market"]) {
                    if (fieldName.toLowerCase().includes(domain)) return domain
                }
                return fieldName
            }),
        )
        expect([...sharedDomains].sort()).to.deep.equal([
            "beginQuickBooksAuthorization",
            "cfo",
            "completeQuickBooksAuthorization",
            "connectQuickBooks",
            "disconnectQuickBooks",
            "entry",
            "exportQuickBooksStatementsXlsx",
            // The simulated market: one market every signed-in trader sees (Market domain).
            "market",
            "quickBooksBalanceSheet",
            "quickBooksCompanySnapshot",
            "quickBooksCustomers",
            "quickBooksInvoices",
            "quickBooksProfitAndLoss",
            "quickBooksStatus",
            "song",
        ])
    })

    describe("the gate", function () {
        const noRules: RootFieldAuthorization = { Query: {}, Mutation: {} }

        it("refuses a root field that has no declared rule, even for an operator", async function () {
            await expect(
                authorizeRootFields({
                    authorization: noRules,
                    operationType: "Query",
                    fieldNames: ["somethingNew"],
                    principal: testHarnessPrincipal,
                    isOperator: async () => true,
                }),
            ).to.be.rejectedWith("Query.somethingNew has no declared authorization rule")
        })

        it("does not read a rule from the other operation type or the prototype", async function () {
            const authorization = getRootFieldAuthorization()
            for (const fieldName of ["currentUser", "constructor", "toString"]) {
                await expect(
                    authorizeRootFields({
                        authorization,
                        operationType: "Mutation",
                        fieldNames: [fieldName],
                        principal: testHarnessPrincipal,
                        isOperator: async () => true,
                    }),
                ).to.be.rejectedWith("has no declared authorization rule")
            }
        })
    })
})
