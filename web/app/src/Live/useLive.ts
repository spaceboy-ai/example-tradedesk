import { gql } from "@apollo/client"
import {
    createLiveClient,
    type LiveChangedEvent,
    type LiveClient,
    type LiveRowsEvent,
    type LiveTicket,
    type LiveTopicRef,
} from "@base/core"
import { useEffect, useRef } from "react"
import { runtime } from "../Config/Runtime"

// Live updates (docs/live.md): follow topics instead of polling. The
// transport is the framework-free client in @base/core (web/core/src/Live/);
// this file binds it to the app's Apollo client and to React.

const LIVE_TICKET = gql`
    mutation LiveTicket($input: LiveTicketInput!) {
        liveTicket(input: $input) {
            url
            topics {
                key
                resourceId
                topic
            }
        }
    }
`

async function fetchLiveTicket(topics: LiveTopicRef[]): Promise<LiveTicket | null> {
    const result = await runtime.apolloClient.mutate<{ liveTicket: LiveTicket | null }>({
        mutation: LIVE_TICKET,
        variables: { input: { topics } },
        // A refused ticket is retried quietly; it is not a user-facing error.
        context: { suppressGlobalError: true },
        fetchPolicy: "no-cache",
    })
    return result.data?.liveTicket ?? null
}

let sharedClient: LiveClient | undefined

/** The page's one live client (one EventSource however many components follow topics). */
export function getLiveClient(): LiveClient {
    sharedClient ??= createLiveClient({ fetchTicket: fetchLiveTicket })
    return sharedClient
}

/** Refetches every query on screen: the default reaction to "changed". */
export function refetchActiveQueries(): void {
    void runtime.apolloClient.refetchQueries({ include: "active" })
}

export interface UseLiveOptions {
    /**
     * Something changed (or the stream just (re)connected and anything missed
     * needs one refetch): refetch what the page shows. Default: refetch every
     * active Apollo query. Pass your own to refetch only some, or to do
     * something else.
     */
    onChanged?: (event: LiveChangedEvent) => void
    /**
     * The publisher sent the new rows with the change (publishQuery on an
     * app-wide or own topic): use them instead of refetching. Without it
     * those events call onChanged.
     */
    onRows?: (event: LiveRowsEvent) => void
}

/**
 * Follow live topics while the component is mounted. Many components share
 * one stream. Does nothing (no network after the first ticket request) when
 * the server says live updates are off: keep your normal fetching, and use
 * this only to refetch sooner.
 *
 *   useLive([{ key: "orders" }])                          // refetch active queries
 *   useLive([{ key: "project", resourceId: id }], { onChanged: () => refetch() })
 *
 * Topic keys are declared in firebase/functions/src/Services/Live/LiveTopics.ts.
 * Pass a stable-looking array: it is compared by content, not identity.
 */
export function useLive(topics: LiveTopicRef[], options: UseLiveOptions = {}): void {
    const handlers = useRef(options)
    handlers.current = options
    const topicsKey = JSON.stringify(topics.map((topic) => [topic.key, topic.resourceId ?? null]))

    useEffect(() => {
        const followed: LiveTopicRef[] = (JSON.parse(topicsKey) as [string, string | null][]).map(
            ([key, resourceId]) => (resourceId === null ? { key } : { key, resourceId }),
        )
        return getLiveClient().subscribe(followed, {
            onChanged: (event) => (handlers.current.onChanged ?? refetchActiveQueries)(event),
            onRows: (event) => {
                const current = handlers.current
                if (current.onRows) current.onRows(event)
                else
                    (current.onChanged ?? refetchActiveQueries)({
                        key: event.key,
                        resourceId: event.resourceId,
                        reason: "changed",
                    })
            },
        })
    }, [topicsKey])
}
