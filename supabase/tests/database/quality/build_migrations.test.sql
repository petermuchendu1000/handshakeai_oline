-- Module 16 build migrations (20261009160000–20261009160300): the escalation-aware review index, the
-- calibration_needs table, the quality.* operational parameters, the AGR-1 method seeded active, the quality
-- Decision Record actions and reason codes, and the SLA-CHALLENGE draft definition.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- 1. Escalation index allows the escalation review beside the escalated standard review -------------------------
select has_table('quality', 'calibration_needs', 'calibration_needs table exists');
select col_is_pk('quality', 'calibration_needs', 'id', 'calibration_needs id is the PK');
select index_is_unique('quality', 'calibration_needs', 'uq_calibration_needs__placement', 'one need per placement');
select ok(
  (select indexdef ~ 'escalated' from pg_catalog.pg_indexes where schemaname = 'quality' and indexname = 'uq_reviews__one_active_decisive'),
  'uq_reviews__one_active_decisive excludes decision = escalated');

-- 2. Parameters seeded at version 1 with the documented defaults -----------------------------------------------
select is(
  (select (v.value #>> '{}')::int from platform.config_parameters p join platform.config_parameter_versions v on v.parameter_id = p.id and v.version_no = 1 where p.key = 'quality.default_sample_rate_bps'),
  2000, 'default_sample_rate_bps is 2000 bps');
select is(
  (select (v.value #>> '{}')::int from platform.config_parameters p join platform.config_parameter_versions v on v.parameter_id = p.id and v.version_no = 1 where p.key = 'quality.agreement_min_units'),
  30, 'agreement_min_units is 30');
select is(
  (select p.owner_module from platform.config_parameters p where p.key = 'quality.investigation_account_days'),
  'quality', 'investigation_account_days is owned by quality');
select is(
  (select count(*)::int from platform.config_parameters where key like 'quality.%'),
  39, 'all 39 quality parameters are seeded');

-- 3. AGR-1 method is active with a stable spec hash ------------------------------------------------------------
select is((select status from quality.agreement_methods where method_key = 'AGR' and version_no = 1), 'active', 'AGR-1 is active');
select is(
  (select spec_sha256 from quality.agreement_methods where method_key = 'AGR' and version_no = 1),
  quality.sha256_hex('{"ci":{"confidence":0.95,"method":"bootstrap_bca","replicates":2000},"method_key":"AGR","primary_coefficient":"krippendorff_alpha","thresholds":{"min_units":30,"preliminary_units":200},"version_no":1}'),
  'AGR-1 spec_sha256 matches the canonical JSON of its spec');
select is(
  (select spec -> 'primary_coefficient' #>> '{}' from quality.agreement_methods where method_key = 'AGR'),
  'krippendorff_alpha', 'AGR-1 primary coefficient is Krippendorff alpha');

-- 4. Decision actions and reason codes -------------------------------------------------------------------------
select ok((select bool_and(a.owning_module = 'quality') from standing.decision_action_types a where a.action = any(array['REVIEW/not_accepted','REFEREE/qualify','GOLD/publish','METHOD/publish','PILOT/go','AUTH/restriction_proposed'])),
  'quality DR actions are owned by quality');
select is((select count(*)::int from standing.decision_action_types where action like 'AUTH/%'), 3, 'three AUTH actions');
select ok((select is_adverse from standing.decision_action_types where action = 'AUTH/restriction_proposed'), 'restriction_proposed is adverse');
select ok((select requires_field_qualification from standing.decision_action_types where action = 'REFEREE/qualify'), 'REFEREE/qualify is field-qualified');
select ok(
  (select exists (select 1 from standing.reason_codes rc join standing.reason_code_versions v on v.id = rc.reason_code_version_id where v.version_no = 1 and v.status = 'draft' and rc.family = 'GOLD' and rc.code = 'over_exposed')),
  'GOLD/over_exposed reason code is in the draft taxonomy');
select ok(
  (select exists (select 1 from standing.reason_codes rc join standing.reason_code_versions v on v.id = rc.reason_code_version_id where v.version_no = 1 and rc.family = 'AUTH' and rc.code = 'evidence_standard_met')),
  'AUTH/evidence_standard_met reason code exists');

-- 5. SLA-CHALLENGE is a draft (C10 needs A-27 sign-off before active) ------------------------------------------
select is((select status from platform.sla_definitions where clock_code = 'SLA-CHALLENGE'), 'draft', 'SLA-CHALLENGE stays draft until signed off');

select finish();
rollback;
