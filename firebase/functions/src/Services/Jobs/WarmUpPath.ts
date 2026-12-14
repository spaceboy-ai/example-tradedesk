/**
 * The path every lazily loaded HTTP function answers itself without running
 * the app (CloudFunctions/Lazy.ts): it loads and caches the handler, then
 * replies 204. No database or app code runs.
 *
 * Its own module, free of imports: Lazy.ts is loaded by every function, and
 * WarmUp.ts imports the deployed entry by a computed path, which the
 * platform's per-function deploy plan must treat as "depends on all code".
 * Kept apart, only the jobs function (which runs the warm-up) carries that.
 */
export const WARMUP_PATH = "/__warmup"
