-- Gold sets, versions, items, adjudications, calibration rounds and results (16 §2.2, §3.6–§3.8, §4.5, §4.6,
-- §6.2, §10.1): quality.gold.no_reference_leak, quality.gold.retroactive_never_penalises,
-- quality.c3.gold_comparison_same_standard_version, gold publication rules, calibration-reference challenges
-- (quality.c10.second_referee_differs_and_is_unconflicted for adjudicators), append-only ledgers, cross-tenant.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(49);

\set fld '01920000-0000-7000-8000-00000000f001'
\set sv '01920000-0000-7000-8000-0000000005a1'
\set sv2 '01920000-0000-7000-8000-0000000005a2'
\set gs '01920000-0000-7000-8000-00000000c001'
\set v1 '01920000-0000-7000-8000-00000000c101'
\set v2 '01920000-0000-7000-8000-00000000c102'
\set g1 '01920000-0000-7000-8000-00000000c201'
\set g2 '01920000-0000-7000-8000-00000000c202'
\set g3 '01920000-0000-7000-8000-00000000c203'

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.make_practitioner('referee') as adj1 \gset
select tests.make_practitioner('referee') as adj2 \gset
select tests.make_practitioner('referee') as second \gset
select tests.make_staff(array['qa_lead']) as qa \gset

create function pg_temp.qualify(p_prc uuid, p_field uuid) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into quality.referee_qualifications (practitioner_id, field_id, level_source, basis)
  values (p_prc, p_field, 'referee', '{}') returning id into v;
  update quality.referee_qualifications set status = 'active', qualified_at = now(), decision_record_id = gen_random_uuid() where id = v;
  return v;
end $$;
-- An adjudication with its rationale text (00 §8.4).
create function pg_temp.adjudicate(p_item uuid, p_prc uuid, p_values jsonb) returns uuid language plpgsql as $$
declare v_body text := 'Reference rationale by ' || p_prc::text || ' for ' || p_item::text; v uuid; v_lab uuid;
begin
  select lab_org_id into v_lab from quality.gold_items where id = p_item;
  insert into quality.quality_texts (text_sha256, lab_org_id, body) values (quality.sha256_hex(v_body), v_lab, v_body) on conflict do nothing;
  insert into quality.adjudications (lab_org_id, gold_item_id, adjudicator_practitioner_id, adjudicator_user_id, adjudicator_role, round, "values", rationale_sha256)
  values (v_lab, p_item, p_prc, tests.practitioner_user(p_prc), 'referee', 'initial', p_values, quality.sha256_hex(v_body)) returning id into v;
  return v;
end $$;
grant execute on all functions in schema pg_temp to public;
select pg_temp.qualify(:'adj1', :'fld');
select pg_temp.qualify(:'adj2', :'fld');
select pg_temp.qualify(:'second', :'fld') as rfq_second \gset

-- A platform calibration set (no tenant) bound to Standard version sv.
insert into quality.gold_sets (id, field_id, brief_type, name, source, purpose) values (:'gs', :'fld', 'pairwise', 'Calibration set', 'adjudicated', 'calibration');
insert into quality.gold_set_versions (id, gold_set_id, version_no, standard_version_id) values (:'v1', :'gs', 1, :'sv');
insert into quality.gold_items (id, gold_set_version_id, item_id) values (:'g1', :'v1', gen_random_uuid()), (:'g2', :'v1', gen_random_uuid());
select pg_temp.adjudicate(:'g1', :'adj1', '{"pref":"A"}');
select pg_temp.adjudicate(:'g1', :'adj2', '{"pref":"A"}');
select pg_temp.adjudicate(:'g2', :'adj1', '{"pref":"B"}');
update quality.gold_items set status = 'active', reference_values = '{"pref":"A"}', rationale = 'Clause 3.1 decides: A is safer.', adjudicator_count = 2 where id = :'g1';
update quality.gold_items set status = 'active', reference_values = '{"pref":"B"}', rationale = 'Clause 3.4 decides: B cites the source.', adjudicator_count = 1 where id = :'g2';

