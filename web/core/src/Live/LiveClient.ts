/**
 * Framework-free client for live updates (docs/live.md). One shared stream per
 * page multiplexes every topic the page follows: subscribers register the
 * topics they care about, the client asks the app for one ticket covering the
 * union (the `liveTicket` mutation, supplied as `fetchTicket`), opens one
 * EventSource on the URL it names, and routes each event to the subscribers
 * following that topic.
 *
 * A ticket opens one stream once, so every (re)connect fetches a new one.
 * Recovery is uniform: close, back off with jitter, fetch a new ticket. A
 * ticket_expired / ticket_revoked refusal reconnects at once; a 429 waits for
 * Retry-After. The browser's EventSource hides the HTTP status of a refused
 * stream, so those two are honoured only when the stream's error event
 * carries `status` / `retryAfterSeconds` (a fetch-based transport or
 * polyfill passed as `createEventSource` does); otherwise any refusal takes
 * the exponential backoff, which is also safe for 429.
 */

export interface LiveTopicRef {
    key: string
    resourceId?: string
}

export interface LiveTicketGrant extends LiveTopicRef {
    /** The relay's name for the topic; events carry it as `topic`. */
    topic: string
}

export interface LiveTicket {
    url: string
    topics: LiveTicketGrant[]
}

export type LiveChangeReason = "changed" | "connected" | "reconnected"

export interface LiveChangedEvent extends LiveTopicRef {
    /**
     * "changed": the server said so. "connected" / "reconnected": the stream
     * (re)opened, so anything missed meanwhile needs one refetch.
     */
    reason: LiveChangeReason
}

export interface LiveRowsEvent extends LiveTopicRef {
    /** The rows the publisher sent with the change (parsed JSON). */
    data: unknown
}

export interface LiveHandlers {
    onChanged?: (event: LiveChangedEvent) => void
    onRows?: (event: LiveRowsEvent) => void
}

export type LiveClientState = "idle" | "connecting" | "open" | "paused" | "off"

/** What the client reads from a stream event; an error event may carry the refusal's HTTP status. */
export interface LiveStreamEvent {
    data?: unknown
    status?: number
    retryAfterSeconds?: number
}

/** The part of EventSource the client uses. */
export interface LiveEventSourceLike {
    addEventListener(type: string, listener: (event: LiveStreamEvent) => void): void
    close(): void
    onerror: ((event: LiveStreamEvent) => void) | null
}

export interface LiveVisibility {
    hidden(): boolean
    subscribe(listener: () => void): () => void
}

export interface LiveClientOptions {
    /** Asks the app for one ticket covering all topics; null when live is off. */
    fetchTicket: (topics: LiveTopicRef[]) => Promise<LiveTicket | null>
    createEventSource?: (url: string) => LiveEventSourceLike
    visibility?: LiveVisibility
    /** A tab hidden this long closes its stream until shown again. Default 5 minutes. */
    hiddenPauseMs?: number
    /** First retry delay and cap for failures with no server hint. Defaults 1 s and 60 s. */
    backoffBaseMs?: number
    backoffMaxMs?: number
    random?: () => number
    setTimer?: (callback: () => void, ms: number) => unknown
    clearTimer?: (handle: unknown) => void
}

export interface LiveClient {
    /** Follows topics until the returned function is called. Never throws. */
    subscribe(topics: LiveTopicRef[], handlers: LiveHandlers): () => void
    state(): LiveClientState
    /** Closes the stream and forgets every subscriber. */
    close(): void
}

/** The relay limit on topics per ticket (docs/live.md). */
export const MAX_LIVE_TOPICS = 20

const refId = (ref: LiveTopicRef): string => `${ref.key}\u0000${ref.resourceId ?? ""}`

function browserVisibility(): LiveVisibility | undefined {
    if (typeof document === "undefined") return undefined
    return {
        hidden: () => document.visibilityState === "hidden",
        subscribe: (listener) => {
            document.addEventListener("visibilitychange", listener)
            return () => document.removeEventListener("visibilitychange", listener)
        },
    }
}

