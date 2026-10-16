-- module: staffing (14)
-- class: reference
-- forward-fix: a parameter's value is changed by `platform.SetConfigParameter`, never by editing this migration.
--
-- `staffing.availability_factor_default_bps`, the one of 14's three availability-factor keys that every forecast
-- run needs. 14 §4.2 defines α, the availability factor the capacity line C(w) is built from:
--
--   "median over members with >= 4 weeks of history of actual / declared weekly hours, trailing 8 weeks, clamped
--    to [staffing.availability_factor_floor_bps, 10000]; staffing.availability_factor_default_bps when fewer than
--    staffing.availability_factor_min_n members have history"
--
-- The document names all three keys and states no number for any of them, so `20261010400300` deliberately left
-- all three unseeded and reported them to module 14 ("Module 14 should adopt the keys and set the values it
-- wants; this migration only stops the command failing closed on a clean database"). 14 is adopting one of them,
-- here, because the consequence of leaving it was not a missing figure on a screen: `ComputeDemandForecasts` read
-- it on every run, failed `PLATFORM.PARAMETER_MISSING` before looking at the first panel, so no `demand_forecasts`
-- row was ever written, every panel stayed `forecast_status = none` (§3.3), and `SetPanelIntake` refused
-- `STAFFING.FORECAST_NOT_CURRENT` (§3.1) for every panel for ever -- C7 Work-First Intake unable to open intake
-- *because* there is signed work. Measured on a clean 137-migration database before this fix.
--
-- [decided in build] 10000 bps = 1.0, and it is a build default rather than a judgement about practitioners:
--   1. It is the identity. C(w) = alpha x (sum of declared weekly hours), so 10000 is "take the hours members
--      declared at face value" -- declining to apply a correction nobody has measured, not asserting a figure
--      about how much of their declared time practitioners actually work (CLAUDE.md principle 5).
--   2. It is the top of the clamp range 14 §4.2 itself states, [floor, 10000], so it is inside the documented
--      domain by construction and cannot be out of range.
--   3. It is the conservative end for both C7 commitments. A larger alpha means more capacity, so a smaller gap
--      D(w) - C(w), so a smaller `new_places_forecast` and a later computed wait: the forecast recommends FEWER
--      places and promises a LATER date than any smaller alpha would. Opening places above the recommendation is
--      exactly the case 14 §3.1 and §4.2 route through a second approver holding `intake:approve`, so the
--      conservative value costs a named human decision, never a silent over-admission.
-- Once the per-member actual / declared ratio is measured (15 actuals / 11 declared), alpha comes from the
-- measurement and this default applies only to a cohort too small to measure. `staffing.availability_factor_floor_bps`
-- and `staffing.availability_factor_min_n` remain unseeded and owed, and are correctly so: both act only on a
-- MEASURED alpha, nothing measures one yet, and `ComputeDemandForecasts` now reads each only on the branch that
-- uses it (`hasMeasuredAvailability`) rather than demanding a number nobody has decided.
--
-- Not a commitment parameter: `staffing.*` keys are operational config (00 §12.3), changed by
-- `platform.SetConfigParameter` with an audit row and no two-person sign-off, and no UI copy states this number.
-- RLS: none added. `platform.config_parameters` and `platform.config_parameter_versions` keep the policies their
-- own migration set; this inserts two reference rows and creates no new object.

create or replace function platform._seed_parameter_v4(p_key text, p_value_type text, p_unit text, p_value jsonb,
                                                      p_description text, p_source text, p_is_public boolean default false)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into platform.config_parameters (key, owner_module, value_type, unit, description, is_public)
  values (p_key, pg_catalog.split_part(p_key, '.', 1), p_value_type, p_unit, p_description, p_is_public)
  on conflict (key) do update set description = excluded.description, unit = excluded.unit
  returning id into v_id;
  if v_id is null then
    select id into v_id from platform.config_parameters where key = p_key;
  end if;
  insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
  values (v_id, 1, p_value, pg_catalog.now(), 'Build default from ' || p_source, '00000000-0000-0000-0000-000000000000')
  on conflict (parameter_id, version_no) do nothing;
end;
$$;

select platform._seed_parameter_v4('staffing.availability_factor_default_bps', 'int', 'bps', '10000',
  'Availability factor alpha used when too few panel members have actual-over-declared history to measure one (14 section 4.2). 10000 bps = declared hours taken at face value.',
  '14 section 4.2; value decided in build (identity, and the top of the documented clamp)');

drop function platform._seed_parameter_v4(text, text, text, jsonb, text, text, boolean);
