import React from "react"
import { currentChunkOutcome, isChunkLoadError, reportChunkFailure } from "./staleChunk"

interface State {
    chunkError: boolean
    error: Error | null
}

/**
 * Catches failed lazy-route imports (a stale tab after a deploy). Placed inside
 * the generic ErrorBoundary so it sees chunk errors first; every other error is
 * rethrown to that boundary unchanged.
 */
export class StaleChunkBoundary extends React.Component<{ children: React.ReactNode }, State> {
    state: State = { chunkError: false, error: null }

    static getDerivedStateFromError(error: Error): State {
        return { chunkError: isChunkLoadError(error), error }
    }

    componentDidCatch(error: Error): void {
        if (isChunkLoadError(error)) {
            reportChunkFailure()
        }
    }

    render(): React.ReactNode {
        const { chunkError, error } = this.state
        if (error === null) {
            return this.props.children
        }
        if (!chunkError) {
            throw error
        }
        if (currentChunkOutcome() === "reloading") {
            return null
        }
        return (
            <div role="alert" style={{ padding: "48px 24px", textAlign: "center" }}>
                <p>A new version is available.</p>
                <button type="button" onClick={() => window.location.reload()}>
                    Reload
                </button>
            </div>
        )
    }
}
