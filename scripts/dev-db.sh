#!/usr/bin/env bash
# Start (or reset) the local Postgres databases.
#
# Usage:   scripts/dev-db.sh [--test] [--reset]
# Env:     DB_MODE=docker|embedded|external   (default: docker)
#
#   default   core database on 127.0.0.1:5432
#   --test    test database on 127.0.0.1:5433
#   --reset   destroy and recreate the database before starting
#   --use-default-db  accept the conventional ports above (also ALLOW_DEFAULT_DB=1)
#
# This creates the developer's OWN local database, so it may use the conventional
# ports. It says so, and when run non-interactively it refuses unless DB_PORT
# (DB_TEST_PORT with --test) is set or the opt-in above is given.
#
#   docker    this checkout's own container, named and labelled for this
#             checkout (spaceboy-<folder>-<id>-core|test, label
#             dev.spaceboy.checkout=<id>): never a fixed machine-wide name, so it
#             cannot be another project's.
#   embedded  the `embedded-postgres` npm package (real Postgres binaries, no
#             Docker daemon) with data under .devdata/. Used in sandboxes.
#   external  a database you already run at DB_PORT: nothing is started or
#             stopped, the script only waits for the port.
#
# What this starts is recorded in .dev/started/db-<core|test>; npm run dev:down
# stops only that.

source "$(dirname "$0")/lib/common.sh"

# Default to docker, but fall back to embedded automatically when no docker
# daemon exists (sandbox pods, minimal CI hosts). Agents kept dying on the
# "install Docker Desktop" hint in environments where that is impossible;
# the embedded binaries ship with node_modules, so just use them.
if [ -z "${DB_MODE:-}" ] && ! command -v docker >/dev/null 2>&1; then
    log "docker not found; using embedded Postgres (DB_MODE=embedded)."
    DB_MODE="embedded"
fi
DB_MODE="${DB_MODE:-docker}"
TARGET="core"
RESET=false
for arg in "$@"; do
    case "$arg" in
        --test) TARGET="test" ;;
        --reset) RESET=true ;;
        --use-default-db) ;;
        *) fail "Unknown argument: $arg (expected --test, --reset and/or --use-default-db)" ;;
    esac
done

CONTAINER="$(db_container_name "$TARGET")"
if [ "$TARGET" = "test" ]; then
    require_db_port_choice DB_TEST_PORT 5433 "$CONTAINER" "$@"
    PORT="$DB_TEST_PORT"
else
    require_db_port_choice DB_PORT 5432 "$CONTAINER" "$@"
    PORT="$DB_PORT"
fi

if [ "$DB_MODE" = "external" ]; then
    [ "$RESET" = true ] && fail "DB_MODE=external: this script does not own that database, so it will not reset it."
    wait_for_port 127.0.0.1 "$PORT" 60 "external Postgres ($TARGET)"
    log "Using the database already running on 127.0.0.1:$PORT (DB_MODE=external; not started or stopped here)."
    exit 0
fi

if [ "$DB_MODE" = "embedded" ]; then
    if [ "$RESET" = true ]; then
        node "$REPO_ROOT/scripts/lib/embedded-pg.mjs" reset "$TARGET"
    fi
    node "$REPO_ROOT/scripts/lib/embedded-pg.mjs" start "$TARGET"
    wait_for_port 127.0.0.1 "$PORT" 60 "embedded Postgres ($TARGET)"
    record_started "db-$TARGET" "embedded $TARGET $PORT"
    log "Embedded Postgres ($TARGET) ready on 127.0.0.1:$PORT."
    exit 0
fi

require_docker

# A container with this checkout's name but without its label was not made by
# this checkout (a copied tree, a hand-made container): never touch it.
if docker ps -a --format '{{.Names}}' | grep -q "^${CONTAINER}$" && ! container_is_ours "$CONTAINER"; then
    fail "Container $CONTAINER exists but does not carry this checkout's label ($DEV_LABEL_KEY=$CHECKOUT_ID), so it is not used, started or stopped. Remove it yourself if it is yours, or set DB_MODE=external DB_PORT=<its port> to use it as it is."
fi

# An explicit port that disagrees with our own container's mapping: refuse rather than guess.
if [ "$DB_PORT_CHOICE" = "explicit" ]; then
    EXISTING_PORT="$(docker inspect -f '{{(index (index .HostConfig.PortBindings "5432/tcp") 0).HostPort}}' "$CONTAINER" 2>/dev/null || true)"
    if [ -n "$EXISTING_PORT" ] && [ "$EXISTING_PORT" != "$PORT" ]; then
        fail "This checkout's container $CONTAINER is mapped to port $EXISTING_PORT, not the $PORT you set. Set the port to $EXISTING_PORT, or recreate it on $PORT with --reset (its data is lost)."
    fi
fi

if [ "$RESET" = true ]; then
    log "Resetting $CONTAINER..."
    docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
fi

if docker ps --format '{{.Names}}' | grep -q "^${CONTAINER}$"; then
    PORT="$(resolve_db_container_port "$CONTAINER" "$PORT")"
    log "Postgres ($TARGET) already running on 127.0.0.1:$PORT ($CONTAINER)."
else
    if port_open 127.0.0.1 "$PORT"; then
        fail "Port $PORT is already in use by another process (not $CONTAINER). Set DB_PORT/DB_TEST_PORT to a free port (e.g. DB_PORT=55432 npm run dev:up), or DB_MODE=external to use the database on that port."
    fi
    if docker ps -a --format '{{.Names}}' | grep -q "^${CONTAINER}$"; then
        log "Starting existing container $CONTAINER..."
        docker start "$CONTAINER" >/dev/null
    else
        # pgvector/pgvector:pg16 is postgres:16 plus the vector extension —
        # the retrieval kernel's migration enables it (docs/ai.md).
        log "Creating container $CONTAINER (pgvector/pgvector:pg16, port $PORT)..."
        docker run -d --name "$CONTAINER" \
            --label "$DEV_LABEL_KEY=$CHECKOUT_ID" \
            --label "dev.spaceboy.root=$REPO_ROOT" \
            -e POSTGRES_PASSWORD=postgres \
            -e POSTGRES_USER=postgres \
            -e POSTGRES_DB=postgres \
            -p "$PORT:5432" \
            pgvector/pgvector:pg16 >/dev/null
    fi
fi
record_started "db-$TARGET" "docker $CONTAINER $PORT"

wait_for_port 127.0.0.1 "$PORT" 60 "Postgres ($TARGET)"
until docker exec "$CONTAINER" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done
log "Postgres ($TARGET) ready on 127.0.0.1:$PORT."
