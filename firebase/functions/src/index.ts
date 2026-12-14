// Every deployed Cloud Function is exported from here (firebase.json points
// the functions source at this package; main = lib/src/index.js).
//
// Name budget: deployed environments prefix every export with
// "{functionPrefix}__" (up to 32 chars for a max-length deploy slug), and GCP
// caps function names at 62 chars — so export names must stay <= 30 chars.
// test/Deploy/FunctionNameBudgetTest.ts enforces this.
//
// Lazy loading: every function instance evaluates this whole module, so it
// declares triggers only. Each handler's module graph loads on that
// function's first invocation (CloudFunctions/Lazy.ts) — a cold GraphQL
// instance never loads the auth, payments or AI code, and vice versa. Keep
// the shape when adding a function: one top-level `export const` per
// function, the trigger options inline, and a string-literal
// `import("./CloudFunctions/...")` inside that statement. Never import a
// CloudFunctions module statically here. test/Deploy/LazyEntryTest.ts
// enforces this.
import {
    DEFAULT_DEAD_LETTER_TOPIC,
    PROJECT_CREATED_TOPIC,
    prefixedTopicName,
} from "./DependencyWrappers/PubSubWrapper/TopicName.js"
import { lazyOnMessagePublished, lazyOnRequest } from "./CloudFunctions/Lazy.js"

export const ai__request__chat = lazyOnRequest({ cors: true }, () =>
    import("./CloudFunctions/Ai.js").then((module) => module.handleAiChatRequest),
)

export const ai__request__voice = lazyOnRequest({ cors: true }, () =>
    import("./CloudFunctions/Ai.js").then((module) => module.handleAiVoiceRequest),
)

export const analytics__request__api = lazyOnRequest({ cors: true }, () =>
    import("./CloudFunctions/Analytics.js").then((module) => module.buildAnalyticsExpressApp()),
)

export const auth__request__api = lazyOnRequest({ cors: true }, () =>
    import("./CloudFunctions/Auth.js").then((module) => module.buildAuthExpressApp()),
)

export const documents__request__api = lazyOnRequest({ cors: true }, () =>
    import("./CloudFunctions/Documents.js").then((module) => module.buildDocumentsExpressApp()),
)

export const graphql__request__api = lazyOnRequest({ cors: true }, () =>
    import("./CloudFunctions/Graphql.js").then((module) => module.buildGraphqlExpressApp()),
)

// Preloaded in the emulator only: loading the jobs module starts the
// sandbox's local 60s ticker (JOBS_MODE=local).
export const jobs__request__api = lazyOnRequest(
    { cors: true },
    () => import("./CloudFunctions/Jobs.js").then((module) => module.buildJobsExpressApp()),
    { preloadInEmulator: true },
)

export const payments__request__api = lazyOnRequest({ cors: true }, () =>
    import("./CloudFunctions/Payments.js").then((module) => module.buildPaymentsExpressApp()),
)

export const storage__request__api = lazyOnRequest({ cors: true }, () =>
    import("./CloudFunctions/Storage.js").then((module) => module.buildStorageExpressApp()),
)

// Topic name = the fully qualified protobuf type name, namespaced by the
// environment's TOPIC_PREFIX in deployed (shared-project) envs. Registered
// for the emulator/test wrappers' inline dispatch (no PubSub emulator).
export const project__message__created = lazyOnMessagePublished(
    { topic: prefixedTopicName(PROJECT_CREATED_TOPIC), retry: true },
    () => import("./CloudFunctions/Project.js").then((module) => module.handleProjectCreated),
    { registerAs: PROJECT_CREATED_TOPIC },
)

// Never retry dead letter consumption; the topic retains messages for manual
// replay after the underlying bug is fixed.
export const messages__message__dead_letter = lazyOnMessagePublished(
    { topic: prefixedTopicName(DEFAULT_DEAD_LETTER_TOPIC), retry: false },
    () => import("./CloudFunctions/Messages.js").then((module) => module.handleDeadLetter),
)