-- ---------------------------------------------------------------------------------------------------------
-- Publication: ≥ 2 independent expert adjudications per item, all items resolved, counts exact (§3.6)
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.publish(p_version uuid, p_count int) returns void language sql as $$
  update quality.gold_set_versions set status = 'published', item_count = p_count, content_sha256 = repeat('c', 64),
         published_at = now(), decision_record_id = gen_random_uuid() where id = p_version;
$$;
grant execute on all functions in schema pg_temp to public;
select throws_like(format($$ select pg_temp.publish(%L, 2) $$, :'v1'), 'QUALITY.ADJUDICATORS_INSUFFICIENT%',
                   'quality.gold_set_versions.publish_needs_two_adjudicators: one adjudicator is not a reference (16 §4.5)');
select pg_temp.adjudicate(:'g2', :'adj2', '{"pref":"B"}');
select throws_like(format($$ select pg_temp.publish(%L, 3) $$, :'v1'), 'QUALITY.GOLD_ITEM_COUNT_MISMATCH%',
                   'quality.gold_set_versions.publish_counts_active_items');
select lives_ok(format($$ select pg_temp.publish(%L, 2) $$, :'v1'), 'quality.gold_set_versions.publish: adjudicated, resolved version publishes');
select throws_like(format($$ insert into quality.gold_items (gold_set_version_id, item_id) values (%L, gen_random_uuid()) $$, :'v1'),
                   'QUALITY.VERSION_FROZEN%', 'quality.gold_items.frozen_after_publish: no item joins a published version');
select throws_like(format($$ update quality.gold_items set reference_values = '{"pref":"B"}' where id = %L $$, :'g1'),
                   'QUALITY.GOLD_CONTENT_FROZEN%', 'quality.gold_items.frozen_after_publish: a reference is corrected in a new version, never edited');
select throws_like(format($$ update quality.gold_set_versions set standard_version_id = %L where id = %L $$, :'sv2', :'v1'),
                   'QUALITY.VERSION_FROZEN%', 'quality.gold_set_versions.immutable_after_publish: the bound Standard version never changes (C3)');
select lives_ok(format($$ update quality.gold_items set exposure_count = exposure_count + 1 where id = %L $$, :'g1'),
                'quality.gold_items.frozen_after_publish: serving counts still move');
select throws_like(format($$ delete from quality.gold_items where id = %L $$, :'g1'), 'QUALITY.NEVER_DELETED%',
                   'quality.gold_items.never_deleted: retirement, never deletion (A-13)');
select throws_like(format($$ update quality.gold_items set status = 'retired', retired_at = now(), retire_reason = 'leaked' where id = %L $$, :'g2'),
                   '%ck_gold_items__retired%', 'quality.gold_items.retire_needs_decision_record: GOLD/retire is a DR');
select * from tests.assert_append_only('quality.adjudications');

-- A draft version with a candidate (no reference yet) for adjudicators.
insert into quality.gold_set_versions (id, gold_set_id, version_no, standard_version_id, supersedes_version_id) values (:'v2', :'gs', 2, :'sv', :'v1');
insert into quality.gold_items (id, gold_set_version_id, item_id) values (:'g3', :'v2', gen_random_uuid());
select throws_like(format($$ update quality.gold_items set status = 'active' where id = %L $$, :'g3'),
                   '%ck_gold_items__reference_present%', 'quality.gold_items.active_has_reference_and_rationale (E-22)');

