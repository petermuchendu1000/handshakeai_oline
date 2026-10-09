-- module: staffing
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; a parameter changes only through a new config_parameter_versions row (SetConfigParameter, 26 §4.8), and the draft policy is replaced by DraftMatchingPolicy before PublishMatchingPolicy.
--
-- Module 14, part 4 of 4: reference data the documents define.
--   1. Matching policy version 1 as a **draft** (14 §3.6): the published gate order G1–G13 (§4.5.3), the tier
--      order T2–T7 (§4.5.4) and the parameter snapshot of the defaults 14 states. Publication needs two people
--      and a DR (PublishMatchingPolicy), so nothing here quotes or ranks anyone.
--   2. The operational staffing parameters whose default value 14 states (§4.5.4, §4.5.6), in
--      platform.config_parameters (00 §12.3), as the iam reference migration does for its own parameters.
--      Parameters 14 names without a value (offer expiry, attribution window, waitlist budget, FX tolerance, …)
--      are not seeded: their values are business decisions (reported).

insert into staffing.matching_policy_versions (version_no, status, gates, tiers, parameters, public_summary_key)
values (1, 'draft',
        '["G1","G2","G3","G4","G5","G6","G7","G8","G9","G10","G11","G12","G13"]',
        '["T2","T3","T4","T5","T6","T7"]',
        '{"idle_priority_days": 14, "max_open_offers_per_practitioner": 3, "overcommit_factor_bps": 10000,
          "idle_floor_share_bps": 2500, "override_rate_alert_bps": 2000, "parity_ratio_floor_bps": 8000}',
        'matching_policy.public_summary')
on conflict (version_no) do nothing;

do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('staffing.idle_priority_days', 'int', 'days', '14'::jsonb,
       'Admitted practitioners idle this long rank first within their requirement band (T3, A-05; 14 §4.5.4).'),
      ('staffing.max_open_offers_per_practitioner', 'int', null, '3'::jsonb,
       'Open offers one practitioner may hold at once (F2, gate G12; 14 §4.5.6).'),
      ('staffing.overcommit_factor_bps', 'bps', 'bps', '10000'::jsonb,
       'Committed hours never exceed declared availability times this factor (F2; 14 §4.5.6).'),
      ('staffing.idle_floor_share_bps', 'bps', 'bps', '2500'::jsonb,
       'Minimum share of each run''s offers that goes to practitioners waiting longest (F3; 14 §4.5.6).'),
      ('staffing.override_rate_alert_bps', 'bps', 'bps', '2000'::jsonb,
       'Share of offers sent out of order that raises an override alert (F9; 14 §4.5.6).'),
      ('staffing.parity_ratio_floor_bps', 'bps', 'bps', '8000'::jsonb,
       'Cohort offer rate below this share of the panel rate is flagged (F10, four-fifths rule; 14 §4.5.6).')
    ) as t(key, value_type, unit, value, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description)
    values (r.key, 'staffing', r.value_type, r.unit, r.description)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Default stated in 14 Panels, Matching and Staffing',
            '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;
