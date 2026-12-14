# Shared helpers for repo scripts. Source this file; do not execute it.
# Conventions: strict mode, idempotent scripts, non-interactive, actionable errors.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DEV_DIR="$REPO_ROOT/.dev"
LOG_DIR="$DEV_DIR/logs"
PID_DIR="$DEV_DIR/pids"
mkdir -p "$LOG_DIR" "$PID_DIR"

# This checkout's identity. Every container a dev script creates is named and
# labelled with it, and dev-db.sh records what it started under .dev/started/;
# dev-down stops only what is recorded there AND carries this label. No script
# refers to a fixed, machine-wide container name: on a shared machine such a
# name can belong to another project.
if command -v sha256sum >/dev/null 2>&1; then
    CHECKOUT_ID="$(printf '%s' "$REPO_ROOT" | sha256sum | cut -c1-12)"
else
    CHECKOUT_ID="$(printf '%s' "$REPO_ROOT" | shasum -a 256 | cut -c1-12)"
fi
PROJECT_SLUG="$(basename "$REPO_ROOT" | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9' '-' | sed 's/--*/-/g; s/^-//; s/-$//' | cut -c1-24)"
DEV_LABEL_KEY="dev.spaceboy.checkout"
STARTED_DIR="$DEV_DIR/started"

# db_container_name <core|test> — this checkout's own database container.
db_container_name() {
    echo "spaceboy-${PROJECT_SLUG:-project}-${CHECKOUT_ID}-$1"
}

# record_started <name> <line> — remember something a dev script started, for dev-down.
record_started() {
    mkdir -p "$STARTED_DIR"
    printf '%s\n' "$2" >"$STARTED_DIR/$1"
}