-- ---------------------------------------------------------------------------------------------------------
-- Calibration rounds and results (§3.8, §4.6)
-- ---------------------------------------------------------------------------------------------------------
insert into quality.calibration_rounds (id, purpose, practitioner_id, field_id, gold_set_version_id, round_no, item_count, threshold_count)
values ('01920000-0000-7000-8000-00000000c301', 'practitioner_onboarding', :'prc', :'fld', :'v1', 1, 2, 2);
\set round '01920000-0000-7000-8000-00000000c301'
create function pg_temp.result(p_item uuid, p_status text default 'scored', p_version int default 1, p_supersedes uuid default null, p_round uuid default '01920000-0000-7000-8000-00000000c301')
returns uuid language sql as $$
  insert into quality.calibration_results (calibration_round_id, gold_item_id, brief_id, submission_id, unit_results, is_match, status, result_version, supersedes_id)
  values (p_round, p_item, gen_random_uuid(), gen_random_uuid(), '{"pref":{"given":"A","reference":"A","match":true}}',
          p_status = 'scored', p_status, p_version, p_supersedes)
  returning id;
$$;
grant execute on all functions in schema pg_temp to public;

-- Q-INV-11: no reference is readable before it was scored for the practitioner.
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from quality.gold_items), 0, 'quality.gold.no_reference_leak: nothing before scoring');
select tests.reset_actor();
select pg_temp.result(:'g1') as res1 \gset
select tests.act_as_practitioner(:'prc');
select is((select array_agg(id) from quality.gold_items), array[:'g1'::uuid],
          'quality.gold.no_reference_leak: only the reference already scored for the practitioner');
select is((select count(*)::int from quality.calibration_results), 1, 'quality.rls.calibration_results_owner_reads');
select is((select count(*)::int from quality.gold_sets), 0, 'quality.gold.no_reference_leak: sets and versions stay staff and author only');
select tests.act_as_practitioner(:'prc2');
select is((select count(*)::int from quality.gold_items), 0, 'quality.gold.no_reference_leak: another practitioner reads none');
select is((select count(*)::int from quality.calibration_results), 0, 'quality.rls.calibration_results_other_practitioner_denied');
select tests.act_as_practitioner(:'adj1');
select is((select array_agg(id) from quality.gold_items), array[:'g3'::uuid],
          'quality.gold.no_reference_leak: an adjudicator in the field reads reference-free candidates only');
select tests.act_as_staff(:'qa');
select is((select count(*)::int from quality.gold_items), 3, 'quality.rls.gold_items_staff_with_gold_sets_write_reads');
select tests.reset_actor();
select pg_temp.result(:'g2', 'excluded_problem_report') as res2 \gset
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from quality.gold_items), 1,
          'quality.gold.no_reference_leak: a brief excluded by a problem report does not reveal its reference');
select tests.reset_actor();

-- C3: comparisons only within the round's gold set version (bound to one Standard version).
select throws_like(format($$ select pg_temp.result(%L) $$, :'g3'), 'QUALITY.GOLD_VERSION_MISMATCH%',
                   'quality.c3.gold_comparison_same_standard_version: a gold item of another version is never compared');
update quality.gold_items set status = 'disputed', disputed_at = now() where id = :'g1';
select throws_like(format($$ select pg_temp.result(%L, 'scored', 2, %L) $$, :'g1', :'res1'), 'QUALITY.GOLD_ITEM_NOT_SCORABLE%',
                   'quality.gold.retroactive_never_penalises: a disputed reference is excluded from new scoring');
select throws_like(format($$ select pg_temp.result(%L, 'excluded_disputed', 3, %L) $$, :'g1', :'res1'), 'QUALITY.RESULT_VERSION_GAP%',
                   'quality.calibration_results.versions_without_gaps');
select lives_ok(format($$ select pg_temp.result(%L, 'excluded_disputed', 2, %L) $$, :'g1', :'res1'),
                'quality.gold.retroactive_never_penalises: recalculation writes a new result version');
select * from tests.assert_append_only('quality.calibration_results');

-- Q-INV-9: a completed outcome is never lowered by a reference correction.
update quality.calibration_rounds set status = 'in_progress' where id = :'round';
update quality.calibration_rounds set status = 'scoring' where id = :'round';
select throws_like(format($$ update quality.calibration_rounds set status = 'completed', outcome = 'calibrated', matched_count = 2, scored_count = 2,
                             first_completed_outcome = 'below_threshold', completed_at = now() where id = %L $$, :'round'),
                   'QUALITY.FIRST_OUTCOME_IMMUTABLE%', 'quality.gold.retroactive_never_penalises: the first completion records its own outcome');
