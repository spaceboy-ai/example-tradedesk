/**
 * The GraphQL API, served by `graphql__request__api` (declared in
 * src/index.ts, which loads this module on the function's first request).
 * The function name is part of the URL contract:
 * http://127.0.0.1:5001/demo-repobot-base/us-central1/graphql__request__api
 */
export { buildGraphqlExpressApp } from "../Graphql/GraphqlServer.js"
