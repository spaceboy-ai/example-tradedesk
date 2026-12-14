#!/usr/bin/env bash
# The state of what dev-up started in this checkout: web, functions, databases,
# with ports, pids and logs. Reads only this checkout's records (.dev/), never
# guesses a conventional port. Exit 0 when the stack is up, 1 when it is not
# (or partly down), so an agent can branch on it.

source "$(dirname "$0")/lib/common.sh"

DOWN=0
row() { printf '%-15s %-28s %-7s %s\n' "$1" "$2" "$3" "$4"; }
pid_state() {
    local pidfile="$PID_DIR/$1.pid"
    if [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then echo "pid $(cat "$pidfile")"; else echo ""; fi
}

row component state port logs
row --------- ----- ---- ----

WEB_PORT="$(cat "$DEV_DIR/web-port" 2>/dev/null || true)"
WEB_PID="$(pid_state web)"
if [ -n "$WEB_PID" ] && [ -n "$WEB_PORT" ] && port_open 127.0.0.1 "$WEB_PORT"; then
    row web "up ($WEB_PID)" "$WEB_PORT" "$LOG_DIR/web.log"
else
    row web "down" "${WEB_PORT:--}" "$LOG_DIR/web.log"
    DOWN=1
fi

FUNCTIONS_PORT="$(cat "$DEV_DIR/functions-port" 2>/dev/null || true)"
FUNCTIONS_PID="$(pid_state functions)"
if [ -n "$FUNCTIONS_PORT" ] || [ -n "$FUNCTIONS_PID" ]; then
    if [ -n "$FUNCTIONS_PID" ] && [ -n "$FUNCTIONS_PORT" ] && port_open 127.0.0.1 "$FUNCTIONS_PORT"; then
        row functions "up ($FUNCTIONS_PID)" "$FUNCTIONS_PORT" "$LOG_DIR/functions.log"
    else
        row functions "down" "${FUNCTIONS_PORT:--}" "$LOG_DIR/functions.log"
        DOWN=1
    fi
fi

for record in "$STARTED_DIR"/db-*; do
    [ -f "$record" ] || continue
    read -r kind name port <"$record" || true
    target="${record##*/db-}"
    if [ "$kind" = "docker" ]; then logs="docker logs $name"; else logs="$REPO_ROOT/.devdata/pg-$name.log"; fi
    if port_open 127.0.0.1 "$port"; then
        row "postgres-$target" "up ($kind)" "$port" "$logs"
    else
        row "postgres-$target" "down ($kind)" "$port" "$logs"
        [ "$target" = "core" ] && DOWN=1
    fi
done

if [ -f "$DEV_DIR/stack-ready" ] && [ "$DOWN" = 0 ]; then
    echo
    echo "ready since $(cat "$DEV_DIR/stack-ready"): http://127.0.0.1:$WEB_PORT"
else
    echo
    echo "not up: npm run dev:up (it returns once everything answers)."
    DOWN=1
fi
exit "$DOWN"