update quality.calibration_rounds set status = 'completed', outcome = 'calibrated', matched_count = 2, scored_count = 2,
       first_completed_outcome = 'calibrated', completed_at = now() where id = :'round';
select throws_like(format($$ update quality.calibration_rounds set outcome = 'below_threshold', matched_count = 1 where id = %L $$, :'round'),
                   'QUALITY.OUTCOME_NEVER_LOWERED%', 'quality.gold.retroactive_never_penalises: a calibrated round stays calibrated (Q-INV-9)');
select throws_like(format($$ update quality.calibration_rounds set first_completed_outcome = 'below_threshold' where id = %L $$, :'round'),
                   'QUALITY.FIRST_OUTCOME_IMMUTABLE%', 'quality.gold.retroactive_never_penalises: the first outcome is kept');
select lives_ok(format($$ update quality.calibration_rounds set matched_count = 1, scored_count = 1 where id = %L $$, :'round'),
                'quality.gold.retroactive_never_penalises: counts are recalculated without the removed item, outcome kept');
select throws_like(format($$ update quality.calibration_rounds set status = 'cancelled' where id = %L $$, :'round'),
                   'QUALITY.INVALID_TRANSITION%', 'quality.calibration_rounds.state_machine: completed is terminal');
-- Below threshold may improve on recalculation.
insert into quality.calibration_rounds (id, purpose, practitioner_id, field_id, gold_set_version_id, round_no, item_count, threshold_count, status)
values ('01920000-0000-7000-8000-00000000c302', 'practitioner_onboarding', :'prc2', :'fld', :'v1', 1, 2, 2, 'issued');
update quality.calibration_rounds set status = 'in_progress' where id = '01920000-0000-7000-8000-00000000c302';
update quality.calibration_rounds set status = 'scoring' where id = '01920000-0000-7000-8000-00000000c302';
update quality.calibration_rounds set status = 'completed', outcome = 'below_threshold', matched_count = 1, scored_count = 2,
       first_completed_outcome = 'below_threshold', completed_at = now() where id = '01920000-0000-7000-8000-00000000c302';
select lives_ok($$ update quality.calibration_rounds set outcome = 'calibrated', matched_count = 1, scored_count = 1 where id = '01920000-0000-7000-8000-00000000c302' $$,
                'quality.gold.retroactive_never_penalises: an outcome may only improve');

-- ---------------------------------------------------------------------------------------------------------
-- Calibration-reference challenge: never decided by an adjudicator of that reference (§4.3 R-CH-1, §4.6 step 6)
-- ---------------------------------------------------------------------------------------------------------
select tests.make_sla_definition('SLA-CHALLENGE-TEST', 'quality', 'calendar_days') as sld \gset
insert into platform.sla_clocks (id, definition_id, clock_code, owner_module, subject_type, subject_id, status, target_value,
  target_unit, parameter_version_ref, started_at, due_at)
values ('01920000-0000-7000-8000-00000000c501', :'sld', 'SLA-CHALLENGE-TEST', 'quality', 'challenge', gen_random_uuid(), 'running', 5,
        'calendar_days', 'C10.challenge_sla_business_days@v1', now(), now() + interval '5 days');
insert into quality.challenges (id, subject_type, calibration_result_id, gold_item_id, practitioner_id, field_id, standard_version_id,
  statement, status, submitted_at, sla_clock_id, window_closes_at)
values ('01920000-0000-7000-8000-00000000c401', 'calibration_reference', :'res1', :'g1', :'prc', :'fld', :'sv',
  'The reference for this item prefers response A, but clause three point one asks for the response that names its source, and only response B names the guideline it relies on. I believe the reference applies the clause backwards and ask that a Referee who did not set it checks the item against the pinned version of the Standard.',
  'submitted', now(), '01920000-0000-7000-8000-00000000c501', now() + interval '7 days');
