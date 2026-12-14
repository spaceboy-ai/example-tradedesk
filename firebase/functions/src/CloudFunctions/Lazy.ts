import type { Response } from "express"
import { onRequest, type HttpsFunction, type HttpsOptions, type Request } from "firebase-functions/v2/https"
import { onMessagePublished, type PubSubOptions } from "firebase-functions/v2/pubsub"
import {
    registerPubSubHandler,
    type MessagePublishedCloudEvent,
} from "../DependencyWrappers/PubSubWrapper/PubSubHandlerRegistry.js"
import { WARMUP_PATH } from "../Services/Jobs/WarmUpPath.js"

/**
 * Lazy Cloud Function definitions: every deployed function instance loads
 * the whole entry module (src/index.ts), whichever function it serves. When
 * each export built its Express app at module load, every instance paid for
 * every app's module graph on a cold start. These wrappers keep the trigger
 * declaration (name, trigger type, options) at module load — exactly what
 * firebase-tools discovery reads — and defer the handler's module graph to
 * the first invocation, so an instance only loads the code it serves.
 *
 * Shape (kept static so the platform can attribute modules to exports):
 *
 *     export const x__request__api = lazyOnRequest({ cors: true }, () =>
 *         import("./CloudFunctions/X.js").then((module) => module.buildXExpressApp()),
 *     )
 *
 * one top-level `export const` per function, with a string-literal dynamic
 * import of the module it serves inside that statement.
 */

/** Anything onRequest accepts as a handler; an Express app qualifies. */
export type RequestHandler = (request: Request, response: Response) => void | Promise<void>

export type LazyRequestBehavior = {
    /**
     * Start loading the handler as soon as the emulator loads the entry, for
     * modules with emulator boot side effects (the jobs module starts the
     * local ticker on load). Never applies when deployed or in tests.
     */
    preloadInEmulator?: boolean
}

/** onRequest with the handler (and its module graph) loaded on first use. */
export function lazyOnRequest(
    options: HttpsOptions,
    load: () => Promise<RequestHandler>,
    behavior: LazyRequestBehavior = {},
): HttpsFunction {
    const handler = cachedLoader(load)
    if (behavior.preloadInEmulator === true && isEmulatorBoot()) {
        void handler().catch((error: unknown) => console.error("Preloading a function failed.", error))
    }
    return withLoader(
        onRequest(options, async (request, response) => {
            let loaded: RequestHandler
            try {
                loaded = await handler()
            } catch (error) {
                // Before lazy loading, a module that failed to load crashed the
                // instance at boot; now the request fails and the next one
                // retries the load.
                console.error("Loading the function's handler failed.", error)
                if (!response.headersSent) {
                    response
                        .status(500)
                        .json({ error: { code: "INTERNAL", message: "The function failed to load." } })
                }
                return
            }
            // GET /__warmup loads (and caches) the handler, then answers 204
            // without running it: no app code, no database.
            if (request.method === "GET" && request.path === WARMUP_PATH) {
                response.status(204).end()
                return
            }
            await loaded(request, response)
        }),
        handler,
    )
}

export type LazyPubSubBehavior = {
    /**
     * Register the handler under this name in the in-process PubSub registry,
     * so the emulator wrapper and the test harness can dispatch published
     * messages inline (the loading happens on the first dispatch).
     */
    registerAs?: string
}

/** onMessagePublished with the handler module loaded on the first message. */
export function lazyOnMessagePublished(
    options: PubSubOptions,
    load: () => Promise<(event: MessagePublishedCloudEvent) => Promise<void>>,
    behavior: LazyPubSubBehavior = {},
): ReturnType<typeof onMessagePublished> {
    const handler = cachedLoader(load)
    const dispatch = async (event: MessagePublishedCloudEvent): Promise<void> => {
        const loaded = await handler()
        await loaded(event)
    }
    if (behavior.registerAs !== undefined) {
        registerPubSubHandler(behavior.registerAs, dispatch)
    }
    return withLoader(onMessagePublished(options, dispatch), handler)
}

/**
 * Property on every lazy function carrying its handler loader. The platform's
 * deploy job calls it for every export while it builds (a handler that cannot
 * load fails the deploy at BUILDING), and loadServedHandler calls it for the
 * one function an instance serves. Not enumerable: discovery never sees it.
 */
export const LAZY_LOADER_PROPERTY = "__repobotLoadHandler"

function withLoader<T extends object>(fn: T, load: () => Promise<unknown>): T {
    Object.defineProperty(fn, LAZY_LOADER_PROPERTY, { value: load, enumerable: false })
    return fn
}

/**
 * Deployed only: loads the handler of the ONE function this instance serves
 * (FUNCTION_TARGET, which the platform prefixes as "{prefix}__{export}").
 * The platform's deploy entry awaits it at the top level, so a handler that
 * cannot load fails the module load: the instance exits non-zero before it
 * listens, the new revision never becomes ready and the previous one keeps
 * serving. (Not awaited here: a top-level await in this entry breaks the
 * functions emulator, which require()s it.) A cold start costs what it did:
 * the same modules, loaded before the first request instead of during it.
 * Returns the export it loaded, or undefined when there is nothing to do
 * (local, emulator, tests, discovery, a target that is not a lazy function).
 */
export async function loadServedHandler(
    entry: Record<string, unknown>,
    env: NodeJS.ProcessEnv = process.env,
): Promise<string | undefined> {
    const target = env.FUNCTION_TARGET?.trim()
    if (
        target === undefined ||
        target === "" ||
        env.FUNCTIONS_EMULATOR === "true" ||
        env.FUNCTIONS_CONTROL_API === "true" ||
        env.NODE_ENV === "test"
    ) {
        return undefined
    }
    const name = Object.keys(entry)
        .filter((candidate) => target === candidate || target.endsWith(`__${candidate}`))
        .sort((a, b) => b.length - a.length)[0]
    const load =
        name === undefined
            ? undefined
            : (entry[name] as Record<string, unknown> | undefined)?.[LAZY_LOADER_PROPERTY]
    if (name === undefined || typeof load !== "function") {
        return undefined
    }
    try {
        await (load as () => Promise<unknown>)()
    } catch (error) {
        console.error(`The handler of ${target} failed to load; this instance will not serve.`, error)
        process.exitCode = 1
        throw error
    }
    return name
}

/**
 * Caches the first successful load; a failed load is retried by the next
 * caller instead of poisoning the instance for its lifetime.
 */
function cachedLoader<T>(load: () => Promise<T>): () => Promise<T> {
    let pending: Promise<T> | undefined
    return () => {
        if (pending === undefined) {
            pending = load().catch((error: unknown) => {
                pending = undefined
                throw error
            })
        }
        return pending
    }
}

function isEmulatorBoot(): boolean {
    return process.env.FUNCTIONS_EMULATOR === "true" && process.env.NODE_ENV !== "test"
}
