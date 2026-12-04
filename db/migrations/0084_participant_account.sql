-- 0084_participant_account.sql
-- A participant belongs to a customer account (or prospect). Optional: some research is with people who are not customers yet. The name is kept as people write it and matched to
-- Salesforce / signal accounts by its normalised form (server/pulse-accounts.ts), so a participant joins the same account a signal or an opportunity names.
-- Backward compatible: a new nullable column that the previous code never reads or writes.
alter table research.participants add column account text;
