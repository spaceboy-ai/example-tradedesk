/**
 * The repo's boundary with the platform's live relay (docs/live.md). One
 * caller: the live kernel (Services/Live/LiveService.ts).
 *
 * Both calls present the environment's LIVE_PUBLISH_KEY. Neither ever
 * throws: live updates are best effort, a failed publish costs pages one
 * refetch at their next reconnect, and the write that triggered it has
 * already committed.
 */
export interface LiveRelayTarget {
    /** The relay's base URL, no trailing slash. */
    url: string
    publishKey: string
}

export interface LiveRelayWrapper {
    /** POST /publish: `data` absent sends "changed"; present, a message with rows. */
    publish(target: LiveRelayTarget, request: { topic: string; data?: unknown }): Promise<void>
    /** POST /control: closes the user's streams in this environment, so they reconnect through liveTicket. */
    disconnectUser(target: LiveRelayTarget, userId: string): Promise<void>
}
