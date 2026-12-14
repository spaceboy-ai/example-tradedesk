import {
    createLiveClient,
    type LiveChangedEvent,
    type LiveEventSourceLike,
    type LiveStreamEvent,
    type LiveTicket,
} from "@base/core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

class FakeEventSource implements LiveEventSourceLike {
    static instances: FakeEventSource[] = []
    onerror: ((event: LiveStreamEvent) => void) | null = null
    closed = false
    private listeners = new Map<string, ((event: LiveStreamEvent) => void)[]>()
    constructor(readonly url: string) {
        FakeEventSource.instances.push(this)
    }
    addEventListener(type: string, listener: (event: LiveStreamEvent) => void): void {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
    }
    close(): void {
        this.closed = true
    }
    emit(type: string, data?: unknown): void {
        if (this.closed) return
        for (const listener of this.listeners.get(type) ?? []) {
            listener({ data: data === undefined ? undefined : JSON.stringify(data) })
        }
    }
    fail(detail: { status?: number; retryAfterSeconds?: number } = {}): void {
        if (!this.closed) this.onerror?.(detail)
    }
}

const ticketFor = (n: number, ...keys: string[]): LiveTicket => ({
    url: `https://relay.test/subscribe?ticket=t${n}`,
    topics: keys.map((key) => ({ key, topic: `${key}:app` })),
})

function setup(overrides: Partial<Parameters<typeof createLiveClient>[0]> = {}) {
    let ticketNumber = 0
    const fetchTicket = vi.fn(async (topics: { key: string }[]): Promise<LiveTicket | null> =>
        ticketFor(++ticketNumber, ...topics.map((t) => t.key)),
    )
    let hidden = false
    let notify = () => {}
    const client = createLiveClient({
        fetchTicket,
        createEventSource: (url) => new FakeEventSource(url),
        visibility: {
            hidden: () => hidden,
            subscribe: (listener) => {
                notify = listener
                return () => {}
            },
        },
        random: () => 0.5,
        hiddenPauseMs: 10_000,
        ...overrides,
    })
    return {
        client,
        fetchTicket,
        setHidden(value: boolean) {
            hidden = value
            notify()
        },
    }
}

const flush = () => vi.advanceTimersByTimeAsync(0)
const last = () => FakeEventSource.instances[FakeEventSource.instances.length - 1]!

beforeEach(() => {
    vi.useFakeTimers()
    FakeEventSource.instances = []
})
afterEach(() => vi.useRealTimers())

