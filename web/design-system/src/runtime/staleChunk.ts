// A tab left open across a deploy still runs the previous build, whose hashed
// chunks the new deploy replaced. The next lazy route import 404s and the page
// would die with "Failed to fetch dynamically imported module". The fix is to
// reload once, which fetches the current index.html and its chunks.
//
// Rules: at most one automatic reload per minute per path (a sessionStorage
// marker with a timestamp), and never when the person has typed input that a
// reload would silently discard. In both cases the caller shows a plain
// "A new version is available" prompt with a Reload button instead.

export const STALE_CHUNK_STORAGE_KEY = "repobot:stale-chunk-reload"
export const STALE_CHUNK_RELOAD_WINDOW_MS = 60_000

const CHUNK_ERROR_PATTERNS = [
    /failed to fetch dynamically imported module/i,
    /error loading dynamically imported module/i,
    /importing a module script failed/i,
]

/** True when the error is a failed dynamic import / module script load. */
export function isChunkLoadError(error: unknown): boolean {
    if (error === null || error === undefined) {
        return false
    }
    const message =
        typeof error === "string"
            ? error
            : error instanceof Error
              ? error.message
              : String((error as { message?: unknown }).message ?? "")
    return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message))
}

type MarkerStorage = Pick<Storage, "getItem" | "setItem">

function readMarkers(storage: MarkerStorage): Record<string, number> {
    try {
        const parsed: unknown = JSON.parse(storage.getItem(STALE_CHUNK_STORAGE_KEY) ?? "{}")
        return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as Record<string, number>)
            : {}
    } catch {
        return {}
    }
}

/** True when this path has not been auto-reloaded within the last minute. */
export function mayAutoReload(storage: MarkerStorage, path: string, now: number): boolean {
    const last = readMarkers(storage)[path]
    return typeof last !== "number" || now - last >= STALE_CHUNK_RELOAD_WINDOW_MS || now < last
}

/** Records an automatic reload for this path. Returns false if storage is unavailable (then reloading is unsafe: no loop guard). */
export function markAutoReload(storage: MarkerStorage, path: string, now: number): boolean {
    try {
        const markers = readMarkers(storage)
        for (const key of Object.keys(markers)) {
            if (now - markers[key] >= STALE_CHUNK_RELOAD_WINDOW_MS) {
                delete markers[key]
            }
        }
        markers[path] = now
        storage.setItem(STALE_CHUNK_STORAGE_KEY, JSON.stringify(markers))
        return storage.getItem(STALE_CHUNK_STORAGE_KEY) !== null
    } catch {
        return false
    }
}

// Typed-but-unsent input. Tracks fields the person edited (trusted input events)
// that still hold text; cleared when their form is submitted or reset. Checked
// at the moment the import fails, while the old page is still on screen.
const editedFields = new Set<Element>()

function fieldHasText(field: Element): boolean {
    if (field instanceof HTMLInputElement) {
        if (field.type === "checkbox" || field.type === "radio") {
            return field.checked !== field.defaultChecked
        }
        return (
            field.value !== "" &&
            field.type !== "hidden" &&
            field.type !== "submit" &&
            field.type !== "button"
        )
    }
    if (field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) {
        return field.value !== ""
    }
    return field instanceof HTMLElement && field.isContentEditable && (field.textContent ?? "") !== ""
}

/** True when the page holds edited, unsent input a reload would discard. */
export function hasDirtyInput(): boolean {
    for (const field of Array.from(editedFields)) {
        if (!field.isConnected) {
            editedFields.delete(field)
        } else if (fieldHasText(field)) {
            return true
        }
    }
    return false
}

function trackEdits(): void {
    document.addEventListener(
        "input",
        (event) => {
            if (event.isTrusted && event.target instanceof Element) {
                editedFields.add(event.target)
            }
        },
        true,
    )
    const forget = (event: Event): void => {
        if (event.target instanceof HTMLFormElement) {
            for (const field of Array.from(editedFields)) {
                if (event.target.contains(field)) {
                    editedFields.delete(field)
                }
            }
        }
    }
    document.addEventListener("submit", forget, true)
    document.addEventListener("reset", forget, true)
}

export type StaleChunkOutcome = "reloading" | "prompt"

export interface StaleChunkEnv {
    storage: MarkerStorage | null
    path: string
    now: number
    hasDirtyInput: () => boolean
    reload: () => void
}

/** Decides and acts: reload once if safe, otherwise ask for the prompt. */
export function handleStaleChunk(env: StaleChunkEnv): StaleChunkOutcome {
    if (env.storage === null || env.hasDirtyInput() || !mayAutoReload(env.storage, env.path, env.now)) {
        return "prompt"
    }
    if (!markAutoReload(env.storage, env.path, env.now)) {
        return "prompt"
    }
    env.reload()
    return "reloading"
}

let outcome: StaleChunkOutcome | null = null

function browserStorage(): MarkerStorage | null {
    try {
        return window.sessionStorage
    } catch {
        return null
    }
}

/**
 * The page-level entry point, safe to call repeatedly for the same failure
 * (the preload event and the error boundary both report it): the first call
 * decides, later calls return that decision so the loop guard is not tripped
 * by the same failure arriving twice.
 */
export function reportChunkFailure(): StaleChunkOutcome {
    outcome ??= handleStaleChunk({
        storage: browserStorage(),
        path: window.location.pathname,
        now: Date.now(),
        hasDirtyInput,
        reload: () => window.location.reload(),
    })
    return outcome
}

/** The decision already taken for this page load, if any. */
export function currentChunkOutcome(): StaleChunkOutcome | null {
    return outcome
}

/** Test hook: forget the per-page decision and tracked fields. */
export function resetStaleChunkState(): void {
    outcome = null
    editedFields.clear()
}

let installed = false

/** Call once at startup: tracks edits and listens for Vite's preload failures. */
export function installStaleChunkHandler(): void {
    if (installed) {
        return
    }
    installed = true
    trackEdits()
    // Not preventDefault()ed: the import must still reject so the router/boundary
    // sees it; the boundary then shows whatever outcome was decided here.
    window.addEventListener("vite:preloadError", () => {
        reportChunkFailure()
    })
}
