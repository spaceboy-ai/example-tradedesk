import { ApolloError, gql, useMutation, useQuery } from "@apollo/client"
import { Badge, Button, Checkbox, Input, Label, Select } from "@ui"
import React, { useState } from "react"
import { runtime } from "../../Config/Runtime"
import * as styles from "./SettingsPage.styles.css"

// The documents live here (not in src/Graphql/Operations) so a project
// refreshed onto this kernel gets the card without regenerating its hooks;
// the API is Graphql/Core/Identity/AccessToken.gql.
const ACCESS_TOKENS = gql`
    query SettingsAccessTokens {
        accessTokens {
            id
            name
            displayPrefix
            readOnly
            operator
            status
            createdTime
            expiresTime
            lastUsedTime
            lastUsedIp
            lastUsedUserAgent
        }
    }
`

const CREATE_ACCESS_TOKEN = gql`
    mutation SettingsCreateAccessToken($input: CreateAccessTokenInput!) {
        createAccessToken(input: $input) {
            secret
            accessToken {
                id
            }
        }
    }
`

const REVOKE_ACCESS_TOKEN = gql`
    mutation SettingsRevokeAccessToken($input: RevokeAccessTokenInput!) {
        revokeAccessToken(input: $input) {
            id
            status
        }
    }
`

interface AccessTokenRow {
    id: string
    name: string
    displayPrefix: string
    readOnly: boolean
    operator: boolean
    status: "ACTIVE" | "EXPIRED" | "REVOKED"
    createdTime: string
    expiresTime: string
    lastUsedTime: string | null
    lastUsedIp: string | null
    lastUsedUserAgent: string | null
}

const expiryOptions = [
    { value: "30", label: "30 days" },
    { value: "90", label: "90 days" },
    { value: "365", label: "1 year" },
]

function formatDate(value: string | null): string {
    return value === null ? "never" : new Date(value).toLocaleDateString()
}

/** "from 203.0.113.7" plus the User-Agent on hover; empty when nothing was recorded. */
function lastUsedFrom(token: AccessTokenRow): React.ReactNode {
    if (token.lastUsedTime === null || (token.lastUsedIp === null && token.lastUsedUserAgent === null)) {
        return null
    }
    return (
        <>
            {" "}
            from{" "}
            <span title={token.lastUsedUserAgent ?? undefined}>
                {token.lastUsedIp ?? "an unknown address"}
                {token.lastUsedUserAgent !== null ? ` (${shortUserAgent(token.lastUsedUserAgent)})` : ""}
            </span>
        </>
    )
}

/** The first product token of a User-Agent ("curl/8.7.1", "Mozilla/5.0"), enough to tell callers apart. */
function shortUserAgent(userAgent: string): string {
    const first = userAgent.split(/\s+/)[0] ?? userAgent
    return first.length > 40 ? `${first.slice(0, 40)}…` : first
}

/**
 * Personal access tokens (docs/clients.md): credentials for the caller's own
 * scripts, CLIs, bots and desktop shells. A token acts as this user, with the
 * same access; read-only tokens cannot change anything. The secret is shown
 * once, right after creating it.
 */
