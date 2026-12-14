import { Badge, Button, Input, Label } from "@ui"
import React, { useState } from "react"
import { useSearchParams } from "react-router-dom"
import {
    useAcceptAccountInvitationMutation,
    useAccountInvitationPreviewQuery,
    useAccountInvitationsQuery,
    useAccountMembersQuery,
    useInviteToAccountMutation,
    useLeaveAccountMutation,
    useRemoveAccountMemberMutation,
    useRenameAccountMutation,
    useRevokeAccountInvitationMutation,
    useSetAccountMemberRoleMutation,
    useTeamAccountQuery,
} from "../generated/graphql/types"
import * as styles from "../View/Settings/SettingsPage.styles.css"

/** What every change refetches. */
const teamQueries = ["TeamAccount", "AccountMembers", "AccountInvitations", "CurrentUser"]

/** The link's parameter (TeamService.ACCOUNT_INVITATION_PARAM): /team?invitation=<token>. */
const INVITATION_PARAM = "invitation"

function messageOf(caught: unknown, fallback: string): string {
    return caught instanceof Error ? caught.message : fallback
}

/**
 * The account is the team (docs/authorization.md, "Shared data"): everyone
 * in it shares the app's account-keyed data. Owners name the account,
 * invite people by email link (they join as members), promote, demote and
 * remove them. The link lands here (`?invitation=`): the invitee sees who
 * invites them, into which account, and what accepting does, then decides.
 */
