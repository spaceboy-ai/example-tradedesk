#!/usr/bin/env bash
# `npm run check`: the fast gate to run before every commit and push (target
# well under 30 s on a warm tree). It catches what a deploy build would fail
# on: codegen output out of date, and code that does not compile (backend and
# web). `npm run check:all` is the full gate (lint, build, web tests,
# prettier, kernel contracts); run it once when the work is done.
#
# Codegen writes generated files (firebase/functions/generated,
# web/app/src/generated): commit whatever it changed together with your edits.

source "$(dirname "$0")/lib/common.sh"
cd "$REPO_ROOT"

CHECK_BACKEND=true
if [ -f repobot.deploy.json ]; then
    eval "$(node scripts/lib/check-scope.mjs)"
fi

started=$(date +%s)
if [ "$CHECK_BACKEND" = true ]; then
    log "Codegen (skips itself when the schema is unchanged)..."
    bash scripts/codegen.sh >"$LOG_DIR/check-codegen.log" 2>&1 || {
        cat "$LOG_DIR/check-codegen.log" >&2
        fail "Codegen failed (above). Fix the .gql/.proto/operation it names."
    }
fi

log "Typechecking backend and web (parallel)..."
if [ "$CHECK_BACKEND" = true ]; then
    run_bg backend-typecheck npx --no-install tsc -p firebase/functions/tsconfig.json --noEmit
fi
run_bg web-typecheck npm run typecheck
wait_bg

CHANGED="$(git status --porcelain -- firebase/functions/generated web/app/src/generated 2>/dev/null || true)"
if [ -n "$CHANGED" ]; then
    log "Codegen updated generated files; commit them with your change:"
    echo "$CHANGED"
fi
log "check passed in $(($(date +%s) - started)) s. Before you finish, run npm run check:all once."
