-- Identity: mark the app users of platform test personas (docs/auth.md,
-- "Test sessions"). Matches src/Data/Identity/User.ts exactly.
--
-- True only for a user the kernel provisioned for a development test
-- session (<persona>@<deploy-slug>.dev.spaceboy.test). User lists leave
-- them out by default, and `spaceboy app personas reset` deletes them.

ALTER TABLE users
    ADD COLUMN is_test_persona boolean NOT NULL DEFAULT false;
