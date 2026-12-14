import React from "react"
import { useCurrentUserQuery } from "../generated/graphql/types"
import * as styles from "../View/Settings/SettingsPage.styles.css"
import { TeamCard } from "./TeamCard"

/**
 * The account's people (docs/authorization.md, "Shared data"): members,
 * invitations, and the landing page of an invitation link
 * (`/team?invitation=<token>`). App code: restyle it freely, but keep the
 * route, which invitation emails link to. It lives outside View/ on purpose:
 * every View/ directory is a kernel refresh surface, and this page uses
 * generated hooks an older project does not have.
 */
export default function TeamPage(): React.ReactElement {
    const user = useCurrentUserQuery().data?.currentUser
    return (
        <div className={styles.page}>
            <h1 className={styles.title}>Team</h1>
            <TeamCard currentUserId={user?.id} />
        </div>
    )
}
