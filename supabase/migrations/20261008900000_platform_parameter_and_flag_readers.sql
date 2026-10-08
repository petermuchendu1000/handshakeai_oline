-- module: platform
-- class: expand
-- forward-fix: functions are replaced with `create or replace` in a later platform migration.
--
-- Kernel read helpers behind `getParameter(key, at)` (00 §12.3, 26 §4.8 item 3) and `EvaluateFlags` (26 §4.8
-- item 4, ADR-0029). Request roles (anon, authenticated), writer roles and app_system all need the resolved value
-- of an operational parameter (for example `iam.otp_ttl_seconds` while an anonymous visitor signs in), but the
-- tables are readable only for public parameters (26 §6.2). These two security definer functions return the
-- resolved value or the current flag rules for named keys only; they never list the catalogue. Flag rules are
-- returned to server code only (the Data API exposes no schema, ADR-0016), which evaluates them and passes
-- booleans or variants to pages, never the rules (26 §4.8 item 4).

-- getParameter(key, at): the version with the greatest effective_from <= at (26 §4.8 item 3). No row when the
-- key is unknown or has no version effective yet; the caller fails closed with PLATFORM.PARAMETER_MISSING.
create or replace function platform.get_parameter(p_key text, p_at timestamptz default null)
returns table (key text, value jsonb, value_type text, version_no int, effective_from timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.key, v.value, p.value_type, v.version_no, v.effective_from
    from platform.config_parameters p
    join platform.config_parameter_versions v on v.parameter_id = p.id
   where p.key = p_key
     and v.effective_from <= coalesce(p_at, pg_catalog.now())
   order by v.effective_from desc, v.version_no desc
   limit 1;
$$;
comment on function platform.get_parameter(text, timestamptz) is
  'getParameter kernel read helper (00 §12.3, 26 §4.8): resolved operational parameter at an instant.';

-- EvaluateFlags input: current rules of the named, unarchived flags (26 §2.2 feature_flag_versions).
create or replace function platform.get_flag_rules(p_keys text[])
returns table (key text, kind text, rules jsonb, version_no int)
language sql
stable
security definer
set search_path = ''
as $$
  select f.key, f.kind, v.rules, v.version_no
    from platform.feature_flags f
    join platform.feature_flag_versions v on v.flag_id = f.id and v.version_no = f.current_version_no
   where f.key = any (p_keys)
     and f.archived_at is null;
$$;
comment on function platform.get_flag_rules(text[]) is
  'EvaluateFlags input (26 §4.8, ADR-0029): current rules of named flags, evaluated server-side only.';

select platform.apply_schema_ownership('platform');
select platform.grant_helper_execute('platform.get_parameter(text, timestamptz)'::regprocedure);
select platform.grant_helper_execute('platform.get_flag_rules(text[])'::regprocedure);
