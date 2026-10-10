-- module: iam
-- class: expand
-- forward-fix: a grant or policy is replaced by a later iam migration; nothing here drops data.
--
-- `iam.purge_ephemeral` (10 §7) runs as an IAM command, so it writes through `writer_iam`; the M1 migration
-- granted DELETE on the ephemeral tables to `app_retention` only. The retention executor still owns the
-- policy-driven deletes (34 §4.2); this grant is for 10's own hourly housekeeping of data that has simply
-- stopped working: expired throttles and sign-in attempts, consumed phone-code challenges, superseded
-- recovery-code batches and session contexts past their retention window.
--
-- None of these tables is append-only, so no mutation guard is bypassed.

grant delete on iam.auth_throttles, iam.sign_in_attempts, iam.contact_point_challenges,
                iam.mfa_recovery_codes, iam.session_contexts to writer_iam;

do $policies$
declare
  v_table text;
begin
  foreach v_table in array array['auth_throttles','sign_in_attempts','contact_point_challenges',
                                 'mfa_recovery_codes','session_contexts'] loop
    execute format('create policy %I on iam.%I for delete to writer_iam using (true)',
                   v_table || '__delete__writer', v_table);
  end loop;
end
$policies$;

select platform.apply_schema_ownership('iam');
