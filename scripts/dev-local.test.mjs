// Local development in an agent's command loop (the rideshare trial, friction
// 81): dev:up returns once the stack answers, dev:status reports it with an
// exit code, and dev:down stops only what this checkout started. No dev
// script may name, adopt or stop a container it did not create: a fake docker
// plays a shared machine where another project's base-local-core and
// base-local-test (and a third project's labelled container) are running.

import assert from "node:assert/strict"
import { execFile, spawn, spawnSync } from "node:child_process"
import {
    chmodSync,
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const roots = []
after(() => {
    for (const root of roots) {
        spawnSync("bash", ["scripts/dev-down.sh"], { cwd: root, env: fakeEnv(root), stdio: "ignore" })
        rmSync(root, { recursive: true, force: true })
    }
})

const SCRIPTS = [
    "scripts/lib/common.sh",
    "scripts/lib/stack-class.mjs",
    "scripts/lib/embedded-pg.mjs",
    "scripts/dev-up.sh",
    "scripts/dev-db.sh",
    "scripts/dev-down.sh",
    "scripts/dev-status.sh",
    "scripts/bootstrap-env.mjs",
    "env.manifest.json",
]

/** A throwaway checkout with the real dev scripts and a stub web app that answers 200. */
function makeCheckout(name = "rideshare-app") {
    const root = path.join(mkdtempSync(path.join(tmpdir(), "dev-local-")), name)
    // The checkout itself: dev-down must run inside it to stop what the test started.
    roots.push(root)
    for (const relative of SCRIPTS) {
        mkdirSync(path.dirname(path.join(root, relative)), { recursive: true })
        cpSync(path.join(repoRoot, relative), path.join(root, relative))
    }
    const manifest = JSON.parse(readFileSync(path.join(repoRoot, "env.manifest.json"), "utf8"))
    for (const pkg of new Set(manifest.vars.map((entry) => entry.package)))
        mkdirSync(path.join(root, pkg), { recursive: true })
    mkdirSync(path.join(root, "firebase/functions/generated"), { recursive: true })
    mkdirSync(path.join(root, "web/app/src/generated"), { recursive: true })
    writeFileSync(
        path.join(root, "repobot.deploy.json"),
        JSON.stringify({ packKey: "influencer", base: "landing", clientOnly: true, capabilities: [] }),
    )
    writeFileSync(
        path.join(root, "package.json"),
        JSON.stringify({ name: "fixture", private: true, workspaces: ["web/app"] }),
    )
    writeFileSync(
        path.join(root, "web/app/package.json"),
        JSON.stringify({ name: "fixture-web", private: true, scripts: { dev: "node dev-server.mjs" } }),
    )
    writeFileSync(
        path.join(root, "web/app/dev-server.mjs"),
        'import http from "node:http"\nconst port = Number(process.argv[process.argv.indexOf("--port") + 1])\nhttp.createServer((req, res) => res.end("ok")).listen(port, "127.0.0.1")\n',
    )
    writeFakeDocker(root)
    return root
}

/**
 * A docker that keeps its containers in <root>/.fake-docker/state.json and
 * logs every call. `run` starts a real TCP listener on the mapped port (so
 * the port waits pass) and `stop` ends it.
 */
function writeFakeDocker(root) {
    const dir = path.join(root, ".fake-docker")
    mkdirSync(dir, { recursive: true })
    writeFileSync(
        path.join(dir, "state.json"),
        JSON.stringify({
            "base-local-core": { running: true, labels: {}, port: "5432" },
            "base-local-test": { running: true, labels: {}, port: "5433" },
            "spaceboy-other-0123456789ab-core": {
                running: true,
                labels: { "dev.spaceboy.checkout": "0123456789ab" },
                port: "55999",
            },
        }),
    )
    const fake = `#!/usr/bin/env node
const fs = require("node:fs"), path = require("node:path"), { spawn } = require("node:child_process")
const dir = ${JSON.stringify(dir)}
const file = path.join(dir, "state.json")
const state = JSON.parse(fs.readFileSync(file, "utf8"))
const args = process.argv.slice(2)
fs.appendFileSync(path.join(dir, "calls.log"), args.join(" ") + "\\n")
const save = () => fs.writeFileSync(file, JSON.stringify(state))
const name = args[args.length - 1]
switch (args[0]) {
    case "info": process.exit(0)
    case "ps": {
        const all = args.includes("-a")
        for (const [n, c] of Object.entries(state)) if (all || c.running) console.log(n)
        process.exit(0)
    }
    case "inspect": {
        const c = state[name]
        if (!c) process.exit(1)
        const format = args[args.indexOf("-f") + 1]
        if (format.includes("Labels")) console.log(c.labels["dev.spaceboy.checkout"] ?? "<no value>")
        else console.log(c.port)
        process.exit(0)
    }
    case "port": { const c = state[args[1]]; console.log("0.0.0.0:" + c.port); process.exit(0) }
    case "run": {
        const n = args[args.indexOf("--name") + 1]
        const labels = {}
        args.forEach((a, i) => { if (a === "--label") { const [k, v] = args[i + 1].split("="); labels[k] = v } })
        const port = args[args.indexOf("-p") + 1].split(":")[0]
        const child = spawn(process.execPath, ["-e", "require('node:net').createServer(()=>{}).listen(" + port + ", '127.0.0.1')"], { detached: true, stdio: "ignore" })
        child.unref()
        state[n] = { running: true, labels, port, pid: child.pid }
        save(); console.log("id"); process.exit(0)
    }
    case "start": { state[name].running = true; save(); process.exit(0) }
    case "stop": {
        const c = state[name]
        if (!c) process.exit(1)
        if (c.pid) try { process.kill(c.pid) } catch {}
        c.running = false; save(); console.log(name); process.exit(0)
    }
    case "exec": process.exit(0)
    default: console.error("unexpected docker " + args.join(" ")); process.exit(9)
}
`
    writeFileSync(path.join(dir, "docker"), fake)
    chmodSync(path.join(dir, "docker"), 0o755)
}

function fakeEnv(root, extra = {}) {
    return {
        ...process.env,
        PATH: `${path.join(root, ".fake-docker")}:${process.env.PATH}`,
        DB_MODE: "docker",
        ...extra,
    }
}
const calls = (root) => {
    const log = path.join(root, ".fake-docker", "calls.log")
    return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []
}
const dockerState = (root) => JSON.parse(readFileSync(path.join(root, ".fake-docker", "state.json"), "utf8"))
const freePort = () => 47000 + Math.floor(Math.random() * 2000)

test("dev:up returns once the stack answers; dev:status reports it; dev:down stops it", async () => {
    const root = makeCheckout()
    const webPort = freePort()
    const started = Date.now()
    const up = await execFileAsync("bash", ["scripts/dev-up.sh"], {
        cwd: root,
        env: fakeEnv(root, { DB_MODE: "embedded", PORT: String(webPort) }),
        timeout: 120_000,
    })
    assert.ok(Date.now() - started < 120_000)
    assert.match(up.stdout, new RegExp(`web: +http://127\\.0\\.0\\.1:${webPort}`))
    assert.match(up.stdout, /pid file .*web\.pid, log .*web\.log/)
    assert.match(up.stdout, /npm run dev:status checks it/)
    assert.equal(
        (await fetch(`http://127.0.0.1:${webPort}/`)).status,
        200,
        "still serving after dev:up returned",
    )

    const status = spawnSync("bash", ["scripts/dev-status.sh"], {
        cwd: root,
        env: fakeEnv(root),
        encoding: "utf8",
    })
    assert.equal(status.status, 0, status.stdout + status.stderr)
    assert.match(status.stdout, new RegExp(`web +up \\(pid \\d+\\) +${webPort}`))

    const down = spawnSync("bash", ["scripts/dev-down.sh"], {
        cwd: root,
        env: fakeEnv(root),
        encoding: "utf8",
    })
    assert.equal(down.status, 0, down.stderr)
    await new Promise((resolve) => setTimeout(resolve, 300))
    await assert.rejects(fetch(`http://127.0.0.1:${webPort}/`), "the web server is gone")
    const after = spawnSync("bash", ["scripts/dev-status.sh"], {
        cwd: root,
        env: fakeEnv(root),
        encoding: "utf8",
    })
    assert.equal(after.status, 1)
})

test("dev:up --follow stays in the foreground (the platform sandbox's mode)", async () => {
    const root = makeCheckout()
    const webPort = freePort()
    const child = spawn("bash", ["scripts/dev-up.sh", "--follow"], {
        cwd: root,
        env: fakeEnv(root, { DB_MODE: "embedded", PORT: String(webPort) }),
        stdio: ["ignore", "pipe", "pipe"],
        detached: true,
    })
    let out = ""
    child.stdout.on("data", (chunk) => (out += chunk))
    const deadline = Date.now() + 60_000
    while (!out.includes("Press Ctrl+C") && Date.now() < deadline)
        await new Promise((r) => setTimeout(r, 200))
    assert.match(out, /Press Ctrl\+C/)
    assert.equal(child.exitCode, null, "still running")
    // The whole group: bash and the tail it runs (which holds the pipe open).
    process.kill(-child.pid, "SIGTERM")
    child.stdout.destroy()
    child.stderr.destroy()
    assert.match(readFileSync(path.join(repoRoot, "repobot.sandbox.json"), "utf8"), /dev-up\.sh --follow/)
})

test("on a machine with other projects' containers, dev:down stops none of them", () => {
    const root = makeCheckout()
    const down = spawnSync("bash", ["scripts/dev-down.sh"], {
        cwd: root,
        env: fakeEnv(root),
        encoding: "utf8",
    })
    assert.equal(down.status, 0, down.stderr)
    assert.deepEqual(
        calls(root).filter((call) => call.startsWith("stop")),
        [],
    )
    for (const container of Object.values(dockerState(root))) assert.equal(container.running, true)
})

test("dev:db makes this checkout's own labelled container; dev:down stops exactly that one", () => {
    const root = makeCheckout()
    const port = freePort()
    const db = spawnSync("bash", ["scripts/dev-db.sh"], {
        cwd: root,
        env: fakeEnv(root, { DB_PORT: String(port) }),
        encoding: "utf8",
    })
    assert.equal(db.status, 0, db.stdout + db.stderr)
    const id = spawnSync("bash", ["-c", "source scripts/lib/common.sh; echo $CHECKOUT_ID"], {
        cwd: root,
        encoding: "utf8",
    }).stdout.trim()
    const ours = `spaceboy-rideshare-app-${id}-core`
    assert.equal(dockerState(root)[ours]?.labels["dev.spaceboy.checkout"], id)
    assert.equal(
        readFileSync(path.join(root, ".dev", "started", "db-core"), "utf8").trim(),
        `docker ${ours} ${port}`,
    )
    assert.deepEqual(
        calls(root).filter((call) => /base-local|other-0123/.test(call)),
        [],
        "never touched another container",
    )

    const down = spawnSync("bash", ["scripts/dev-down.sh"], {
        cwd: root,
        env: fakeEnv(root),
        encoding: "utf8",
    })
    assert.equal(down.status, 0, down.stderr)
    assert.deepEqual(
        calls(root).filter((call) => call.startsWith("stop")),
        [`stop ${ours}`],
    )
    const state = dockerState(root)
    assert.equal(state[ours].running, false)
    assert.equal(state["base-local-core"].running, true)
    assert.equal(state["base-local-test"].running, true)
    assert.equal(state["spaceboy-other-0123456789ab-core"].running, true)
})

test("a record naming a container without this checkout's label is not stopped", () => {
    const root = makeCheckout()
    mkdirSync(path.join(root, ".dev", "started"), { recursive: true })
    writeFileSync(path.join(root, ".dev", "started", "db-core"), "docker base-local-core 5432\n")
    const down = spawnSync("bash", ["scripts/dev-down.sh"], {
        cwd: root,
        env: fakeEnv(root),
        encoding: "utf8",
    })
    assert.equal(down.status, 0)
    assert.match(
        down.stdout + down.stderr,
        /base-local-core does not carry this checkout's label; left running/,
    )
    assert.equal(dockerState(root)["base-local-core"].running, true)
})

test("a same-named container without this checkout's label is refused, not adopted", () => {
    const root = makeCheckout()
    const id = spawnSync("bash", ["-c", "source scripts/lib/common.sh; echo $CHECKOUT_ID"], {
        cwd: root,
        encoding: "utf8",
    }).stdout.trim()
    const state = dockerState(root)
    state[`spaceboy-rideshare-app-${id}-core`] = { running: true, labels: {}, port: "5432" }
    writeFileSync(path.join(root, ".fake-docker", "state.json"), JSON.stringify(state))
    const db = spawnSync("bash", ["scripts/dev-db.sh"], {
        cwd: root,
        env: fakeEnv(root, { DB_PORT: String(freePort()) }),
        encoding: "utf8",
    })
    assert.notEqual(db.status, 0)
    assert.match(db.stderr, /does not carry this checkout's label/)
    assert.deepEqual(
        calls(root).filter((call) => /^(run|start|stop)/.test(call)),
        [],
    )
})

test("two checkouts get different container names", () => {
    const a = makeCheckout("shop")
    const b = makeCheckout("shop")
    const name = (root) =>
        spawnSync("bash", ["-c", "source scripts/lib/common.sh; db_container_name core"], {
            cwd: root,
            encoding: "utf8",
        }).stdout.trim()
    assert.notEqual(name(a), name(b))
    assert.match(name(a), /^spaceboy-shop-[0-9a-f]{12}-core$/)
})

test("no dev script names a fixed, machine-wide container", () => {
    const offenders = []
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name)
            if (entry.isDirectory()) walk(full)
            else if (/\.(sh|mjs|ts)$/.test(entry.name) && !entry.name.endsWith(".test.mjs")) {
                if (/base-local-(core|test)/.test(readFileSync(full, "utf8")))
                    offenders.push(path.relative(repoRoot, full))
            }
        }
    }
    walk(path.join(repoRoot, "scripts"))
    assert.deepEqual(offenders, [])
})