describe("createLiveClient", () => {
    it("multiplexes topics from several subscribers onto one stream", async () => {
        const { client, fetchTicket } = setup()
        const a: LiveChangedEvent[] = []
        const b: LiveChangedEvent[] = []
        client.subscribe([{ key: "orders" }], { onChanged: (e) => a.push(e) })
        client.subscribe([{ key: "board" }], { onChanged: (e) => b.push(e) })
        await flush()
        expect(fetchTicket).toHaveBeenCalledTimes(1)
        expect(fetchTicket.mock.calls[0]![0].map((t) => t.key).sort()).toEqual(["board", "orders"])
        expect(FakeEventSource.instances).toHaveLength(1)
        last().emit("ready")
        a.length = 0
        b.length = 0
        last().emit("changed", { topic: "orders:app" })
        expect(a).toEqual([{ key: "orders", resourceId: undefined, reason: "changed" }])
        expect(b).toEqual([])
    })

    it("tells every follower to refetch when the stream opens, then on reconnect", async () => {
        const { client } = setup()
        const seen: string[] = []
        client.subscribe([{ key: "orders" }], { onChanged: (e) => seen.push(e.reason) })
        await flush()
        last().emit("ready")
        expect(seen).toEqual(["connected"])
        last().emit("reconnect")
        await vi.advanceTimersByTimeAsync(2_000)
        last().emit("ready")
        expect(seen).toEqual(["connected", "reconnected"])
        expect(FakeEventSource.instances).toHaveLength(2)
        expect(FakeEventSource.instances[0]!.closed).toBe(true)
    })

    it("hands rows to onRows and falls back to onChanged without it", async () => {
        const { client } = setup()
        const rows: unknown[] = []
        const changes: string[] = []
        client.subscribe([{ key: "orders" }], { onRows: (e) => rows.push(e.data) })
        client.subscribe([{ key: "orders" }], { onChanged: (e) => changes.push(e.reason) })
        await flush()
        last().emit("ready")
        changes.length = 0
        last().emit("message", { topic: "orders:app", data: { orders: [1, 2] } })
        expect(rows).toEqual([{ orders: [1, 2] }])
        expect(changes).toEqual(["changed"])
    })

    it("stays inert when the server says live is off", async () => {
        const { client, fetchTicket } = setup()
        fetchTicket.mockResolvedValue(null)
        client.subscribe([{ key: "orders" }], {})
        await flush()
        expect(client.state()).toBe("off")
        client.subscribe([{ key: "board" }], {})
        await vi.advanceTimersByTimeAsync(120_000)
        expect(fetchTicket).toHaveBeenCalledTimes(1)
        expect(FakeEventSource.instances).toHaveLength(0)
    })

    it("fetches a new ticket at once after ticket_expired / ticket_revoked", async () => {
        const { client, fetchTicket } = setup()
        client.subscribe([{ key: "orders" }], {})
        await flush()
        last().fail({ status: 401 })
        await flush()
        expect(fetchTicket).toHaveBeenCalledTimes(2)
        expect(FakeEventSource.instances).toHaveLength(2)
    })

    it("waits for Retry-After on 429", async () => {
        const { client, fetchTicket } = setup()
        client.subscribe([{ key: "orders" }], {})
        await flush()
        last().fail({ status: 429, retryAfterSeconds: 30 })
        await vi.advanceTimersByTimeAsync(29_000)
        expect(fetchTicket).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(2_000)
        expect(fetchTicket).toHaveBeenCalledTimes(2)
    })

    it("backs off with jitter when a refusal carries no detail, and resets once open", async () => {
        const { client, fetchTicket } = setup()
        client.subscribe([{ key: "orders" }], {})
        await flush()
        last().fail()
        await vi.advanceTimersByTimeAsync(700) // attempt 1: 0.75 s at random 0.5
        expect(fetchTicket).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(100)
        expect(fetchTicket).toHaveBeenCalledTimes(2)
        last().fail()
        await vi.advanceTimersByTimeAsync(1_400) // attempt 2: 1.5 s
        expect(fetchTicket).toHaveBeenCalledTimes(2)
        await vi.advanceTimersByTimeAsync(200)
        expect(fetchTicket).toHaveBeenCalledTimes(3)
        last().emit("ready")
        last().fail()
        await vi.advanceTimersByTimeAsync(800)
        expect(fetchTicket).toHaveBeenCalledTimes(4)
    })

    it("retries a failed ticket request with backoff", async () => {
        const { client, fetchTicket } = setup()
        fetchTicket.mockRejectedValueOnce(new Error("offline"))
        client.subscribe([{ key: "orders" }], {})
        await flush()
        expect(FakeEventSource.instances).toHaveLength(0)
        await vi.advanceTimersByTimeAsync(1_000)
        expect(FakeEventSource.instances).toHaveLength(1)
    })

    it("pauses after the tab is hidden for long and resumes when shown", async () => {
        const { client, fetchTicket, setHidden } = setup()
        const seen: string[] = []
        client.subscribe([{ key: "orders" }], { onChanged: (e) => seen.push(e.reason) })
        await flush()
        last().emit("ready")
        setHidden(true)
        await vi.advanceTimersByTimeAsync(5_000)
        setHidden(false) // back before the pause: nothing happens
        await vi.advanceTimersByTimeAsync(20_000)
        expect(client.state()).toBe("open")
        setHidden(true)
        await vi.advanceTimersByTimeAsync(10_000)
        expect(client.state()).toBe("paused")
        expect(FakeEventSource.instances[0]!.closed).toBe(true)
        await vi.advanceTimersByTimeAsync(60_000)
        expect(fetchTicket).toHaveBeenCalledTimes(1)
        setHidden(false)
        await flush()
        last().emit("ready")
        expect(fetchTicket).toHaveBeenCalledTimes(2)
        expect(seen).toEqual(["connected", "reconnected"])
    })

    it("reopens for a new topic and closes when the last follower leaves", async () => {
        const { client, fetchTicket } = setup()
        const stop = client.subscribe([{ key: "orders" }], {})
        await flush()
        last().emit("ready")
        client.subscribe([{ key: "orders" }], {}) // already covered
        await flush()
        expect(fetchTicket).toHaveBeenCalledTimes(1)
        const stopBoard = client.subscribe([{ key: "board" }], {})
        await flush()
        expect(fetchTicket).toHaveBeenCalledTimes(2)
        expect(FakeEventSource.instances[0]!.closed).toBe(true)
        last().emit("ready")
        stopBoard()
        stop()
        expect(client.state()).toBe("open") // the second orders follower remains
        expect(FakeEventSource.instances).toHaveLength(2)
    })

    it("closes the stream when nobody follows any more", async () => {
        const { client } = setup()
        const stop = client.subscribe([{ key: "orders" }], {})
        await flush()
        last().emit("ready")
        stop()
        expect(last().closed).toBe(true)
        expect(client.state()).toBe("idle")
    })
})