# container_is_ours <container> — true only when the container carries this checkout's label.
container_is_ours() {
    [ "$(docker inspect -f "{{ index .Config.Labels \"$DEV_LABEL_KEY\" }}" "$1" 2>/dev/null)" = "$CHECKOUT_ID" ]
}

RED="\033[0;31m"
GREEN="\033[0;32m"
YELLOW="\033[0;33m"
NC="\033[0m"

log() { echo -e "${GREEN}[repobot-base]${NC} $*"; }
warn() { echo -e "${YELLOW}[repobot-base]${NC} $*"; }
fail() {
    echo -e "${RED}[repobot-base] ERROR:${NC} $*" >&2
    exit 1
}

require_command() {
    local cmd="$1"
    local hint="$2"
    command -v "$cmd" >/dev/null 2>&1 || fail "'$cmd' is not installed. $hint"
}

require_docker() {
    require_command docker "Install Docker Desktop, or set DB_MODE=embedded to run Postgres without Docker."
    docker info >/dev/null 2>&1 || fail "Docker is installed but not running. Start Docker Desktop, or set DB_MODE=embedded."
}

# resolve_db_container_port <container> <default_port>
# Prints the host port a running database container is actually mapped to,
# falling back to the default when the container isn't running. Machines that
# host several checkouts remap ports (e.g. this checkout's test database on
# 55433 because another project owns 5433); scripts that assume the default silently talk
# to a foreign Postgres and fail with password errors.
resolve_db_container_port() {
    local container="$1" default_port="$2" mapped
    if docker ps --format '{{.Names}}' 2>/dev/null | grep -q "^${container}$"; then
        mapped="$(docker port "$container" 5432/tcp 2>/dev/null | head -1 | awk -F: '{print $NF}')"
        if [ -n "$mapped" ]; then
            echo "$mapped"
            return 0
        fi
    fi
    echo "$default_port"
}

# require_db_port_choice <port_variable> <default_port> <container> [args...]
# Scripts never silently fall back to a conventional database port: on a shared
# machine that port may belong to someone else's long-lived container. If the
# variable is set, say so and go on. If not, the conventional default is used only
# interactively, with embedded Postgres, or with ALLOW_DEFAULT_DB=1 / --use-default-db (always announced);
# otherwise stop and name the variable to set. Sets <port_variable> to the choice and
# DB_PORT_CHOICE to "explicit" or "default".
require_db_port_choice() {
    local var="$1" default_port="$2" container="$3" value
    shift 3
    value="${!var:-}"
    if [ -n "$value" ]; then
        log "db: using ${var}=${value} (explicit) on 127.0.0.1."
        DB_PORT_CHOICE=explicit
        return 0
    fi
    DB_PORT_CHOICE=default
    # Embedded Postgres (DB_MODE=embedded, which repobot.sandbox.json sets for the platform sandbox's
    # "up", or no docker on the machine, the sandbox/CI shape per dev-db.sh) lives in this checkout's
    # .devdata, not in anyone's container: it keeps its conventional port, announced.
    local arg opted_in=false
    if [ "${DB_MODE:-}" = "embedded" ] || { [ -z "${DB_MODE:-}" ] && ! command -v docker >/dev/null 2>&1; }; then
        opted_in=true
    fi
    [ "${ALLOW_DEFAULT_DB:-}" = "1" ] && opted_in=true
    for arg in "$@"; do [ "$arg" = "--use-default-db" ] && opted_in=true; done
    if [ "$opted_in" = true ] || { [ -t 0 ] && [ -t 1 ]; }; then
        warn "db: ${var} is not set; using the conventional default port ${default_port} on 127.0.0.1 (container ${container}, built-in default)."
        printf -v "$var" '%s' "$default_port"
        export "$var"
        return 0
    fi
    fail "Refusing to guess a database: ${var} is not set, so this would use the built-in default 127.0.0.1:${default_port} (container ${container}), which may belong to somebody else. Set ${var} to a free port (e.g. ${var}=55432), or set ALLOW_DEFAULT_DB=1 (or pass --use-default-db) to use the default on purpose."
}

# port_open <host> <port> — bash-builtin TCP probe (no nc dependency; slim
# containers like the Repobot sandbox image don't ship netcat).
port_open() {
    (exec 3<>"/dev/tcp/$1/$2") 2>/dev/null && exec 3>&- 3<&-
}

# bump_past_occupied_ports <start> <limit> <label>
# Prints the first port at or after <start> not owned by another process,
# failing past <limit>. A strict-port service must never be pointed at a
# port a foreign process owns: it dies on the bind while wait_for_port sees
# the foreign server listening and falsely reports the stack as up — the
# session then serves (and depends on) a server it does not own.
bump_past_occupied_ports() {
    local port="$1" limit="$2" label="$3"
    while port_open 127.0.0.1 "$port"; do
        warn "$label port $port is in use by another process; trying $((port + 1))." >&2
        port=$((port + 1))
        if [ "$port" -gt "$limit" ]; then
            fail "No free $label port between $1 and $limit."
        fi
    done
    echo "$port"
}

# wait_for_port <host> <port> <timeout_seconds> <label>
# Polls at 250ms: these waits sit on the sandbox boot critical path, where a
# 1s poll added up to ~2s of pure slack across db + web + functions waits.
wait_for_port() {
    local host="$1" port="$2" timeout="$3" label="$4"
    local polls=0
    until port_open "$host" "$port"; do
        sleep 0.25
        polls=$((polls + 1))
        if [ "$polls" -ge $((timeout * 4)) ]; then
            fail "$label did not become ready on $host:$port within ${timeout}s. Check logs in $LOG_DIR."
        fi
    done
}

# --- parallel check waves ----------------------------------------------------
# run_bg <name> <command...> starts a check in the background with output
# buffered to $LOG_DIR/check-<name>.log; wait_bg reaps every started job,
# replays failed jobs' logs, and fails when any job failed. Buffering keeps
# parallel output readable. Exists because agent verification loops re-run
# the check gates constantly, and their steps are independent enough to
# overlap — sequential typecheck/lint/build/test was the bulk of every
# iteration's wall time. The ${arr[@]+...} guards keep empty-array expansion
# working under macOS's bash 3.2 with set -u.
BG_NAMES=()
BG_PIDS=()
BG_LOGS=()
run_bg() {
    local name="$1"
    shift
    local logfile="$LOG_DIR/check-$name.log"
    ("$@") >"$logfile" 2>&1 &
    BG_NAMES+=("$name")
    BG_PIDS+=("$!")
    BG_LOGS+=("$logfile")
}
wait_bg() {
    local failed="" index
    for index in ${BG_PIDS[@]+"${!BG_PIDS[@]}"}; do
        if ! wait "${BG_PIDS[$index]}"; then
            echo "--- ${BG_NAMES[$index]} failed; its output: ---" >&2
            cat "${BG_LOGS[$index]}" >&2
            failed="$failed ${BG_NAMES[$index]}"
        fi
    done
    BG_NAMES=()
    BG_PIDS=()
    BG_LOGS=()
    [ -z "$failed" ] || fail "Checks failed:$failed"
}

# start_background <name> <logfile> <command...>
# Starts a long-running process, records its pid, and is a no-op if already running.
start_background() {
    local name="$1"
    shift
    local pidfile="$PID_DIR/$name.pid"
    if [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
        log "$name already running (pid $(cat "$pidfile"))."
        return 0
    fi
    local logfile="$LOG_DIR/$name.log"
    log "Starting $name (logs: $logfile)"
    # Detach into a new session (not just nohup): the invoking shell may kill
    # its whole process group on exit, e.g. when dev-up runs with --no-wait.
    node -e '
        const { spawn } = require("node:child_process")
        const fs = require("node:fs")
        const [logfile, pidfile, ...cmd] = process.argv.slice(1)
        const out = fs.openSync(logfile, "a")
        const child = spawn(cmd[0], cmd.slice(1), { detached: true, stdio: ["ignore", out, out] })
        fs.writeFileSync(pidfile, String(child.pid))
        child.unref()
    ' "$logfile" "$pidfile" "$@"
}

stop_background() {
    local name="$1"
    local pidfile="$PID_DIR/$name.pid"
    if [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
        local pid
        pid="$(cat "$pidfile")"
        log "Stopping $name (pid $pid)."
        # start_background detaches into its own process group, so kill the
        # whole group: npm/sh wrappers spawn grandchildren (vite, emulators)
        # that a plain kill + pkill -P would orphan, leaving them squatting on
        # dev ports after "down" reports success.
        kill -- "-$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true
        pkill -P "$pid" 2>/dev/null || true
    fi
    rm -f "$pidfile"
}

process_status() {
    local name="$1"
    local pidfile="$PID_DIR/$name.pid"
    if [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
        echo "up (pid $(cat "$pidfile"))"
    else
        echo "down"
    fi
}