export function TeamCard({ currentUserId }: { currentUserId: string | undefined }): React.ReactElement {
    const [searchParams, setSearchParams] = useSearchParams()
    const invitationToken = searchParams.get(INVITATION_PARAM)

    const accountQuery = useTeamAccountQuery({ fetchPolicy: "network-only" })
    const account = accountQuery.data?.currentUser?.account ?? undefined
    const membersQuery = useAccountMembersQuery({ fetchPolicy: "network-only" })
    const members = membersQuery.data?.accountMembers ?? []
    const isOwner = members.some((member) => member.id === currentUserId && member.accountRole === "OWNER")
    const invitationsQuery = useAccountInvitationsQuery({
        skip: !isOwner,
        fetchPolicy: "network-only",
    })
    const previewQuery = useAccountInvitationPreviewQuery({
        skip: invitationToken === null,
        variables: { token: invitationToken ?? "" },
        fetchPolicy: "network-only",
    })
    const preview = previewQuery.data?.accountInvitationPreview

    const [accept, acceptState] = useAcceptAccountInvitationMutation()
    const [invite, inviteState] = useInviteToAccountMutation()
    const [revoke] = useRevokeAccountInvitationMutation()
    const [remove] = useRemoveAccountMemberMutation()
    const [setRole] = useSetAccountMemberRoleMutation()
    const [rename, renameState] = useRenameAccountMutation()
    const [leave, leaveState] = useLeaveAccountMutation()

    const [email, setEmail] = useState("")
    const [newName, setNewName] = useState<string>()
    const [lastLink, setLastLink] = useState<{ email: string; url: string; emailSent: boolean }>()
    const [error, setError] = useState<string>()
    const [notice, setNotice] = useState<string>()

    const run = async (action: () => Promise<unknown>, fallback: string): Promise<boolean> => {
        setError(undefined)
        setNotice(undefined)
        try {
            await action()
            return true
        } catch (caught) {
            setError(messageOf(caught, fallback))
            return false
        }
    }

    const dropInvitationParam = (): void => {
        searchParams.delete(INVITATION_PARAM)
        setSearchParams(searchParams, { replace: true })
    }

    const acceptInvitation = async (): Promise<void> => {
        if (invitationToken === null) {
            return
        }
        const ok = await run(
            () =>
                accept({
                    // The person read what accepting does just above the button.
                    variables: { input: { token: invitationToken, leaveCurrentAccount: true } },
                    refetchQueries: teamQueries,
                }),
            "The invitation could not be accepted.",
        )
        if (ok) {
            dropInvitationParam()
            setNotice(`You joined ${preview?.accountName ?? "the team"}.`)
        }
    }

    const sendInvite = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        const address = email.trim()
        if (address === "") {
            return
        }
        await run(async () => {
            const result = await invite({
                variables: { input: { email: address } },
                refetchQueries: ["AccountInvitations"],
            })
            const link = result.data?.inviteToAccount
            if (link) {
                const url = new URL(link.acceptUrl, window.location.origin).toString()
                setLastLink({ email: link.invitation.email, url, emailSent: link.emailSent })
                setEmail("")
            }
        }, "The invitation could not be sent.")
    }

    const saveName = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        const ok = await run(
            () => rename({ variables: { input: { name: newName ?? "" } }, refetchQueries: teamQueries }),
            "Renaming failed.",
        )
        if (ok) {
            setNewName(undefined)
        }
    }

    return (
        <section className={styles.card} aria-label="Team">
            <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Team</h2>
            </div>
            <p className={styles.cardDescription}>Everyone here shares this account's data.</p>

            {invitationToken !== null ? (
                <div className={styles.passwordForm} aria-label="Invitation">
                    {preview === undefined ? (
                        <span className={styles.fieldValue}>
                            {previewQuery.error ? previewQuery.error.message : "Loading the invitation…"}
                        </span>
                    ) : preview.alreadyMember ? (
                        <span className={styles.fieldValue}>
                            You are already in {preview.accountName}.{" "}
                            <Button variant="secondary" size="sm" onClick={dropInvitationParam}>
                                Close
                            </Button>
                        </span>
                    ) : (
                        <>
                            <span className={styles.fieldValue}>
                                <strong>{preview.invitedByName}</strong> ({preview.invitedByEmail}) invited
                                you to join <strong>{preview.accountName}</strong>.
                            </span>
                            <span className={styles.fieldValue}>
                                You will leave your current account. What you made there stays behind and you
                                will not be able to open it.
                            </span>
                            <div className={styles.actionsRow}>
                                <Button
                                    onClick={() => void acceptInvitation()}
                                    disabled={acceptState.loading}
                                >
                                    {acceptState.loading ? "Joining…" : "Leave my account and join"}
                                </Button>
                                <Button variant="secondary" onClick={dropInvitationParam}>
                                    Not now
                                </Button>
                            </div>
                        </>
                    )}
                </div>
            ) : null}

            {account !== undefined ? (
                <div className={styles.fieldRow}>
                    <span className={styles.fieldLabel}>Account name</span>
                    {newName === undefined ? (
                        <span className={styles.fieldValue}>
                            {account.name}{" "}
                            {isOwner ? (
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => setNewName(account.name)}
                                >
                                    Rename
                                </Button>
                            ) : null}
                        </span>
                    ) : (
                        <form className={styles.actionsRow} onSubmit={(event) => void saveName(event)}>
                            <Input
                                aria-label="Account name"
                                value={newName}
                                maxLength={60}
                                onChange={(event) => setNewName(event.target.value)}
                            />
                            <Button
                                type="submit"
                                size="sm"
                                disabled={renameState.loading || newName.trim() === ""}
                            >
                                Save
                            </Button>
                            <Button variant="secondary" size="sm" onClick={() => setNewName(undefined)}>
                                Cancel
                            </Button>
                        </form>
                    )}
                </div>
            ) : null}

            {members.map((member) => (
                <div className={styles.fieldRow} key={member.id}>
                    <span className={styles.fieldLabel}>{member.displayName}</span>
                    <span className={styles.fieldValue}>
                        {member.email}{" "}
                        <Badge tone={member.accountRole === "OWNER" ? "accent" : "neutral"}>
                            {member.accountRole === "OWNER" ? "Owner" : "Member"}
                        </Badge>{" "}
                        {isOwner ? (
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                    void run(
                                        () =>
                                            setRole({
                                                variables: {
                                                    input: {
                                                        userId: member.id,
                                                        role:
                                                            member.accountRole === "OWNER"
                                                                ? "MEMBER"
                                                                : "OWNER",
                                                    },
                                                },
                                                refetchQueries: teamQueries,
                                            }),
                                        "Changing the role failed.",
                                    )
                                }
                            >
                                {member.accountRole === "OWNER" ? "Make member" : "Make owner"}
                            </Button>
                        ) : null}{" "}
                        {isOwner && member.id !== currentUserId ? (
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                    void run(
                                        () =>
                                            remove({
                                                variables: { input: { userId: member.id } },
                                                refetchQueries: teamQueries,
                                            }),
                                        "Removing failed.",
                                    )
                                }
                            >
                                Remove
                            </Button>
                        ) : null}
                    </span>
                </div>
            ))}

            {isOwner
                ? (invitationsQuery.data?.accountInvitations ?? []).map((invitation) => (
                      <div className={styles.fieldRow} key={invitation.id}>
                          <span className={styles.fieldLabel}>Invited</span>
                          <span className={styles.fieldValue}>
                              {invitation.email}{" "}
                              <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() =>
                                      void run(
                                          () =>
                                              revoke({
                                                  variables: { input: { objectId: invitation.id } },
                                                  refetchQueries: ["AccountInvitations"],
                                              }),
                                          "Revoking failed.",
                                      )
                                  }
                              >
                                  Revoke
                              </Button>
                          </span>
                      </div>
                  ))
                : null}

            {isOwner ? (
                <form className={styles.passwordForm} onSubmit={(event) => void sendInvite(event)}>
                    <Label htmlFor="team-invite-email">Invite by email (they join as a member)</Label>
                    <Input
                        id="team-invite-email"
                        type="email"
                        autoComplete="off"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="name@example.com"
                    />
                    <div className={styles.actionsRow}>
                        <Button type="submit" disabled={inviteState.loading || email.trim() === ""}>
                            {inviteState.loading ? "Inviting…" : "Send invitation"}
                        </Button>
                    </div>
                </form>
            ) : null}

            {lastLink !== undefined ? (
                <div className={styles.fieldRow}>
                    <span className={styles.fieldLabel}>
                        {lastLink.emailSent
                            ? `Emailed ${lastLink.email}`
                            : `Send ${lastLink.email} this link`}
                    </span>
                    <span className={styles.fieldValue}>
                        <code>{lastLink.url}</code>{" "}
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void navigator.clipboard?.writeText(lastLink.url)}
                        >
                            Copy link
                        </Button>
                    </span>
                </div>
            ) : null}

            {members.length > 1 ? (
                <div className={styles.actionsRow}>
                    <Button
                        variant="secondary"
                        disabled={leaveState.loading}
                        onClick={() =>
                            void run(() => leave({ refetchQueries: teamQueries }), "Leaving failed.")
                        }
                    >
                        Leave team
                    </Button>
                </div>
            ) : null}

            {notice !== undefined ? <p className={styles.successMessage}>{notice}</p> : null}
            {error !== undefined ? <p className={styles.errorMessage}>{error}</p> : null}
        </section>
    )
}
