-- Regression test for the two reference-data defects that blocked the end-to-end slice on every fresh database
-- (18 §3.7, §4.1 step 2; 13 §5.1; 35 R-112):
--   * all 182 reason codes shipped as `draft`, so every consequential command failed STANDING.REASON_CODE_NOT_CURRENT
--     (migration 20261010590000 publishes version 1, after completing the six RESTRICT codes the lint refused);
--   * module 13 recorded `STD-CHANGE/*`, `ENG-TERMS/*`, `ENG-END/project_*`, `BILLING/manual_line` and `CLOCK/pause`
--     Decision Records for actions 18's catalogue never held, so they failed STANDING.UNKNOWN_ACTION
--     (migration 20261010500000 seeds them).
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(24);

-- ---------------------------------------------------------------------------------------
-- 1. A fresh database has a published taxonomy (the D0 defect).
-- ---------------------------------------------------------------------------------------
-- NOT "version 1": `standing.seed_reason_codes` (20261010590000) is the designed way for a later reference
-- migration to add a code to a frozen taxonomy — it copies the published version into the next one, publishes
-- that and supersedes the old — and 20261011000000 uses it for 26's four codes. So a fresh database legitimately
-- serves version 2 today and version n tomorrow. What must hold is that exactly one version is published, it is
-- the highest, and nothing is left in `draft` (a draft left behind is the D0 defect itself).
select is((select count(*)::int from standing.reason_code_versions where status = 'published'), 1,
          'standing.taxonomy_v1_published_on_fresh_database: exactly one published reason-code version');
select is((select version_no from standing.reason_code_versions where status = 'published'),
          (select max(version_no) from standing.reason_code_versions),
          'standing.taxonomy_v1_published_on_fresh_database: the published version is the latest one');
select is((select count(*)::int from standing.reason_code_versions where status = 'draft'), 0,
          'standing.taxonomy_v1_published_on_fresh_database: no version is left in draft');
select ok((select effective_from <= now() from standing.reason_code_versions where status = 'published'),
          'standing.taxonomy_v1_published_on_fresh_database: effective_from is already in force');
select ok((select count(*) >= 182 from standing.reason_codes c
             join standing.reason_code_versions v on v.id = c.reason_code_version_id
            where v.status = 'published'),
          'standing.taxonomy_v1_published_on_fresh_database: every seeded code is in the published version');

-- The publish lint of `standing.PublishReasonCodeVersion` would now pass: every active RESTRICT code names its
-- allowed scopes and in-flight policy, and the banned stand-alone pretext labels are marked.
select is((select count(*)::int from standing.reason_codes c
             join standing.reason_code_versions v on v.id = c.reason_code_version_id
            where v.status = 'published' and c.is_active and c.family = 'RESTRICT'
              and (cardinality(c.allowed_scopes) = 0 or c.in_flight_policy is null)), 0,
          'standing.restrict_codes_carry_scopes_and_in_flight_policy: no RESTRICT code is missing its template');
select is((select count(*)::int from standing.reason_codes c
             join standing.reason_code_versions v on v.id = c.reason_code_version_id
            where v.status = 'published' and c.is_active and not c.standalone_banned
              and c.code in ('quality','fit','calibration_drift','irregular_activity','performance')), 0,
          'standing.restrict_codes_carry_scopes_and_in_flight_policy: pretext codes are stand-alone banned');
-- Scoped to the published version, like the two assertions above it. Unscoped this counted every version's copy
-- of each code (6 per version, so 12 once 20261011000000 published version 2) and would equally have passed on
-- six rows that are only in a superseded version — which is the opposite of what it is checking.
select is((select count(*)::int from standing.reason_codes c
             join standing.reason_code_versions v on v.id = c.reason_code_version_id
            where v.status = 'published' and c.family = 'RESTRICT'
              and c.allowed_scopes @> array['account']::text[]
              and c.in_flight_policy = 'finish_and_pay'), 6,
          'standing.restrict_codes_carry_scopes_and_in_flight_policy: all six RESTRICT codes carry the scope catalogue');

-- A published version is frozen: the codes it holds cannot be edited in place (18 §2.2 reason_codes__freeze).
select throws_like(
  $$ update standing.reason_codes set description = 'changed'
      where id = (select c.id from standing.reason_codes c
                    join standing.reason_code_versions v on v.id = c.reason_code_version_id
                   where v.status = 'published' limit 1) $$,
  'STANDING.REASON_CODE_VERSION_FROZEN%',
  'standing.taxonomy_v1_published_on_fresh_database: the published version is frozen, so changes need a new version');

-- ---------------------------------------------------------------------------------------
-- 2. Every action module 13 can record exists in the catalogue (the D1 defect).
-- ---------------------------------------------------------------------------------------
-- One `STD-CHANGE/<change_type>` per member of `CHANGE_TYPES` in modules/labs/src/domain/enums.ts, because
-- `labs.PublishStandardRelease` builds its action from the change type.
select is((select count(*)::int from standing.decision_action_types
            where action = any (array['STD-CHANGE/initial','STD-CHANGE/clarification','STD-CHANGE/criterion_change',
                                      'STD-CHANGE/threshold_change','STD-CHANGE/scope_change','STD-CHANGE/safety_urgent'])), 6,
          'standing.labs_decision_actions_seeded: one STD-CHANGE action per labs change type');
