-- 0123_repo_token_hidden.sql
-- A revoked repo token is listed for 30 days, then drops off the Checks page; an owner can also remove a revoked token from the list at once
-- (hidden_at). The row itself stays until the 12-month clean-up (server/retention.ts), so the audit trail and the runs that name it keep their meaning.
--
-- Backward compatible: one new nullable column the previous code ignores.

alter table core.timbre_repo_tokens add column hidden_at timestamptz;
