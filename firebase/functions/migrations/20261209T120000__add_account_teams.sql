-- Identity: accounts as teams (docs/authorization.md, "Shared data: the
-- account is the team"). Matches src/Data/Identity/User.ts and
-- src/Data/Kernel/Teams.ts exactly.
--
-- Every user already belongs to one account (users.account_id). This adds
-- the user's role in it and email invitations into it.
--
-- Existing users: in each account the earliest-created user becomes its
-- OWNER and everyone else in it a MEMBER (most accounts have one user, who
-- becomes OWNER). An owner can promote others afterwards.

ALTER TABLE users
    ADD COLUMN account_role text NOT NULL DEFAULT 'OWNER' CHECK (account_role IN ('OWNER', 'MEMBER'));

UPDATE users SET account_role = 'MEMBER'
WHERE id NOT IN (
    SELECT DISTINCT ON (account_id) id FROM users ORDER BY account_id, row_created_at, id
);

CREATE TABLE account_invitations (
    id text PRIMARY KEY,
    row_created_at timestamptz NOT NULL DEFAULT now(),
    row_updated_at timestamptz NOT NULL DEFAULT now(),
    -- References accounts.id / users.id by convention only (no FK).
    account_id text NOT NULL,
    -- Lowercased (checked); only a signed-in user with this address can accept.
    email text NOT NULL,
    invited_by_user_id text NOT NULL,
    -- sha256 of the link's token; the token itself is never stored.
    token_hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    status text NOT NULL CHECK (status IN ('PENDING', 'ACCEPTED', 'REVOKED')),
    accepted_by_user_id text,
    CONSTRAINT account_invitations_token_hash_unique UNIQUE (token_hash),
    CONSTRAINT account_invitations_email_lowercase_check CHECK (email = lower(email))
);

CREATE INDEX account_invitations_account_id_idx ON account_invitations (account_id);
CREATE INDEX account_invitations_invited_by_idx ON account_invitations (invited_by_user_id, row_created_at);
CREATE INDEX account_invitations_email_idx ON account_invitations (email, row_created_at);
-- At most one pending invitation per address per account.
CREATE UNIQUE INDEX account_invitations_pending_email_unique
    ON account_invitations (account_id, email) WHERE status = 'PENDING';