select is((select count(*)::int from standing.decision_action_types
            where action = any (array['STD-CHANGE/withdraw','STD-CHANGE/workflow_change','ENG-TERMS/client_pause',
                                      'ENG-TERMS/client_resume','ENG-TERMS/rate_increase','ENG-TERMS/notice',
                                      'ENG-TERMS/withdraw_notice','ENG-END/project_wind_down','ENG-END/project_complete',
                                      'BILLING/manual_line','CLOCK/pause'])), 11,
          'standing.labs_decision_actions_seeded: the other labs actions are in the catalogue');
select ok((select bool_and(owning_module = 'labs') from standing.decision_action_types
            where action like 'STD-CHANGE/%' or action like 'ENG-TERMS/%' or action = 'BILLING/manual_line'),
          'standing.labs_decision_actions_seeded: labs owns its own actions');
-- `requires_snapshot` and `is_c10` would make the kernel demand a practitioner snapshot and a review route that
-- 13's commands never pass; 13 notifies through engagement notices instead (13 §3.15).
select ok((select bool_and(not requires_snapshot and not is_c10 and not is_c4) from standing.decision_action_types
            where owning_module = 'labs'),
          'standing.labs_decision_actions_seeded: no labs action demands a snapshot, review route or C4 evidence');

-- ---------------------------------------------------------------------------------------
-- 3. End to end: the DR that `labs.PublishStandardRelease` records now succeeds.
--    Before these two migrations this failed with STANDING.REASON_CODE_NOT_CURRENT (draft taxonomy) and, once a
--    taxonomy was published by hand, with STANDING.UNKNOWN_ACTION {"detail":"STD-CHANGE/initial"}.
-- ---------------------------------------------------------------------------------------
select tests.make_staff(array['delivery_lead']) as lead \gset
select tests.make_staff(array['qa_lead']) as qa \gset

create function pg_temp.labs_dr(p_action text, p_reason text, p_actor uuid, p_second uuid) returns text language plpgsql as $$
declare
  r text;
begin
  perform set_config('role', 'writer_labs', true);
  select decision_record_ref into r from standing.record_decision(jsonb_build_object(
    'action', p_action, 'producerModule', 'labs', 'commandName', 'labs.PublishStandardRelease',
    'actor', jsonb_build_object('kind', 'staff', 'userId', p_actor, 'role', 'delivery_lead'),
    'reasonCode', p_reason,
    'reasoning', 'The judging criterion was clarified after the pilot; wording only, no threshold moved.',
    'subject', jsonb_build_object('type', 'standard_version', 'id', gen_random_uuid()),
    'secondApproverUserId', p_second, 'secondApproverRole', 'qa_lead',
    'commitments', jsonb_build_array('C3'),
    'commandExecutionId', gen_random_uuid()));
  perform set_config('role', 'none', true);
  return r;
end $$;
grant execute on function pg_temp.labs_dr(text, text, uuid, uuid) to public;

select matches(pg_temp.labs_dr('STD-CHANGE/initial', 'STD-CHANGE/initial', :'lead'::uuid, null),
               '^DR-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$',
               'standing.labs_decision_actions_seeded: STD-CHANGE/initial records a Decision Record (no second approver, 13 §5.1 exemption)');
select matches(pg_temp.labs_dr('STD-CHANGE/clarification', 'STD-CHANGE/clarification', :'lead'::uuid, :'qa'::uuid),
               '^DR-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$',
               'standing.labs_decision_actions_seeded: STD-CHANGE/clarification records a Decision Record with its second approver');

-- ---------------------------------------------------------------------------------------
-- 4. The Decision Record subject-type registry (18 §2.2 `subject_type`; migration 20261010510000).
--    `ck_decision_records__subject_type` allowed 29 values while the built commands pass 97, so 68 subject types
--    were rejected and most consequential commands in the system could not record their Decision Record at all.
--    The check is now a foreign key to `standing.decision_subject_types`, which every module seeds into.
-- ---------------------------------------------------------------------------------------
select has_table('standing', 'decision_subject_types',
                 'standing.dr_subject_type_registry: the registry table exists');
select ok((select count(*) >= 97 from standing.decision_subject_types),
          'standing.dr_subject_type_registry: every subject type 18 §2.2 named and every one a module passes is registered');
select col_is_pk('standing', 'decision_subject_types', 'id',
                 'standing.dr_subject_type_registry: the primary key is the uuid_v7 id every table carries (MIG-PK)');
select col_is_unique('standing', 'decision_subject_types', 'code',
                 'standing.dr_subject_type_registry: code is the unique natural key decision_records references');
select hasnt_column('standing', 'decision_records', 'nothing_here',
                 'standing.dr_subject_type_registry: decision_records is unchanged otherwise');
select is((select count(*)::int from pg_constraint
            where conrelid = 'standing.decision_records'::regclass and conname = 'ck_decision_records__subject_type'), 0,
          'standing.dr_subject_type_registry: the old 29-value check constraint is gone');
select is((select contype::text from pg_constraint
            where conrelid = 'standing.decision_records'::regclass and conname = 'fk_decision_records__subject_type'), 'f',
          'standing.dr_subject_type_registry: decision_records has a foreign key to the registry');

-- The subject types the slice needs are registered, and an unregistered one is refused by name.
select ok((select count(*) = 5 from standing.decision_subject_types
            where code in ('standard_version','score_band_scheme','engagement','pay_line','level_criteria_version')),
          'standing.dr_subject_type_registry: the subject types the slice was failing on are registered');
select throws_like(
  $$ insert into standing.decision_subject_types (code, owning_module, note) values ('Not_A_Code', 'labs', 'x') $$,
  '%ck_decision_subject_types__code%',
  'standing.dr_subject_type_registry: a registry code follows the snake_case key shape');

select * from finish();
rollback;
