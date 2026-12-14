-- Personal access tokens (docs/clients.md): long-lived bearer credentials for
-- scripts, CLIs, bots and desktop shells. A token belongs to an existing app
-- user and runs as that user, so every access rule applies unchanged; it is
-- not a new kind of principal. Matches
-- src/Services/Identity/AccessTokenTable.ts exactly.
--
-- Independent of the refresh-token family (auth_refresh_tokens): presenting
-- a token never rotates or replays a refresh token, so it can never trigger
-- the reuse detection that signs the user out everywhere.

CREATE TABLE auth_access_tokens (
    id text PRIMARY KEY,
    row_created_at timestamptz NOT NULL DEFAULT now(),
    row_updated_at timestamptz NOT NULL DEFAULT now(),
    -- References users.id / auth_identities.id by convention only (no FK).
    user_id text NOT NULL,
    auth_subject text NOT NULL,
    name text NOT NULL,
    -- sha256 (hex) of the whole secret (`sbat_...`); the secret is shown once.
    token_hash text NOT NULL,
    -- The first characters of the secret, so a person can tell tokens apart.
    display_prefix text NOT NULL,
    read_only boolean NOT NULL DEFAULT false,
    -- Only an operator may mint one, and the holder is an operator only while
    -- the minting user still is (OperatorService).
    operator boolean NOT NULL DEFAULT false,
    -- Set when minted from a development test session: the persona and its
    -- roles, honoured only where test sessions are allowed.
    test_persona text,
    test_persona_roles text[],
    expires_at timestamptz NOT NULL,
    last_used_at timestamptz,
    revoked_at timestamptz,
    revoked_reason text,
    CONSTRAINT auth_access_tokens_token_hash_unique UNIQUE (token_hash),
    CONSTRAINT auth_access_tokens_revoked_reason_check CHECK (revoked_reason IN ('USER', 'SESSIONS_REVOKED', 'PASSWORD_CHANGED'))
);

CREATE INDEX auth_access_tokens_user_id_idx ON auth_access_tokens (user_id);
CREATE INDEX auth_access_tokens_auth_subject_idx ON auth_access_tokens (auth_subject);

-- The audit trail: one row when a token is created or revoked, and one per
-- use at most every 15 minutes per token.
CREATE TABLE auth_access_token_events (
    id text PRIMARY KEY,
    row_created_at timestamptz NOT NULL DEFAULT now(),
    row_updated_at timestamptz NOT NULL DEFAULT now(),
    token_id text NOT NULL,
    -- The token's owner.
    user_id text NOT NULL,
    event text NOT NULL,
    -- Who caused it (the owner, or nobody for an automatic revocation).
    actor_user_id text,
    detail text,
    CONSTRAINT auth_access_token_events_event_check CHECK (event IN ('CREATED', 'USED', 'REVOKED'))
);

CREATE INDEX auth_access_token_events_token_id_idx ON auth_access_token_events (token_id, row_created_at);
CREATE INDEX auth_access_token_events_user_id_idx ON auth_access_token_events (user_id, row_created_at);
