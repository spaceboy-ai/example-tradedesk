// `npm run dev:token` prints a token the local verifier accepts, never the secret.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHmac } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "dev-token.mjs")
const secretHex = "ab".repeat(32)

function run(args, env = {}) {
    return spawnSync("node", [script, ...args], {
        encoding: "utf8",
        env: { ...process.env, LOCAL_AUTH_SECRET: secretHex, ...env },
    })
}

function verify(token) {
    const [header, payload, signature] = token.split(".")
    const expected = createHmac("sha256", Buffer.from(secretHex, "hex"))
        .update(`${header}.${payload}`)
        .digest("base64url")
    assert.equal(signature, expected)
    return JSON.parse(Buffer.from(payload, "base64url").toString())
}

test("prints one signed token and nothing else", () => {
    const result = run([])
    assert.equal(result.status, 0)
    const claims = verify(result.stdout.trim())
    assert.equal(result.stdout.trim().split("\n").length, 1)
    assert.equal(claims.sub, "local-dev-user")
    assert.equal(claims.aud, "authenticated")
    assert.ok(!result.stdout.includes(secretHex) && !result.stderr.includes(secretHex))
})

test("--email and --sub pick another local user; --out writes a 0600 file and prints only its path", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "dev-token-"))
    try {
        const file = path.join(dir, "token")
        const result = run(["--email", "a@b.test", "--sub", "u1", "--out", file])
        assert.equal(result.stdout.trim(), file)
        const claims = verify(readFileSync(file, "utf8").trim())
        assert.equal(claims.email, "a@b.test")
        assert.equal(claims.sub, "u1")
        assert.equal(statSync(file).mode & 0o777, 0o600)
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})
