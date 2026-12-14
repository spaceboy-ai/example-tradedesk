import crypto from "node:crypto"

/**
 * Password hashing for the built-in auth service: scrypt from node:crypto —
 * memory-hard, no native/npm dependency. Parameters are encoded into the
 * stored string so they can be raised later without invalidating existing
 * hashes.
 *
 * Format: "scrypt.v2$N$r$p$<salt base64>$<hash base64>"
 *
 * The scheme tag is also a provenance mark. Hashes tagged "scrypt" (no
 * version) were written before 2026-11-26, when POST /signup could write a
 * caller's password onto somebody else's existing identity; nothing in such
 * a row says who chose the password, so sign-in treats every one of them as
 * absent (isHonouredPasswordHash). "scrypt.v2" hashes are only ever written
 * for a new address awaiting its own confirmation or by the signed-in owner.
 */
const CURRENT_SCHEME = "scrypt.v2"
const LEGACY_SCHEME = "scrypt"

const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const KEY_LENGTH = 32
const SALT_LENGTH = 16

export async function hashPassword(password: string): Promise<string> {
    const salt = crypto.randomBytes(SALT_LENGTH)
    const hash = await scrypt(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
    return [
        CURRENT_SCHEME,
        String(SCRYPT_N),
        String(SCRYPT_R),
        String(SCRYPT_P),
        salt.toString("base64"),
        hash.toString("base64"),
    ].join("$")
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
    const parts = storedHash.split("$")
    if (parts.length !== 6 || (parts[0] !== CURRENT_SCHEME && parts[0] !== LEGACY_SCHEME)) {
        return false
    }
    const [, nRaw, rRaw, pRaw, saltBase64, hashBase64] = parts
    const salt = Buffer.from(saltBase64, "base64")
    const expected = Buffer.from(hashBase64, "base64")
    const actual = await scrypt(password, salt, Number(nRaw), Number(rRaw), Number(pRaw))
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
}

/**
 * Whether a stored hash may sign anyone in: only hashes written by the fixed
 * flows. A null, legacy ("scrypt$...") or unrecognised value is treated as no
 * password at all.
 */
export function isHonouredPasswordHash(storedHash: string | null): storedHash is string {
    return storedHash !== null && storedHash.startsWith(`${CURRENT_SCHEME}$`)
}

function scrypt(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        crypto.scrypt(
            password,
            salt,
            KEY_LENGTH,
            { N: n, r, p, maxmem: 128 * n * r * 2 },
            (error, derivedKey) => {
                if (error) reject(error)
                else resolve(derivedKey)
            },
        )
    })
}

/** SHA-256 hex digest, used to store OTP codes and refresh tokens at rest. */
export function sha256Hex(value: string): string {
    return crypto.createHash("sha256").update(value).digest("hex")
}
