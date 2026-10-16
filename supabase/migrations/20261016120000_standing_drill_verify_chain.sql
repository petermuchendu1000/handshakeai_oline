-- module: standing
-- class: expand
-- forward-fix: the check is read-only, so a wrong answer never changes a row; a faulty version is replaced with
-- `create or replace` in a later standing migration.
--
-- `standing.drill_verify_chain()` — the restore-drill check `standing.drill.dr_chain_verifies`
-- (`33` §10.3, requested by `36` §3, registered in `tooling/ops/drill-checks.tsv` line 9).
--
-- WHY IT EXISTS. `restore-drill.sh` step 5 runs each row of `drill-checks.tsv` only when
-- `to_regprocedure('<required_function>')` resolves in the restored database; a check whose function is missing
-- is recorded `skipped` and the drill status becomes `incomplete`, never `passed` (the header of that file).
-- With this function absent the monthly drill could not pass, so `33` §19 step 9, SLO-15 and AL-13 — all of
-- which depend on a *passing* drill within 35 days — were unreachable. The runner requires exactly one boolean.
--
-- WHAT IT VERIFIES (STD-2, `18` §2.2, §3.6). It re-walks the whole Decision Record hash chain of the restored
-- database through `standing.verify_chain_day(date)` — the module's own verifier, hash version 1, created in
-- `20261008200100_standing_create_kernel_commands.sql` — for every day that has a `decision_chain_days` row, in
-- chain order, and requires `ok` from each. That covers, per day: `chain_seq` contiguity, `prev_sha256` linking
-- to the previous row (or the day genesis), `standing.dr_row_sha256(r) = row_sha256`, the evidence digest when
-- the row carries one, `dr_count` and `last_row_sha256` against the sealed day, the previous day's root, and
-- `day_root_sha256 = standing.day_root_sha256(prev_root, day, dr_count, last_row_sha256)`.
--
-- It is deliberately NOT a re-implementation of the walk: a second copy of the hash algorithm could drift from
-- the one the insert trigger and the nightly `standing.verify_chain` job use, and then the drill would be
-- measuring the copy. Receipt verification (RFC 3161, OpenTimestamps) stays in the TypeScript verifier, as
-- `31` §6.5 and the comment on `verify_chain_day` already record.
--
-- IT ADDS ONE CHECK OF ITS OWN. `verify_chain_day` only walks days that have a `decision_chain_days` row, so a
-- Decision Record older than the *first* sealed day is inside no day root and no per-day check would ever look
-- at it. A restore that lost the earliest chain-day rows would therefore verify clean. This function fails when
-- any `decision_records.chain_day` is before `min(decision_chain_days.chain_day)`, and when there are decision
-- records but no sealed day at all. (Records on days *after* the last sealed day are the normal unsealed tail;
-- `SealChainDay` has not run for them yet, so they are not a fault.)
--
-- WHAT IT CANNOT DO. `33` §10.3 words this check as "the chain verification function passes over every day in
-- the restored database **and the last day root equals the manifest**". A function in the restored database
-- cannot see `manifest.json`; the manifest half belongs to the runner, which already has the file open and can
-- compare its `dr_chain.day_root_sha256` against `platform.backup_manifest_facts()` read back from the restored
-- copy (that function is created in the platform migration of this set). This function does not pretend to do
-- that comparison.
--
-- ROLE. The runner executes the domain checks as the throwaway stack's superuser with the `role` GUC unset, and
-- `verify_chain_day` refuses a caller that is not `app_system`, `writer_standing`, `standing_owner` or staff
-- holding `chain:read` (`35` R-115(c)). So this function sets `role` to `app_system` — the role the nightly
-- `standing.verify_chain` job runs as, which is also the role whose `__select__system` policies and grants cover
-- `decision_chain_days` and `decision_records` — and puts the previous value back before returning. The setting
-- is transaction-local, so an aborted statement undoes it as well. It is `security invoker` on purpose: the
-- check reads exactly what the role calling it may read, and nothing is widened for the drill's benefit.

create or replace function standing.drill_verify_chain()
returns boolean
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_prev_role text := pg_catalog.current_setting('role', true);
  v_ok boolean := true;
  v_min_sealed date;
  v_stranded date;
  v_stranded_count bigint;
  v_day date;
  v_result text;
  v_first_bad uuid;
  v_checked int;
  v_days int := 0;
begin
  perform pg_catalog.set_config('role', 'app_system', true);

  select pg_catalog.min(d.chain_day) into v_min_sealed from standing.decision_chain_days d;

  if v_min_sealed is null then
    select pg_catalog.count(*) into v_stranded_count from standing.decision_records r;
    if v_stranded_count > 0 then
      raise warning 'standing.drill_verify_chain: % decision records but not one sealed chain day', v_stranded_count;
      v_ok := false;
    end if;
  else
    select pg_catalog.min(r.chain_day), pg_catalog.count(*) into v_stranded, v_stranded_count
      from standing.decision_records r
     where r.chain_day < v_min_sealed;
    if v_stranded is not null then
      raise warning 'standing.drill_verify_chain: % decision records from % are before the first sealed day %',
        v_stranded_count, v_stranded, v_min_sealed;
      v_ok := false;
    end if;
  end if;

  if v_ok then
    for v_day in select d.chain_day from standing.decision_chain_days d order by d.chain_day loop
      select c.result, c.first_bad_dr_id, c.checked_rows
        into v_result, v_first_bad, v_checked
        from standing.verify_chain_day(v_day) c;
      v_days := v_days + 1;
      if v_result is distinct from 'ok' then
        raise warning 'standing.drill_verify_chain: day % verified as %, first bad record %, % rows checked, % days verified before it',
          v_day, coalesce(v_result, 'no result'), coalesce(v_first_bad::text, 'none'), coalesce(v_checked, -1), v_days - 1;
        v_ok := false;
        exit;
      end if;
    end loop;
  end if;

  perform pg_catalog.set_config('role', coalesce(v_prev_role, 'none'), true);
  return v_ok;
end;
$$;

comment on function standing.drill_verify_chain() is
  'Restore-drill check standing.drill.dr_chain_verifies (33 §10.3, 36 §3): standing.verify_chain_day returns ok for every sealed day of the restored database and no decision record sits before the first sealed day (STD-2). Read-only; the manifest comparison stays with the drill runner.';

-- Only `app_system` beside the owner: the function switches the `role` GUC to `app_system`, which every caller
-- must therefore already be (or be a member of, as the drill's superuser and `app_server` are). Granting it to
-- `writer_standing`, which is not a member of `app_system`, would hand out a call that cannot succeed.
revoke all on function standing.drill_verify_chain() from public;
grant execute on function standing.drill_verify_chain() to app_system;

select platform.apply_schema_ownership('standing');
