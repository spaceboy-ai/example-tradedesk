// `npm run dev:token`: a fresh local-only auth token for a client of the local
// stack (a native app, curl, a test script), so nobody reads .env.local by hand.
//
//   npm run dev:token                    prints the token (one line, nothing else)
//   npm run dev:token -- --out <file>    writes it to <file> (mode 0600), prints only the path
//   npm run dev:token -- --email a@b.test --sub some-user    a different local user
//
// Send it as `Authorization: Bearer <token>` to the local GraphQL URL (it is
// accepted only while the functions run with AUTH_MODE=local, the default of
// `npm run dev:up`; deployed environments reject it). The signing secret never
// leaves this script.
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import crypto from "node:crypto"

function base64url(input) {
    return Buffer.from(input).toString("base64url")
}

// The same claims and signature as bootstrap-env.mjs's signLocalAuthToken (the
// functions' LocalTokenVerifier accepts both); kept here so this script has no
// sibling imports and runs from any copy of scripts/.
function signLocalAuthToken(
    secretHex,
    { sub = "local-dev-user", email = "dev@local.test", ttlSeconds = 60 * 60 * 24 * 365 } = {},
) {
    const header = { alg: "HS256", typ: "JWT" }
    const nowSeconds = Math.floor(Date.now() / 1000)
    const payload = {
        iss: "repobot-base-local",
        aud: "authenticated",
        sub,
        email,
        role: "authenticated",
        iat: nowSeconds,
        exp: nowSeconds + ttlSeconds,
    }
    const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`
    const signature = crypto
        .createHmac("sha256", Buffer.from(secretHex, "hex"))
        .update(signingInput)
        .digest("base64url")
    return `${signingInput}.${signature}`
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

function localAuthSecret() {
    if (process.env.LOCAL_AUTH_SECRET) return process.env.LOCAL_AUTH_SECRET
    const envPath = path.join(repoRoot, "firebase/functions/.env.local")
    if (existsSync(envPath)) {
        for (const line of readFileSync(envPath, "utf8").split("\n")) {
            if (line.startsWith("LOCAL_AUTH_SECRET=")) return line.slice("LOCAL_AUTH_SECRET=".length).trim()
        }
    }
    return undefined
}

function flag(name) {
    const at = process.argv.indexOf(`--${name}`)
    return at === -1 ? undefined : process.argv[at + 1]
}

const secret = localAuthSecret()
if (!secret) {
    console.error(
        "No local auth secret yet. Run `npm run bootstrap:env` (or `npm run dev:up`, which runs it), then try again.",
    )
    process.exit(1)
}
const token = signLocalAuthToken(secret, {
    ...(flag("sub") !== undefined ? { sub: flag("sub") } : {}),
    ...(flag("email") !== undefined ? { email: flag("email") } : {}),
})
const out = flag("out")
if (out !== undefined) {
    writeFileSync(out, `${token}\n`, { mode: 0o600 })
    console.log(out)
} else {
    console.log(token)
}
