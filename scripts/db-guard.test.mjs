// The database port guard (scripts/lib/common.sh require_db_port_choice) per environment shape.
// Each case runs with an empty environment and no terminal, like the platform's gate would.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

function guard(env, pathValue = "/usr/bin:/bin") {
    return spawnSync(
        "bash",
        [
            "-c",
            `source scripts/lib/common.sh; require_db_port_choice DB_PORT 5432 "$(db_container_name core)"; echo "port=$DB_PORT"`,
        ],
        {
            cwd: repoRoot,
            env: { PATH: pathValue, HOME: process.env.HOME, ...env },
            stdio: ["ignore", "pipe", "pipe"],
            encoding: "utf8",
        },
    )
}
const withDocker = (() => {
    const dir = path.join(repoRoot, ".dev", "fake-bin")
    spawnSync("bash", [
        "-c",
        `mkdir -p ${dir} && printf '#!/bin/sh\\n' > ${dir}/docker && chmod +x ${dir}/docker`,
    ])
    return `${dir}:/usr/bin:/bin`
})()

test("developer machine (docker present) with nothing set refuses and names the variable", () => {
    const r = guard({ DB_MODE: "docker" }, withDocker)
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /DB_PORT is not set[\s\S]*ALLOW_DEFAULT_DB=1/)
})

test("an explicit DB_PORT runs", () => {
    const r = guard({ DB_MODE: "docker", DB_PORT: "55980" }, withDocker)
    assert.equal(r.status, 0)
    assert.match(r.stdout, /port=55980/)
})

test("the opt-in runs and uses the conventional port", () => {
    const r = guard({ DB_MODE: "docker", ALLOW_DEFAULT_DB: "1" }, withDocker)
    assert.equal(r.status, 0)
    assert.match(r.stdout, /port=5432/)
})

test("platform sandbox shape (DB_MODE=embedded, as repobot.sandbox.json sets) runs", () => {
    const r = guard({ DB_MODE: "embedded" }, withDocker)
    assert.equal(r.status, 0)
    assert.match(r.stdout, /port=5432/)
})

// A PATH with only the tools common.sh needs and no docker. /usr/bin:/bin is not enough: CI runners
// ship docker in /usr/bin, so that PATH is a dockerful machine there.
const withoutDocker = (() => {
    const dir = path.join(repoRoot, ".dev", "fake-bin-no-docker")
    spawnSync("bash", [
        "-c",
        `mkdir -p ${dir} && for c in bash dirname mkdir basename tr sed cut shasum sha256sum perl; do p="$(command -v $c)" && ln -sf "$p" ${dir}/$c; done; true`,
    ])
    return dir
})()

test("platform sandbox shape (no docker on the machine, DB_MODE unset) runs", () => {
    const r = guard({}, withoutDocker)
    assert.equal(r.status, 0)
})

// dev-db.sh: an explicit port that disagrees with this checkout's container's own mapping is
// refused, never guessed. The fake docker answers `info`, `ps` (nothing) and `inspect` (another port).
test("dev-db.sh refuses its container mapped to another port than the one set", () => {
    const dir = path.join(repoRoot, ".dev", "fake-bin-other-port")
    spawnSync("bash", [
        "-c",
        `mkdir -p ${dir} && printf '#!/bin/sh\\ncase "$1" in inspect) echo 5433 ;; info|ps) exit 0 ;; *) echo "unexpected docker $*" >&2; exit 9 ;; esac\\n' > ${dir}/docker && chmod +x ${dir}/docker`,
    ])
    const r = spawnSync("bash", ["scripts/dev-db.sh", "--test"], {
        cwd: repoRoot,
        env: {
            PATH: `${dir}:/usr/bin:/bin`,
            HOME: process.env.HOME,
            DB_MODE: "docker",
            DB_TEST_PORT: "56021",
        },
        stdio: ["ignore", "pipe", "pipe"],
        encoding: "utf8",
    })
    assert.notEqual(r.status, 0)
    assert.match(
        r.stderr,
        /container spaceboy-[a-z0-9-]+-[0-9a-f]{12}-test is mapped to port 5433, not the 56021 you set/,
    )
    assert.doesNotMatch(r.stderr, /unexpected docker/)
})

// The TypeScript entry points refuse before they connect: a dry invocation with nothing set exits
// non-zero naming the variables, and never opens a socket (there is nothing listening to reach).
const tsx = path.join(repoRoot, "node_modules", ".bin", "tsx")
function functionsScript(args, env) {
    return spawnSync(tsx, args, {
        cwd: path.join(repoRoot, "firebase", "functions"),
        // Empty URL variables win over a developer's firebase/functions/.env.local (dotenv never overrides).
        env: {
            PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
            HOME: process.env.HOME,
            DATABASE_URL: "",
            MIGRATE_DATABASE_URL: "",
            MIGRATE_TEST_DATABASE_URL: "",
            ...env,
        },
        stdio: ["ignore", "pipe", "pipe"],
        encoding: "utf8",
    })
}

test("migrate --test with no database configured refuses (exit 3) and names the variables", () => {
    const r = functionsScript(["scripts/migrate.ts", "--test"], {})
    assert.equal(r.status, 3, r.stdout + r.stderr)
    assert.match(
        r.stderr,
        /Scripts refuse to guess a database[\s\S]*DATABASE_URL[\s\S]*DB_HOST[\s\S]*ALLOW_DEFAULT_DB=1/,
    )
    assert.doesNotMatch(r.stdout, /migrate: target/)
})

test("migrate with a partial DB_* set refuses instead of mixing in defaults", () => {
    const r = functionsScript(["scripts/migrate.ts"], { DB_PORT: "56021" })
    assert.equal(r.status, 3, r.stdout + r.stderr)
    assert.match(r.stderr, /missing: DB_HOST, DB_NAME, DB_USER, DB_PASSWORD/)
})

test("drift-check with no database configured refuses before migrating", () => {
    const r = spawnSync("bash", ["scripts/drift-check.sh"], {
        cwd: path.join(repoRoot, "firebase", "functions"),
        env: {
            PATH: `${path.dirname(tsx)}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
            HOME: process.env.HOME,
        },
        stdio: ["ignore", "pipe", "pipe"],
        encoding: "utf8",
    })
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /drift-check: set DATABASE_URL/)
    assert.doesNotMatch(r.stdout, /applying SQL migrations/)
})
