-- module: platform
-- class: expand
-- forward-fix: jobs are re-scheduled with cron.schedule (idempotent by name); functions replaced with
-- `create or replace` in a later platform migration.
--
-- The three Platform jobs that run inside Postgres on pg_cron (26 §7): monthly audit partitions three months
-- ahead (`platform.create_audit_partitions`, 04:00 UTC on the 1st), the L-19 daily rollup
-- (`platform.rollup_audit_daily`, 00:11 UTC for yesterday and hourly at :05 for today), and the hourly purge of
-- expired ephemeral rows (`platform.purge_ephemeral`, :47). Every other job runs from the jobs Worker through
-- `platform.schedules` (ADR-0020). Each purge writes a deletion receipt with counts only (00 §8.3).

create extension if not exists pg_cron with schema pg_catalog;

-- L-19 daily rollup (26 §2.2 audit_daily_rollups): per tenant, project, actor kind, action, object type, result.
create or replace function platform.rollup_audit_daily(p_day date default (pg_catalog.now() at time zone 'UTC')::date - 1)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows int;
begin
  insert into platform.audit_daily_rollups as r (lab_org_id, project_id, day_on, actor_kind, action, object_type,
                                                 result, event_count, distinct_actor_count, computed_at)
  select a.lab_org_id, a.project_id, p_day, a.actor_kind, a.action, a.object_type, a.result, count(*),
         count(distinct coalesce(a.actor_user_id, a.actor_api_key_id)), pg_catalog.now()
    from platform.audit_log a
   where a.recorded_at >= p_day::timestamp at time zone 'UTC'
     and a.recorded_at < (p_day + 1)::timestamp at time zone 'UTC'
     and a.lab_org_id is not null
     and a.client_visibility <> 'none'
   group by a.lab_org_id, a.project_id, a.actor_kind, a.action, a.object_type, a.result
  on conflict (lab_org_id, project_id, day_on, actor_kind, action, object_type, result)
  do update set event_count = excluded.event_count, distinct_actor_count = excluded.distinct_actor_count,
                computed_at = excluded.computed_at;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;
comment on function platform.rollup_audit_daily(date) is 'platform.rollup_audit_daily (26 §7): audit_daily_rollups for one UTC day.';

-- Hourly purge of expired ephemeral rows (26 §7 platform.purge_ephemeral; 34 §4.2 `ephemeral`). Rate-limit
-- windows are kept one day after they start and until any block has passed.
create or replace function platform.purge_ephemeral()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_total int := 0;
begin
  with d as (delete from platform.idempotency_keys k where k.expires_at < pg_catalog.now() returning k.id)
  select coalesce(pg_catalog.array_agg(id), '{}') into v_ids from d;
  if cardinality(v_ids) > 0 then
    perform platform._insert_deletion_receipt('retention', 'platform', platform.scope_digest(v_ids), 'executed', null,
      'ephemeral', null, null, null, null, null, cardinality(v_ids), 0, 0, null, false, false, null, null);
    v_total := v_total + cardinality(v_ids);
  end if;

  with d as (delete from platform.reference_codes c where c.expires_at < pg_catalog.now() returning c.id)
  select coalesce(pg_catalog.array_agg(id), '{}') into v_ids from d;
  if cardinality(v_ids) > 0 then
    perform platform._insert_deletion_receipt('retention', 'platform', platform.scope_digest(v_ids), 'executed', null,
      'ephemeral', null, null, null, null, null, cardinality(v_ids), 0, 0, null, false, false, null, null);
    v_total := v_total + cardinality(v_ids);
  end if;

  with d as (delete from platform.rate_limit_counters c
              where c.window_started_at < pg_catalog.now() - interval '1 day'
                and (c.blocked_until is null or c.blocked_until < pg_catalog.now())
             returning c.id)
  select coalesce(pg_catalog.array_agg(id), '{}') into v_ids from d;
  if cardinality(v_ids) > 0 then
    perform platform._insert_deletion_receipt('retention', 'platform', platform.scope_digest(v_ids), 'executed', null,
      'ephemeral', null, null, null, null, null, cardinality(v_ids), 0, 0, null, false, false, null, null);
    v_total := v_total + cardinality(v_ids);
  end if;
  return v_total;
end;
$$;
comment on function platform.purge_ephemeral() is 'platform.purge_ephemeral (26 §7): hourly delete of expired ephemeral platform rows with receipts.';

select platform.apply_schema_ownership('platform');
revoke all on function platform.rollup_audit_daily(date) from public;
revoke all on function platform.purge_ephemeral() from public;
grant execute on function platform.rollup_audit_daily(date), platform.purge_ephemeral() to app_system;

-- pg_cron runs as the scheduling role (the migration role); the functions run as platform_owner.
select cron.schedule('platform.create_audit_partitions', '0 4 1 * *', 'select platform.create_audit_partitions(3)');
select cron.schedule('platform.rollup_audit_daily', '11 0 * * *', 'select platform.rollup_audit_daily()');
select cron.schedule('platform.rollup_audit_today', '5 * * * *', $$select platform.rollup_audit_daily((now() at time zone 'UTC')::date)$$);
select cron.schedule('platform.purge_ephemeral', '47 * * * *', 'select platform.purge_ephemeral()');
