import { cleanup, render, screen } from "@testing-library/react"
import React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
    STALE_CHUNK_RELOAD_WINDOW_MS,
    STALE_CHUNK_STORAGE_KEY,
    StaleChunkBoundary,
    handleStaleChunk,
    isChunkLoadError,
    mayAutoReload,
    resetStaleChunkState,
} from "@base/design-system"

function memoryStorage(): Pick<Storage, "getItem" | "setItem"> {
    const data = new Map<string, string>()
    return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) }
}

describe("isChunkLoadError", () => {
    it.each([
        "Failed to fetch dynamically imported module: https://x/assets/LoginPage-abc.js",
        "error loading dynamically imported module: https://x/a.js",
        "Importing a module script failed.",
    ])("recognises %s", (message) => {
        expect(isChunkLoadError(new TypeError(message))).toBe(true)
    })

    it("ignores other errors", () => {
        expect(isChunkLoadError(new Error("boom"))).toBe(false)
        expect(isChunkLoadError(null)).toBe(false)
    })
})

describe("handleStaleChunk", () => {
    const base = (storage: ReturnType<typeof memoryStorage> | null, over = {}) => ({
        storage,
        path: "/login",
        now: 1_000_000,
        hasDirtyInput: () => false,
        reload: vi.fn(),
        ...over,
    })

    it("reloads once, then falls back to the prompt within a minute for the same path", () => {
        const storage = memoryStorage()
        const first = base(storage)
        expect(handleStaleChunk(first)).toBe("reloading")
        expect(first.reload).toHaveBeenCalledTimes(1)

        const second = base(storage, { now: 1_000_000 + 5_000 })
        expect(handleStaleChunk(second)).toBe("prompt")
        expect(second.reload).not.toHaveBeenCalled()
    })

    it("allows another reload after the window, and other paths independently", () => {
        const storage = memoryStorage()
        handleStaleChunk(base(storage))
        expect(mayAutoReload(storage, "/login", 1_000_000 + STALE_CHUNK_RELOAD_WINDOW_MS)).toBe(true)
        expect(mayAutoReload(storage, "/pricing", 1_000_001)).toBe(true)
        expect(JSON.parse(storage.getItem(STALE_CHUNK_STORAGE_KEY)!)).toEqual({ "/login": 1_000_000 })
    })

    it("never reloads over unsent input", () => {
        const env = base(memoryStorage(), { hasDirtyInput: () => true })
        expect(handleStaleChunk(env)).toBe("prompt")
        expect(env.reload).not.toHaveBeenCalled()
    })

    it("prompts instead of risking a loop when storage is unavailable", () => {
        const env = base(null)
        expect(handleStaleChunk(env)).toBe("prompt")
        expect(env.reload).not.toHaveBeenCalled()
    })
})

describe("StaleChunkBoundary", () => {
    beforeEach(() => {
        resetStaleChunkState()
        sessionStorage.clear()
        vi.spyOn(console, "error").mockImplementation(() => {})
    })
    afterEach(() => {
        cleanup()
        vi.restoreAllMocks()
    })

    function Broken({ message }: { message: string }): React.ReactElement {
        throw new TypeError(message)
    }

    it("shows the plain reload prompt when the reload was already spent", () => {
        sessionStorage.setItem(
            STALE_CHUNK_STORAGE_KEY,
            JSON.stringify({ [window.location.pathname]: Date.now() }),
        )
        render(
            <StaleChunkBoundary>
                <Broken message="Failed to fetch dynamically imported module: /assets/X.js" />
            </StaleChunkBoundary>,
        )
        expect(screen.getByText("A new version is available.")).toBeTruthy()
        expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy()
        expect(screen.queryByText(/dynamically imported/)).toBeNull()
    })

    it("rethrows unrelated errors to the outer boundary", () => {
        class Outer extends React.Component<{ children: React.ReactNode }, { e: boolean }> {
            state = { e: false }
            static getDerivedStateFromError() {
                return { e: true }
            }
            render() {
                return this.state.e ? <p>outer caught</p> : this.props.children
            }
        }
        render(
            <Outer>
                <StaleChunkBoundary>
                    <Broken message="boom" />
                </StaleChunkBoundary>
            </Outer>,
        )
        expect(screen.getByText("outer caught")).toBeTruthy()
    })
})