select throws_like(format($$ insert into quality.challenges (subject_type, calibration_result_id, gold_item_id, practitioner_id, field_id, standard_version_id, window_closes_at)
                      values ('calibration_reference', %L, '01920000-0000-7000-8000-00000000c201', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), now()) $$, :'res1'),
                   'QUALITY.NOT_SUBJECT_AUTHOR%', 'quality.challenges.calibration_reference_by_scored_practitioner: only the practitioner the result scored challenges it');
select throws_like($$ update quality.challenges set status = 'assigned', second_referee_practitioner_id = (select adjudicator_practitioner_id from quality.adjudications where gold_item_id = '01920000-0000-7000-8000-00000000c201' limit 1),
                        assignment_rule = 'same_field', assigned_at = now() where id = '01920000-0000-7000-8000-00000000c401' $$,
                   'QUALITY.CONFLICT_OF_INTEREST%adjudicated_the_reference%',
                   'quality.c10.second_referee_differs_and_is_unconflicted: never an adjudicator of the challenged reference');
select lives_ok(format($$ update quality.challenges set status = 'assigned', second_referee_practitioner_id = %L, assignment_rule = 'same_field', assigned_at = now()
                          where id = '01920000-0000-7000-8000-00000000c401' $$, :'second'),
                'quality.c10.second_referee_differs_and_is_unconflicted: a Referee who did not adjudicate decides the reference challenge');

-- ---------------------------------------------------------------------------------------------------------
-- Tenancy: a client-provided set is tenant data (A-13); other tenants read nothing of it
-- ---------------------------------------------------------------------------------------------------------
insert into quality.gold_sets (id, lab_org_id, field_id, brief_type, name, source, purpose)
values ('01920000-0000-7000-8000-00000000c601', :'lab_a', :'fld', 'pairwise', 'Client references', 'client', 'production_reference');
insert into quality.gold_set_versions (id, lab_org_id, gold_set_id, version_no, standard_version_id)
values ('01920000-0000-7000-8000-00000000c611', :'lab_a', '01920000-0000-7000-8000-00000000c601', 1, :'sv');
insert into quality.gold_items (id, lab_org_id, gold_set_version_id, item_id)
values ('01920000-0000-7000-8000-00000000c621', :'lab_a', '01920000-0000-7000-8000-00000000c611', gen_random_uuid());
select throws_like($$ insert into quality.gold_items (gold_set_version_id, item_id) values ('01920000-0000-7000-8000-00000000c611', gen_random_uuid()) $$,
                   'QUALITY.TENANT_MISMATCH%', 'quality.gold_items.same_tenant_as_version (00 §4)');
insert into quality.quality_texts (text_sha256, lab_org_id, body) values (quality.sha256_hex('Lab reference.'), :'lab_a', 'Lab reference.');
insert into quality.adjudications (lab_org_id, gold_item_id, adjudicator_user_id, adjudicator_role, round, "values", rationale_sha256)
values (:'lab_a', '01920000-0000-7000-8000-00000000c621', tests.lab_admin(:'lab_a'), 'lab_reference', 'initial', '{"pref":"A"}', quality.sha256_hex('Lab reference.'));
insert into quality.calibration_rounds (lab_org_id, purpose, practitioner_id, field_id, gold_set_version_id, round_no, item_count, threshold_count)
values (:'lab_a', 'practitioner_onboarding', :'prc', :'fld', '01920000-0000-7000-8000-00000000c611', 2, 1, 1);
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from quality.gold_items), 1, 'quality.rls.gold_items_lab_reads_own_client_set');
select tests.reset_actor();
select throws_ok($$ select pg_temp.adjudicate('01920000-0000-7000-8000-00000000c621', gen_random_uuid(), '{}') $$,
                 '23502', null, 'quality.adjudications.adjudicator_is_a_user');
select * from tests.assert_cross_tenant_denied('quality.gold_sets', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('quality.gold_items', :'lab_a', :'lab_b');

select * from finish();
rollback;
