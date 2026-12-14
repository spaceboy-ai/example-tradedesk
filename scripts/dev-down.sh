#!/usr/bin/env bash
# Stop what dev-up (and dev-db) started in THIS checkout, and nothing else.
# Databases are stopped but their data is kept (npm run dev:db:reset wipes).
#
#   - the web dev server and functions emulator: by the pid files in .dev/pids/
#   - databases: by the records in .dev/started/ (dev-db.sh writes them). A
#     docker container is stopped only when it also carries this checkout's
#     label; anything else is left running, whatever it is called.
#   - this checkout's embedded Postgres clusters (.devdata/), whichever
#     DB_MODE is set now.
# No fixed container name appears here: on a shared machine one could be
# another project's.

source "$(dirname "$0")/lib/common.sh"

stop_background web
stop_background functions
rm -f "$DEV_DIR/web-port"
rm -f "$DEV_DIR/functions-port"
# The stack is going down; the readiness marker must not outlive it.
rm -f "$DEV_DIR/stack-ready"

for record in "$STARTED_DIR"/db-*; do
    [ -f "$record" ] || continue
    read -r kind name _port <"$record" || true
    case "$kind" in
        docker)
            if ! command -v docker >/dev/null 2>&1; then
                warn "docker is not available; $name was left as it is."
            elif container_is_ours "$name"; then
                docker stop "$name" >/dev/null 2>&1 && log "Stopped $name." || true
            else
                warn "$name does not carry this checkout's label; left running."
            fi
            ;;
        embedded) ;; # stopped below with every cluster of this checkout
        *) warn "unknown record $(basename "$record"); ignored." ;;
    esac
    rm -f "$record"
done

for target in core test; do
    if [ -f "$REPO_ROOT/.devdata/pg-$target/PG_VERSION" ]; then
        node "$REPO_ROOT/scripts/lib/embedded-pg.mjs" stop "$target" || true
    fi
done

log "Stopped what this checkout started."