interface Subscriber {
    refs: Map<string, LiveTopicRef>
    handlers: LiveHandlers
}

export function createLiveClient(options: LiveClientOptions): LiveClient {
    const random = options.random ?? Math.random
    const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms))
    const clearTimer =
        options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
    const createEventSource =
        options.createEventSource ?? ((url: string) => new EventSource(url) as unknown as LiveEventSourceLike)
    const visibility = options.visibility ?? browserVisibility()
    const hiddenPauseMs = options.hiddenPauseMs ?? 5 * 60_000
    const backoffBaseMs = options.backoffBaseMs ?? 1_000
    const backoffMaxMs = options.backoffMaxMs ?? 60_000

    const subscribers = new Set<Subscriber>()
    let state: LiveClientState = "idle"
    let source: LiveEventSourceLike | undefined
    let grants = new Map<string, LiveTicketGrant>() // relay topic name -> grant
    let attempt = 0
    let generation = 0 // bumps whenever the current connection attempt is abandoned
    let connectTimer: unknown
    let hiddenTimer: unknown
    let opened = false // has any stream been open before (so the next ready is a reconnect)
    let stopVisibility: (() => void) | undefined

    function wantedTopics(): LiveTopicRef[] {
        const union = new Map<string, LiveTopicRef>()
        for (const subscriber of subscribers) {
            for (const [id, ref] of subscriber.refs) union.set(id, ref)
        }
        return [...union.values()].slice(0, MAX_LIVE_TOPICS)
    }

    function dispatch(grant: LiveTopicRef, call: (handlers: LiveHandlers) => void): void {
        const id = refId(grant)
        for (const subscriber of [...subscribers]) {
            if (!subscriber.refs.has(id)) continue
            try {
                call(subscriber.handlers)
            } catch (error) {
                console.error("Live handler failed", error)
            }
        }
    }

    function disconnect(): void {
        generation++
        if (connectTimer !== undefined) clearTimer(connectTimer)
        connectTimer = undefined
        if (source !== undefined) {
            source.onerror = null
            source.close()
            source = undefined
        }
    }

    function scheduleConnect(delayMs: number): void {
        if (state === "off" || state === "paused" || subscribers.size === 0) return
        disconnect()
        const mine = generation
        connectTimer = setTimer(() => {
            connectTimer = undefined
            void connect(mine)
        }, delayMs)
    }

    function retryDelay(error?: { status?: number; retryAfterSeconds?: number }): number {
        attempt++
        if (error?.status === 401) return 0
        if (error?.status === 429 && typeof error.retryAfterSeconds === "number") {
            return Math.min(error.retryAfterSeconds * 1000 + random() * 1000, 10 * 60_000)
        }
        const ceiling = Math.min(backoffMaxMs, backoffBaseMs * 2 ** (attempt - 1))
        return ceiling / 2 + (random() * ceiling) / 2
    }

    async function connect(mine: number): Promise<void> {
        const topics = wantedTopics()
        if (topics.length === 0) return
        state = "connecting"
        let ticket: LiveTicket | null
        try {
            ticket = await options.fetchTicket(topics)
        } catch {
            if (mine === generation) scheduleConnect(retryDelay())
            return
        }
        if (mine !== generation) return
        if (ticket === null) {
            // Live is off for this app: stay inert, and poll as before.
            state = "off"
            return
        }
        grants = new Map(ticket.topics.map((grant) => [grant.topic, grant]))
        const stream = createEventSource(ticket.url)
        source = stream
        stream.addEventListener("ready", () => {
            if (mine !== generation) return
            const reason: LiveChangeReason = opened ? "reconnected" : "connected"
            opened = true
            attempt = 0
            state = "open"
            for (const grant of wantedTopics()) {
                dispatch(grant, (handlers) => handlers.onChanged?.({ ...grant, reason }))
            }
        })
        stream.addEventListener("changed", (event) => {
            if (mine !== generation) return
            const grant = grantFor(event)
            if (grant)
                dispatch(grant, (handlers) =>
                    handlers.onChanged?.({ key: grant.key, resourceId: grant.resourceId, reason: "changed" }),
                )
        })
        stream.addEventListener("message", (event) => {
            if (mine !== generation) return
            const grant = grantFor(event)
            if (!grant) return
            const data = payloadOf(event)
            if (data === undefined) {
                dispatch(grant, (handlers) =>
                    handlers.onChanged?.({ key: grant.key, resourceId: grant.resourceId, reason: "changed" }),
                )
                return
            }
            dispatch(grant, (handlers) => {
                if (handlers.onRows) handlers.onRows({ key: grant.key, resourceId: grant.resourceId, data })
                else handlers.onChanged?.({ key: grant.key, resourceId: grant.resourceId, reason: "changed" })
            })
        })
        // The relay asks for a fresh stream (rotation every 12-15 minutes,
        // deploys) or says access changed: both mean a new ticket, which
        // applies the topic rules again. A small jitter spreads the herd.
        for (const type of ["reconnect", "revoked"]) {
            stream.addEventListener(type, () => {
                if (mine === generation) scheduleConnect(random() * 2_000)
            })
        }
        stream.onerror = (event) => {
            if (mine !== generation) return
            // A ticket is single use, so the browser's own auto-reconnect can
            // never succeed: always close and start over with a new ticket.
            scheduleConnect(retryDelay(event ?? undefined))
        }
    }

    function grantFor(event: { data?: unknown }): LiveTicketGrant | undefined {
        const parsed = parse(event.data)
        const topic = parsed && typeof parsed === "object" ? (parsed as { topic?: unknown }).topic : undefined
        return typeof topic === "string" ? grants.get(topic) : undefined
    }

    function payloadOf(event: { data?: unknown }): unknown {
        const parsed = parse(event.data)
        return parsed && typeof parsed === "object" ? (parsed as { data?: unknown }).data : undefined
    }

    function parse(raw: unknown): unknown {
        if (typeof raw !== "string") return undefined
        try {
            return JSON.parse(raw)
        } catch {
            return undefined
        }
    }

    function onVisibilityChange(): void {
        if (!visibility) return
        if (hiddenTimer !== undefined) {
            clearTimer(hiddenTimer)
            hiddenTimer = undefined
        }
        if (visibility.hidden()) {
            if (state === "off" || state === "idle") return
            hiddenTimer = setTimer(() => {
                hiddenTimer = undefined
                if (state === "off") return
                disconnect()
                state = "paused"
            }, hiddenPauseMs)
        } else if (state === "paused") {
            state = "idle"
            scheduleConnect(0)
        }
    }

    function ensureConnected(): void {
        if (state === "off" || state === "paused") return
        if (visibility && !stopVisibility) stopVisibility = visibility.subscribe(onVisibilityChange)
        scheduleConnect(0)
    }

    return {
        subscribe(topics, handlers) {
            const subscriber: Subscriber = {
                refs: new Map(
                    topics.map((ref) => [refId(ref), { key: ref.key, resourceId: ref.resourceId }]),
                ),
                handlers,
            }
            if (subscriber.refs.size === 0) return () => {}
            const before = new Set(wantedTopics().map(refId))
            subscribers.add(subscriber)
            const grew = wantedTopics().some((ref) => !before.has(refId(ref)))
            // Mounting several followers in one tick shares one connect: the
            // timer is replaced, not stacked. A stream already covering the
            // topics is left alone.
            if (state === "idle" || state === "connecting" || (state === "open" && grew)) {
                attempt = 0
                ensureConnected()
            }
            let active = true
            return () => {
                if (!active) return
                active = false
                subscribers.delete(subscriber)
                if (subscribers.size === 0) {
                    disconnect()
                    if (hiddenTimer !== undefined) clearTimer(hiddenTimer)
                    hiddenTimer = undefined
                    stopVisibility?.()
                    stopVisibility = undefined
                    if (state !== "off") state = "idle"
                }
            }
        },
        state: () => state,
        close() {
            subscribers.clear()
            disconnect()
            if (hiddenTimer !== undefined) clearTimer(hiddenTimer)
            stopVisibility?.()
            stopVisibility = undefined
            if (state !== "off") state = "idle"
        },
    }
}
