// The table lives in the Identity service surface (see there); re-exported
// here so the drift check (drizzle.config.ts globs src/Data) sees it.
export {
    accountInvitationsTable,
    allAccountInvitationStatuses,
    type AccountInvitation,
    type AccountInvitationStatus,
} from "../../Services/Identity/AccountInvitationTable.js"