export function AccessTokensCard(): React.ReactElement {
    const { data, loading, refetch } = useQuery<{ accessTokens: AccessTokenRow[] }>(ACCESS_TOKENS, {
        fetchPolicy: "cache-and-network",
    })
    const [createToken] = useMutation<{ createAccessToken: { secret: string } }>(CREATE_ACCESS_TOKEN)
    const [revokeToken] = useMutation(REVOKE_ACCESS_TOKEN)
    const [name, setName] = useState("")
    const [days, setDays] = useState("90")
    const [readOnly, setReadOnly] = useState(false)
    const [secret, setSecret] = useState<string>()
    const [copied, setCopied] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string>()
    // The API refuses read-write and long-lived tokens without a sign-in in
    // the last 10 minutes (FAILED_PRECONDITION): offer to sign in again.
    const [needsSignIn, setNeedsSignIn] = useState(false)

    const act = async (action: () => Promise<void>): Promise<void> => {
        setError(undefined)
        setNeedsSignIn(false)
        setBusy(true)
        try {
            await action()
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "The request failed.")
            if (
                caught instanceof ApolloError &&
                caught.graphQLErrors.some((entry) => entry.extensions?.code === "FAILED_PRECONDITION")
            ) {
                setNeedsSignIn(true)
            }
        } finally {
            setBusy(false)
        }
    }

    const create = (): Promise<void> =>
        act(async () => {
            const result = await createToken({
                variables: { input: { name: name.trim(), expiresInDays: Number(days), readOnly } },
            })
            setSecret(result.data?.createAccessToken.secret)
            setCopied(false)
            setName("")
            setReadOnly(false)
            await refetch()
        })

    const revoke = (id: string): Promise<void> =>
        act(async () => {
            await revokeToken({ variables: { input: { objectId: id } } })
            await refetch()
        })

    const tokens = (data?.accessTokens ?? []).filter((token) => token.status === "ACTIVE")

    return (
        <section className={styles.card} aria-label="Access tokens">
            <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Access tokens</h2>
            </div>
            <p className={styles.cardDescription}>
                For your own scripts, bots and desktop tools. A token can do what you can do in this app; a
                read-only token can only read. Give a bot its own user rather than your token. You get an
                email whenever a token is created; read-write tokens and tokens longer than 30 days need a
                recent sign-in.
            </p>

            {secret !== undefined ? (
                <>
                    <p className={styles.cardDescription}>
                        Copy the token now: it is shown only once. Your script sends it as a bearer token with
                        each API request.
                    </p>
                    <pre className={styles.fieldValue}>{secret}</pre>
                    <div className={styles.actionsRow}>
                        <Button
                            variant="secondary"
                            onClick={() =>
                                void navigator.clipboard.writeText(secret).then(
                                    () => setCopied(true),
                                    () => setError("Copy failed; select the token and copy it."),
                                )
                            }
                        >
                            {copied ? "Copied" : "Copy token"}
                        </Button>
                        <Button variant="secondary" onClick={() => setSecret(undefined)}>
                            Done
                        </Button>
                    </div>
                </>
            ) : null}

            {tokens.map((token) => (
                <div className={styles.fieldRow} key={token.id}>
                    <span className={styles.fieldLabel}>
                        {token.name} {token.readOnly ? <Badge tone="info">Read-only</Badge> : null}
                        {token.operator ? <Badge tone="warning">Operator</Badge> : null}
                    </span>
                    <span className={styles.fieldValue}>
                        <code>{token.displayPrefix}…</code> · last used {formatDate(token.lastUsedTime)}
                        {lastUsedFrom(token)} · expires {formatDate(token.expiresTime)}{" "}
                        <Button variant="danger" onClick={() => void revoke(token.id)} disabled={busy}>
                            Revoke
                        </Button>
                    </span>
                </div>
            ))}
            {!loading && tokens.length === 0 ? (
                <p className={styles.cardDescription}>No active tokens.</p>
            ) : null}

            <form
                className={styles.passwordForm}
                onSubmit={(event) => {
                    event.preventDefault()
                    void create()
                }}
            >
                <Label htmlFor="settings-access-token-name">Name</Label>
                <Input
                    id="settings-access-token-name"
                    placeholder="Nightly export"
                    maxLength={80}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                />
                <Label htmlFor="settings-access-token-expiry">Expires after</Label>
                <Select
                    id="settings-access-token-expiry"
                    value={days}
                    onValueChange={setDays}
                    options={expiryOptions}
                />
                <Checkbox
                    id="settings-access-token-read-only"
                    checked={readOnly}
                    onCheckedChange={setReadOnly}
                    label="Read-only"
                    description="Refuse every change made with this token."
                />
                <div className={styles.actionsRow}>
                    <Button type="submit" disabled={busy || name.trim() === ""}>
                        {busy ? "Creating…" : "Create token"}
                    </Button>
                </div>
            </form>

            {error !== undefined ? <p className={styles.errorMessage}>{error}</p> : null}
            {needsSignIn ? (
                <div className={styles.actionsRow}>
                    <Button variant="secondary" onClick={() => void runtime.authClient.signOut()}>
                        Sign in again
                    </Button>
                </div>
            ) : null}
        </section>
    )
}
