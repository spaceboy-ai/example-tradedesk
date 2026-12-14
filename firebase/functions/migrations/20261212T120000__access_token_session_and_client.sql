-- Personal access tokens, two audit follow-ups (docs/clients.md). Matches
-- src/Services/Identity/AccessTokenTable.ts exactly.
--
-- minted_session_id: the sign-in session (refresh-token family, the `sid`
-- claim of the session JWT) the token was minted with. When refresh-token
-- reuse detection fires for a session, only the tokens minted with that
-- session are revoked. NULL (tokens minted before this column existed, or
-- from a session without a family) means "unknown": such a token is revoked
-- whenever reuse is detected for any of its user's sessions, as before.
--
-- last_used_ip / last_used_user_agent: where the token was last used,
-- stamped with last_used_at (at most every 15 minutes). The USED audit row
-- carries the same two values.

ALTER TABLE auth_access_tokens ADD COLUMN minted_session_id text;
ALTER TABLE auth_access_tokens ADD COLUMN last_used_ip text;
ALTER TABLE auth_access_tokens ADD COLUMN last_used_user_agent text;

CREATE INDEX auth_access_tokens_minted_session_id_idx ON auth_access_tokens (minted_session_id);

ALTER TABLE auth_access_token_events ADD COLUMN ip text;
ALTER TABLE auth_access_token_events ADD COLUMN user_agent text;
