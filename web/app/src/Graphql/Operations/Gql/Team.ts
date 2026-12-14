import { gql } from "@apollo/client"

//
// Accounts as teams (Graphql/Core/Identity/Team.gql). Codegen inputs only
// (exported to satisfy noUnusedLocals; never import). See Identity.ts.
//

export const _TeamAccount = gql`
    query TeamAccount {
        currentUser {
            id
            account {
                id
                name
            }
        }
    }
`

export const _AccountMembers = gql`
    query AccountMembers {
        accountMembers {
            id
            email
            displayName
            accountRole
        }
    }
`

export const _AccountInvitations = gql`
    query AccountInvitations {
        accountInvitations {
            id
            email
            expiresTime
        }
    }
`

export const _AccountInvitationPreview = gql`
    query AccountInvitationPreview($token: String!) {
        accountInvitationPreview(token: $token) {
            accountName
            invitedByName
            invitedByEmail
            expiresTime
            alreadyMember
        }
    }
`

export const _InviteToAccount = gql`
    mutation InviteToAccount($input: InviteToAccountInput!) {
        inviteToAccount(input: $input) {
            acceptUrl
            emailSent
            invitation {
                id
                email
            }
        }
    }
`

export const _AcceptAccountInvitation = gql`
    mutation AcceptAccountInvitation($input: AcceptAccountInvitationInput!) {
        acceptAccountInvitation(input: $input) {
            id
            accountRole
            account {
                id
                name
            }
        }
    }
`

export const _RevokeAccountInvitation = gql`
    mutation RevokeAccountInvitation($input: RevokeAccountInvitationInput!) {
        revokeAccountInvitation(input: $input)
    }
`

export const _RemoveAccountMember = gql`
    mutation RemoveAccountMember($input: RemoveAccountMemberInput!) {
        removeAccountMember(input: $input)
    }
`

export const _SetAccountMemberRole = gql`
    mutation SetAccountMemberRole($input: SetAccountMemberRoleInput!) {
        setAccountMemberRole(input: $input) {
            id
            accountRole
        }
    }
`

export const _RenameAccount = gql`
    mutation RenameAccount($input: RenameAccountInput!) {
        renameAccount(input: $input) {
            id
            name
        }
    }
`

export const _LeaveAccount = gql`
    mutation LeaveAccount {
        leaveAccount {
            id
        }
    }
`
