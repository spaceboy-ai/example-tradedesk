/**
 * The one test-identity address rule (the Spaceboy platform's TestIdentity.ts
 * uses the same function and test vectors). Test identities live under
 * reserved, non-routable `.test` domains (RFC 2606):
 * `<persona>@<deploy-slug>.dev.spaceboy.test`. Real sign-in refuses them,
 * the kernel never mails them, and only a platform test session may carry
 * one (Services/Identity/TestSession.ts).
 */

/** Reserved test-identity domain suffixes (current and legacy brand). */
export const TEST_IDENTITY_DOMAIN_SUFFIXES = [".spaceboy.test", ".repobot.test"] as const

/**
 * An address split into its local part and domain, lower-cased with a
 * trailing dot removed from the domain; undefined unless there is exactly
 * one "@" with something on both sides.
 */
export function normalizeEmailAddress(email: string): { localPart: string; domain: string } | undefined {
    const parts = email.trim().toLowerCase().split("@")
    if (parts.length !== 2) {
        return undefined
    }
    const localPart = parts[0]
    const domain = parts[1].replace(/\.$/, "")
    if (localPart === "" || domain === "") {
        return undefined
    }
    return { localPart, domain }
}

/** Whether an address is under a reserved test-identity domain. */
export function isTestIdentityEmail(email: string): boolean {
    const normalized = normalizeEmailAddress(email)
    if (normalized === undefined) {
        return false
    }
    return TEST_IDENTITY_DOMAIN_SUFFIXES.some(
        (suffix) => normalized.domain.endsWith(suffix) || `.${normalized.domain}` === suffix,
    )
}

/** The reserved test domain of one deployment. */
export function testIdentityDomain(deploySlug: string): string {
    return `${deploySlug}.dev.spaceboy.test`
}

/**
 * Mail is never sent to a test identity. Returns true (and logs one
 * structured line) when the recipient must be dropped. Every mail path
 * calls this: MailService and each MailWrapper.
 */
export function suppressTestIdentityMail(toEmail: string, via: string): boolean {
    if (!isTestIdentityEmail(toEmail)) {
        return false
    }
    console.info(
        JSON.stringify({ event: "mail.test_session_suppressed", testSession: true, via, to: toEmail }),
    )
    return true
}
