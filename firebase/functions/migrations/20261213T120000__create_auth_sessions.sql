-- Built-in auth sign-in sessions (refresh-token families). Matches
-- src/Services/Identity/AuthSessionTable.ts exactly.
--
-- One row per session, written when a sign-in completes (after two-factor)
-- and updated on each refresh. "Signed in recently" (setting a first
-- password, long-lived access tokens) and "this session came from a password
-- reset" are read from the caller's own row, so a stale stolen session
-- cannot use the owner's fresh sign-in. refresh_token_hash is the family's
-- newest refresh token: a password change revokes every other one.
-- signed_in_at is NULL for a session adopted on refresh (started before this
-- table existed): its sign-in time is unknown, so it is never recent.

CREATE TABLE auth_sessions (
    id text PRIMARY KEY,
    row_created_at timestamptz NOT NULL DEFAULT now(),
    row_updated_at timestamptz NOT NULL DEFAULT now(),
    auth_subject text NOT NULL,
    signed_in_at timestamptz,
    via_recovery boolean NOT NULL DEFAULT false,
    password_reset_used_at timestamptz,
    refresh_token_hash text NOT NULL
);

CREATE INDEX auth_sessions_auth_subject_idx ON auth_sessions (auth_subject);
