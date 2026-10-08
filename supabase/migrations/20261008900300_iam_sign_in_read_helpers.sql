-- module: iam
-- class: expand
-- forward-fix: functions are replaced with `create or replace` in a later iam migration.
--
-- Narrow read helpers for two system-only IAM tables (10 §6.2: `sign_in_attempts`, `mfa_recovery_codes` have
-- `select … using (false)` for request roles). Instead of widening those policies, each function answers exactly
-- one question and returns no secret or hash:
--   iam.sign_in_attempt_status(attempt, nonce hash)  GetSignInStatus (S-02, S-03): only for the browser holding
--                                                    the nonce whose keyed hash was stored on Continue.
--   iam.recovery_codes_remaining()                   GetMfaStatus (S-04, E-50): live codes of the request user.
create or replace function iam.sign_in_attempt_status(p_attempt_id uuid, p_browser_nonce_sha256 text)
returns table (status text, email_masked text, next_path text, expires_at timestamptz, completed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select case when a.status = 'sent' and a.expires_at <= pg_catalog.now() then 'expired' else a.status end,
         a.email_masked, a.next_path, a.expires_at, a.completed_at
    from iam.sign_in_attempts a
   where a.id = p_attempt_id
     and a.browser_nonce_sha256 = p_browser_nonce_sha256;
$$;
comment on function iam.sign_in_attempt_status(uuid, text) is
  'GetSignInStatus read helper (10 §5.2): attempt status for the browser holding the nonce; no hashes returned.';

create or replace function iam.recovery_codes_remaining()
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int
    from iam.mfa_recovery_codes c
   where c.user_id = app.uid()
     and c.used_at is null
     and c.superseded_at is null;
$$;
comment on function iam.recovery_codes_remaining() is
  'GetMfaStatus read helper (10 §5.2): live recovery codes of the request user (app.uid(); none when revoked).';

-- The owner role reads the tables (forced RLS applies to owners too).
create policy sign_in_attempts__select__helper on iam.sign_in_attempts for select to iam_owner using (true);
create policy mfa_recovery_codes__select__helper on iam.mfa_recovery_codes for select to iam_owner using (true);
grant select on iam.sign_in_attempts, iam.mfa_recovery_codes to iam_owner;

select platform.apply_schema_ownership('iam');
revoke all on function iam.sign_in_attempt_status(uuid, text) from public;
revoke all on function iam.recovery_codes_remaining() from public;
grant execute on function iam.sign_in_attempt_status(uuid, text) to anon, authenticated, app_system;
grant execute on function iam.recovery_codes_remaining() to authenticated, app_system;
grant usage on schema iam to anon;
