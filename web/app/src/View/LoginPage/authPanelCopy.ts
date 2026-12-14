// The sign-in panel's default subheadline: one sentence that is true for the
// methods this deploy has (LoginPage, docs/auth.md "Sign-in copy").

const OAUTH_NAMES: Record<string, string> = {
    google: "Google",
    apple: "Apple",
    github: "GitHub",
    facebook: "Facebook",
    discord: "Discord",
    x: "X",
    linkedin: "LinkedIn",
}

/** One true sentence about how to sign in, from the configured methods. */
export function methodSentence(methods: readonly string[]): string {
    const ways: string[] = []
    if (methods.includes("email-code")) ways.push("a code sent to your email")
    if (methods.includes("password")) ways.push("your email and password")
    const providers = methods
        .filter((method) => OAUTH_NAMES[method] !== undefined)
        .map((method) => OAUTH_NAMES[method]!)
    if (providers.length > 0) ways.push(`your ${providers.join(" or ")} account`)
    if (ways.length === 0)
        return methods.includes("anonymous") ? "Continue as a guest." : "Sign in to continue."
    const list = ways.length === 1 ? ways[0] : `${ways.slice(0, -1).join(", ")} or ${ways[ways.length - 1]}`
    return `Sign in with ${list}.`
}
