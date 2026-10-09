-- Open Ledger schema (20 §2.2, §3, §6.2, §10.1 LED-2, LED-3, LED-5, LED-6, LED-8, LED-9, LED-10, LED-12, LED-13; C6, C15,
-- C20): registry immutability, hash-checked computations, disclosure-guarded audience and published figures, raw values
-- staff-only, freeze checklist and sign-offs, append-only publication rows, tenant project exports.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select * from no_plan();

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_staff(array['data_owner']) as stf_data \gset
select tests.make_staff(array['support_agent']) as stf_support \gset
select tests.make_staff(array['data_owner'], array[:'lab_b'::uuid]) as stf_data_b \gset
insert into platform.signing_keys (key_ref, purpose, public_key, fingerprint_sha256, status, activated_at, retired_at)
values ('art-2026-10-cnledgertest', 'artifact', 'cnledgertestAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', encode(sha256('cnledgertest'::bytea), 'hex'), 'retired', now(), now());
select tests.make_file('public') as csv_file \gset
select tests.make_file('tenant', :'lab_a') as export_file \gset
\set prj '''0192f2a0-0000-7000-8000-0000000fa001'''

-- ---------------------------------------------------------------------------------------------------------
-- Registry (LED-2, LED-12)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('ledger');
insert into ledger.method_versions (id, version_no, title, body_md, body_sha256, effective_from_quarter)
values ('0192f2a0-0000-7000-8000-0000000f0001', 1, 'Ledger method', 'Method text with {{param:C6.public_min_n}}', repeat('1', 64), '2026-Q4');
insert into ledger.metric_definitions (id, key, slug, name, group_key, commitment_ids, owner_user_id)
values ('0192f2a0-0000-7000-8000-0000000f0101', 'LG-ACTIVE', 'active-practitioners', 'Practitioners paid in the last 30 days', 'network', '{C6}', gen_random_uuid());
select throws_like($$ insert into ledger.metric_definitions (key, slug, name, group_key, owner_user_id) values ('LED-ACTIVE', 'x', 'X', 'network', gen_random_uuid()) $$,
                   '%ck_metric_definitions__key%', 'ledger.no_unregistered_figure_keys: metric keys are LG-* only (35 R-016)');
insert into ledger.metric_definition_versions (id, metric_definition_id, version_no, plain_definition, numerator, inclusion_rules, exclusion_rules,
  components, unit_label, privacy_unit, allowed_scopes, audiences, period_types, computation_ref, query_sha256, source_views, refresh_cadence,
  method_version_id, effective_from_quarter)
values ('0192f2a0-0000-7000-8000-0000000f0201', '0192f2a0-0000-7000-8000-0000000f0101', 1, 'Practitioners with a paid line in 30 days.', 'Distinct practitioners',
        'Paid lines', 'None', '[{"key":"value","value_kind":"count","is_primary":true}]', 'practitioners', 'practitioner', '{network,project}',
        '{staff,lab_project,public_live,public_quarterly}', '{rolling_30d,quarter,project_to_date}', 'ledger.fn_lg_active_v1', repeat('2', 64),
        '{pay.rv_pay_lines}', 'hourly', '0192f2a0-0000-7000-8000-0000000f0001', '2026-Q4');
select throws_like($$ insert into ledger.metric_definition_versions (metric_definition_id, version_no, plain_definition, numerator, inclusion_rules, exclusion_rules,
                        components, unit_label, privacy_unit, allowed_scopes, audiences, period_types, computation_ref, query_sha256, source_views, refresh_cadence,
                        method_version_id, effective_from_quarter)
                      values ('0192f2a0-0000-7000-8000-0000000f0101', 2, 'x', 'x', 'x', 'x', '[{"key":"value"}]', 'u', 'practitioner', '{network}', '{staff}',
                        '{week}', 'ledger.fn_lg_active_v2', repeat('3', 64), '{pay.pay_lines}', 'hourly', '0192f2a0-0000-7000-8000-0000000f0001', '2027-Q1') $$,
                   '%ck_metric_definition_versions__%', 'ledger.definition_version_immutable_after_review: sources are reporting views only (rv_*) and version 2 needs a change note');
update ledger.metric_definition_versions set status = 'in_review', submitted_at = now() where id = '0192f2a0-0000-7000-8000-0000000f0201';
select throws_like($$ update ledger.metric_definition_versions set plain_definition = 'quietly changed' where id = '0192f2a0-0000-7000-8000-0000000f0201' $$,
                   'LEDGER.DEFINITION_VERSION_IMMUTABLE%', 'ledger.definition_version_immutable_after_review: the text is frozen from in_review');
select throws_like($$ update ledger.metric_definition_versions set query_sha256 = repeat('9', 64) where id = '0192f2a0-0000-7000-8000-0000000f0201' $$,
                   'LEDGER.DEFINITION_VERSION_IMMUTABLE%', 'ledger.definition_version_immutable_after_review: the recorded function hash is frozen');
select throws_like(format($$ update ledger.metric_definition_versions set status = 'approved', approved_by = %L, second_approver_id = %L, approved_at = now(),
                             decision_record_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-0000000f0201' $$, :'stf_data', :'stf_data'),
                   '%ck_metric_definition_versions__two_person%', 'ledger.definition_version_immutable_after_review: approval needs two different people');
update ledger.metric_definition_versions set status = 'approved', approved_by = gen_random_uuid(), second_approver_id = gen_random_uuid(), approved_at = now(),
       decision_record_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-0000000f0201';
update ledger.metric_definition_versions set status = 'active' where id = '0192f2a0-0000-7000-8000-0000000f0201';
select throws_like($$ update ledger.metric_definition_versions set status = 'draft' where id = '0192f2a0-0000-7000-8000-0000000f0201' $$,
                   'LEDGER.DEFINITION_TRANSITION_INVALID%', 'ledger.definition_version_immutable_after_review: an active version never returns to draft');
select throws_like($$ delete from ledger.metric_definition_versions where id = '0192f2a0-0000-7000-8000-0000000f0201' $$,
                   '%', 'ledger.definition_version_immutable_after_review: a reviewed version is never deleted (no privilege, and the trigger refuses)');
update ledger.metric_definitions set status = 'live_internal', current_version_id = '0192f2a0-0000-7000-8000-0000000f0201' where id = '0192f2a0-0000-7000-8000-0000000f0101';
update ledger.metric_definitions set status = 'published', first_published_quarter = '2026-Q4' where id = '0192f2a0-0000-7000-8000-0000000f0101';
select throws_like($$ update ledger.metric_definitions set status = 'live_internal' where id = '0192f2a0-0000-7000-8000-0000000f0101' $$,
                   'LEDGER.METRIC_TRANSITION_INVALID%', 'ledger.published_metric_cannot_be_unpublished: published never returns to live_internal (C6)');
select throws_like($$ update ledger.metric_definitions set slug = 'renamed' where id = '0192f2a0-0000-7000-8000-0000000f0101' $$,
                   'LEDGER.METRIC_IMMUTABLE%', 'ledger.published_metric_cannot_be_unpublished: a published slug never changes');
select throws_like($$ delete from ledger.metric_definitions where id = '0192f2a0-0000-7000-8000-0000000f0101' $$,
                   '%', 'ledger.published_metric_cannot_be_unpublished: a metric is never deleted (no privilege, and the trigger refuses)');
select throws_like($$ update ledger.metric_definitions set status = 'retired' where id = '0192f2a0-0000-7000-8000-0000000f0101' $$,
                   '%ck_metric_definitions__retired%', 'ledger.published_metric_cannot_be_unpublished: retirement is public, with a reason');

-- ---------------------------------------------------------------------------------------------------------
-- Computations (LED-3) and values
-- ---------------------------------------------------------------------------------------------------------
select throws_like($$ insert into ledger.metric_computations (run_id, definition_version_id, kind, period_type, period_start, period_end, as_of, query_sha256,
                        code_release, source_row_count, input_digest_sha256, status, started_at, finished_at)
                      values (gen_random_uuid(), '0192f2a0-0000-7000-8000-0000000f0201', 'live', 'rolling_30d', current_date - 30, current_date, now(), repeat('9', 64),
                        'abc', 10, repeat('4', 64), 'succeeded', now(), now()) $$,
                   'LEDGER.QUERY_HASH_MISMATCH%', 'ledger.computation_refuses_hash_mismatch: a computation with values must have run the recorded function');
select lives_ok($$ insert into ledger.metric_computations (run_id, definition_version_id, kind, period_type, period_start, period_end, as_of, query_sha256,
                     code_release, source_row_count, input_digest_sha256, status, error_code, started_at, finished_at)
                   values (gen_random_uuid(), '0192f2a0-0000-7000-8000-0000000f0201', 'live', 'rolling_30d', current_date - 30, current_date, now(), repeat('9', 64),
                     'abc', 0, repeat('4', 64), 'failed', 'LEDGER.QUERY_HASH_MISMATCH', now(), now()) $$,
                'ledger.computation_refuses_hash_mismatch: a mismatch is recorded only as a failed computation');
insert into ledger.metric_computations (id, run_id, definition_version_id, kind, period_type, period_start, period_end, as_of, query_sha256, code_release,
  source_row_count, input_digest_sha256, status, started_at, finished_at)
values ('0192f2a0-0000-7000-8000-0000000f0301', gen_random_uuid(), '0192f2a0-0000-7000-8000-0000000f0201', 'live', 'rolling_30d', current_date - 30, current_date,
        now(), repeat('2', 64), 'abc', 100, repeat('4', 64), 'succeeded', now(), now());
select throws_like($$ insert into ledger.metric_values (computation_id, metric_definition_id, definition_version_id, scope_type, scope_key, period_type,
                        period_start, period_end, as_of, component, value_kind, value_int, n, distinct_contributors, public_disclosure, lab_disclosure)
                      select id, '0192f2a0-0000-7000-8000-0000000f0101', definition_version_id, 'network', 'all', period_type, period_start, period_end, as_of,
                             'value', 'count', 5, 5, 5, 'ok', 'ok' from ledger.metric_computations where status = 'failed' $$,
                   'LEDGER.COMPUTATION_FAILED%', 'ledger.computation_refuses_hash_mismatch: a failed computation writes no values');
insert into ledger.metric_values (id, computation_id, metric_definition_id, definition_version_id, scope_type, scope_key, lab_org_id, project_id, period_type,
  period_start, period_end, as_of, component, value_kind, value_int, n, distinct_contributors, max_single_tenant_n, public_disclosure, lab_disclosure)
select v.id, c.id, '0192f2a0-0000-7000-8000-0000000f0101', c.definition_version_id, v.scope_type, v.scope_key, v.lab, v.prj, c.period_type,
       c.period_start, c.period_end, c.as_of, 'value', 'count', v.val, v.n, v.n, v.n, v.pub, v.lab_d
  from ledger.metric_computations c
  cross join (values ('0192f2a0-0000-7000-8000-0000000f0401'::uuid, 'network', 'all', null::uuid, null::uuid, 12::bigint, 12, 'below_min_n', 'not_applicable'),
                     ('0192f2a0-0000-7000-8000-0000000f0402'::uuid, 'project', 'prj_a', :'lab_a'::uuid, :prj::uuid, 3::bigint, 3, 'not_applicable', 'below_min_n'),
                     ('0192f2a0-0000-7000-8000-0000000f0403'::uuid, 'project', 'prj_a2', :'lab_a'::uuid, :prj::uuid, 9::bigint, 9, 'not_applicable', 'ok'))
       as v(id, scope_type, scope_key, lab, prj, val, n, pub, lab_d)
 where c.id = '0192f2a0-0000-7000-8000-0000000f0301';

-- C15, C20 (LED-6): audience figures carry a value only when the source verdict for that audience is ok.
select throws_like($$ insert into ledger.audience_figures (audience, metric_definition_id, definition_version_id, source_metric_value_id, scope_type, scope_key,
                        period_type, period_start, period_end, as_of, component, state, value_int, n)
                      select 'public_live', metric_definition_id, definition_version_id, id, scope_type, scope_key, period_type, period_start, period_end, as_of,
                             component, 'live', value_int, n from ledger.metric_values where id = '0192f2a0-0000-7000-8000-0000000f0401' $$,
                   'LEDGER.DISCLOSURE_VIOLATION%', 'ledger.public_figures_never_below_min_n: a public figure below k carries no value');
select throws_like($$ insert into ledger.audience_figures (audience, metric_definition_id, definition_version_id, source_metric_value_id, scope_type, scope_key,
                        period_type, period_start, period_end, as_of, component, state, suppression_reason, value_int, n)
                      select 'public_live', metric_definition_id, definition_version_id, id, scope_type, scope_key, period_type, period_start, period_end, as_of,
                             component, 'suppressed', 'below_min_n', value_int, n from ledger.metric_values where id = '0192f2a0-0000-7000-8000-0000000f0401' $$,
                   '%ck_audience_figures__suppressed_has_no_value%', 'ledger.public_figures_never_below_min_n: a suppressed row stores no value or n');
insert into ledger.audience_figures (audience, metric_definition_id, definition_version_id, source_metric_value_id, scope_type, scope_key,
  period_type, period_start, period_end, as_of, component, state, suppression_reason)
select 'public_live', metric_definition_id, definition_version_id, id, scope_type, scope_key, period_type, period_start, period_end, as_of, component, 'suppressed', 'below_min_n'
  from ledger.metric_values where id = '0192f2a0-0000-7000-8000-0000000f0401';
select throws_like($$ insert into ledger.audience_figures (audience, metric_definition_id, definition_version_id, source_metric_value_id, scope_type, scope_key,
                        lab_org_id, project_id, period_type, period_start, period_end, as_of, component, state, value_int, n)
                      select 'lab_project', metric_definition_id, definition_version_id, id, scope_type, scope_key, lab_org_id, project_id, period_type, period_start,
                             period_end, as_of, component, 'live', value_int, n from ledger.metric_values where id = '0192f2a0-0000-7000-8000-0000000f0402' $$,
                   'LEDGER.DISCLOSURE_VIOLATION%', 'ledger.lab_figures_never_below_min_n: a lab figure below the lab k carries no value');
select throws_like(format($$ insert into ledger.audience_figures (audience, metric_definition_id, definition_version_id, source_metric_value_id, scope_type, scope_key,
                        lab_org_id, project_id, period_type, period_start, period_end, as_of, component, state, value_int, n)
                      select 'lab_project', metric_definition_id, definition_version_id, id, scope_type, scope_key, %L, project_id, period_type, period_start,
                             period_end, as_of, component, 'live', value_int, n from ledger.metric_values where id = '0192f2a0-0000-7000-8000-0000000f0403' $$, :'lab_b'),
                   'LEDGER.DISCLOSURE_VIOLATION%', 'ledger.lab_figures_never_below_min_n: a lab figure belongs to its own tenant only');
insert into ledger.audience_figures (audience, metric_definition_id, definition_version_id, source_metric_value_id, scope_type, scope_key, lab_org_id, project_id,
  period_type, period_start, period_end, as_of, component, state, value_int, n)
select 'lab_project', metric_definition_id, definition_version_id, id, scope_type, scope_key, lab_org_id, project_id, period_type, period_start, period_end,
       as_of, component, 'live', value_int, n from ledger.metric_values where id = '0192f2a0-0000-7000-8000-0000000f0403';
select tests.reset_actor();
select * from tests.assert_append_only('ledger.metric_computations');
select * from tests.assert_append_only('ledger.metric_values');
select * from tests.assert_cross_tenant_denied('ledger.audience_figures', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('ledger.metric_values', :'lab_a', :'lab_b');

-- LED-5: raw values are never readable by anon or lab roles.
select tests.act_as_anon();
select throws_ok($$ select * from ledger.metric_values $$, '42501', null, 'ledger.raw_values_not_readable_by_anon_or_lab: anon has no privilege on raw values');
select is(tests.visible_count('ledger.audience_figures'), 1, 'ledger.rls.audience_figures_public_reads_public_live');
select is((select value_int from ledger.audience_figures where audience = 'public_live'), null::bigint, 'ledger.public_figures_never_below_min_n: the public sees no suppressed value');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('ledger.metric_values'), 0, 'ledger.raw_values_not_readable_by_anon_or_lab: a lab admin reads no raw value');
select is(tests.visible_count('ledger.audience_figures', 'audience = ''lab_project'''), 1, 'ledger.rls.audience_figures_tenant_reads_own_project');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_security_reviewer'), :'lab_a');
select is(tests.visible_count('ledger.audience_figures', 'audience = ''lab_project'''), 0, 'ledger.rls.audience_figures_tenant_without_permission_denied');
select tests.act_as_staff(:'stf_data');
select is(tests.visible_count('ledger.metric_values'), 3, 'ledger.rls.metric_values_staff_with_grant_reads');
select tests.act_as_staff(:'stf_data_b');
select is(tests.visible_count('ledger.metric_values'), 1, 'ledger.rls.metric_values_staff_client_scoped');
select tests.act_as_staff(:'stf_support');
select is(tests.visible_count('ledger.metric_values'), 0, 'ledger.rls.metric_values_staff_without_grant_denied');
select tests.reset_actor();

-- LED-13: no per-person column reaches any ledger table or lab audience.
select is_empty($$ select c.relname || '.' || a.attname from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
                    where n.nspname = 'ledger' and c.relkind in ('r','v') and a.attnum > 0 and not a.attisdropped
                      and a.attname ~ '(practitioner|pseudonym|handle|email|_name$)' and a.attname <> 'auditor_name' $$,
                'ledger.lab_read_model_has_no_person_rows: no practitioner, pseudonym or name column in the ledger schema (C20, D-07)');

-- ---------------------------------------------------------------------------------------------------------
-- Freeze (LED-8, LED-9) and publication (LED-10, LED-11)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('ledger');
insert into ledger.quarter_freezes (id, quarter, period_start, period_end, settle_on, due_on)
values ('0192f2a0-0000-7000-8000-0000000f0501', '2026-Q4', '2026-10-01', '2026-12-31', '2027-01-15', '2027-01-29');
update ledger.quarter_freezes set status = 'computing', as_of = now(), method_version_id = '0192f2a0-0000-7000-8000-0000000f0001'
 where id = '0192f2a0-0000-7000-8000-0000000f0501';
update ledger.quarter_freezes set status = 'in_review', current_run_id = '0192f2a0-0000-7000-8000-0000000f0599' where id = '0192f2a0-0000-7000-8000-0000000f0501';
select throws_like($$ update ledger.quarter_freezes set status = 'frozen', snapshot_sha256 = repeat('5', 64), public_snapshot_sha256 = repeat('6', 64),
                        frozen_at = now(), frozen_by = gen_random_uuid(), decision_record_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-0000000f0501' $$,
                   '%ck_quarter_freezes__frozen%', 'ledger.freeze_requires_all_published_metrics: no freeze without the complete checklist');
update ledger.quarter_freezes set check_all_metrics_present = true, check_dq_blocking_passed = true, check_breaches_explained = true,
       check_definitions_noted = true where id = '0192f2a0-0000-7000-8000-0000000f0501';
select throws_like($$ update ledger.quarter_freezes set status = 'frozen', snapshot_sha256 = repeat('5', 64), public_snapshot_sha256 = repeat('6', 64),
                        frozen_at = now(), frozen_by = gen_random_uuid(), decision_record_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-0000000f0501' $$,
                   '%ck_quarter_freezes__frozen%', 'ledger.freeze_requires_shortfall_note_for_missed_target: no freeze while shortfall notes are missing');
insert into ledger.freeze_signoffs (quarter_freeze_id, computation_run_id, signoff_role, user_id, decision)
values ('0192f2a0-0000-7000-8000-0000000f0501', '0192f2a0-0000-7000-8000-0000000f0599', 'data', '0192f2a0-0000-7000-8000-0000000f0a01', 'approved');
select throws_like($$ insert into ledger.freeze_signoffs (quarter_freeze_id, computation_run_id, signoff_role, user_id, decision)
                      values ('0192f2a0-0000-7000-8000-0000000f0501', '0192f2a0-0000-7000-8000-0000000f0599', 'legal', '0192f2a0-0000-7000-8000-0000000f0a01', 'approved') $$,
                   '%uq_freeze_signoffs__user_per_run%', 'ledger.freeze_requires_three_distinct_signers: one person cannot approve twice for a run');
select throws_like($$ insert into ledger.freeze_signoffs (quarter_freeze_id, computation_run_id, signoff_role, user_id, decision)
                      values ('0192f2a0-0000-7000-8000-0000000f0501', '0192f2a0-0000-7000-8000-0000000f0599', 'legal', gen_random_uuid(), 'rejected') $$,
                   '%ck_freeze_signoffs__comment%', 'ledger.freeze_requires_three_distinct_signers: a rejection says why');
insert into ledger.shortfall_notes (id, quarter_freeze_id, metric_definition_id, body_md, what_changes, author_id)
values ('0192f2a0-0000-7000-8000-0000000f0601', '0192f2a0-0000-7000-8000-0000000f0501', '0192f2a0-0000-7000-8000-0000000f0101',
        'On-time payment was {{figure:LG-ONTIME}}.', 'We moved the cutoff.', '0192f2a0-0000-7000-8000-0000000f0a02');
select throws_like($$ update ledger.shortfall_notes set status = 'approved', approved_by = author_id, approved_at = now() where id = '0192f2a0-0000-7000-8000-0000000f0601' $$,
                   '%ck_shortfall_notes__approver%', 'ledger.freeze_requires_shortfall_note_for_missed_target: the approver is not the author');
update ledger.shortfall_notes set status = 'approved', approved_by = gen_random_uuid(), approved_at = now() where id = '0192f2a0-0000-7000-8000-0000000f0601';
update ledger.quarter_freezes set check_shortfalls_written = true, status = 'frozen', snapshot_sha256 = repeat('5', 64), public_snapshot_sha256 = repeat('6', 64),
       frozen_at = now(), frozen_by = gen_random_uuid(), decision_record_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-0000000f0501';
select throws_like($$ update ledger.quarter_freezes set snapshot_sha256 = repeat('7', 64) where id = '0192f2a0-0000-7000-8000-0000000f0501' $$,
                   'LEDGER.FREEZE_IMMUTABLE%', 'ledger.freeze_replay_matches_hash: a frozen quarter''s hashes never change');
select throws_like($$ update ledger.shortfall_notes set body_md = 'Rewritten after freeze' where id = '0192f2a0-0000-7000-8000-0000000f0601' $$,
                   'LEDGER.FREEZE_IMMUTABLE%', 'ledger.freeze_requires_shortfall_note_for_missed_target: notes of a frozen quarter never change');

-- Publication: published figures come from freeze computations and respect public disclosure.
insert into ledger.metric_computations (id, run_id, definition_version_id, kind, quarter_freeze_id, period_type, period_start, period_end, as_of, query_sha256,
  code_release, source_row_count, input_digest_sha256, status, started_at, finished_at)
values ('0192f2a0-0000-7000-8000-0000000f0302', '0192f2a0-0000-7000-8000-0000000f0599', '0192f2a0-0000-7000-8000-0000000f0201', 'freeze',
        '0192f2a0-0000-7000-8000-0000000f0501', 'quarter', '2026-10-01', '2026-12-31', '2027-01-16', repeat('2', 64), 'abc', 100, repeat('4', 64),
        'succeeded', now(), now());
insert into ledger.metric_values (id, computation_id, metric_definition_id, definition_version_id, scope_type, scope_key, period_type, period_start, period_end,
  as_of, component, value_kind, value_int, n, distinct_contributors, public_disclosure, lab_disclosure)
values ('0192f2a0-0000-7000-8000-0000000f0404', '0192f2a0-0000-7000-8000-0000000f0302', '0192f2a0-0000-7000-8000-0000000f0101', '0192f2a0-0000-7000-8000-0000000f0201',
        'network', 'all', 'quarter', '2026-10-01', '2026-12-31', '2027-01-16', 'value', 'count', 45, 45, 45, 'ok', 'not_applicable'),
       ('0192f2a0-0000-7000-8000-0000000f0405', '0192f2a0-0000-7000-8000-0000000f0302', '0192f2a0-0000-7000-8000-0000000f0101', '0192f2a0-0000-7000-8000-0000000f0201',
        'field', 'fld_small', 'quarter', '2026-10-01', '2026-12-31', '2027-01-16', 'value', 'count', 4, 4, 4, 'below_min_n', 'not_applicable');
insert into ledger.publications (id, quarter_freeze_id, quarter, method_version_id)
values ('0192f2a0-0000-7000-8000-0000000f0701', '0192f2a0-0000-7000-8000-0000000f0501', '2026-Q4', '0192f2a0-0000-7000-8000-0000000f0001');
select throws_like($$ insert into ledger.published_figures (publication_id, revision_no, metric_definition_id, definition_version_id, metric_value_id, scope_type, scope_key,
                        period_type, period_start, period_end, as_of, component, state, value_int, n)
                      select '0192f2a0-0000-7000-8000-0000000f0701', 1, metric_definition_id, definition_version_id, id, scope_type, scope_key, period_type, period_start,
                             period_end, as_of, component, 'published', value_int, n from ledger.metric_values where id = '0192f2a0-0000-7000-8000-0000000f0405' $$,
                   'LEDGER.DISCLOSURE_VIOLATION%', 'ledger.public_figures_never_below_min_n: a published cell below k carries no value');
select throws_like($$ insert into ledger.published_figures (publication_id, revision_no, metric_definition_id, definition_version_id, metric_value_id, scope_type, scope_key,
                        period_type, period_start, period_end, as_of, component, state, value_int, n)
                      select '0192f2a0-0000-7000-8000-0000000f0701', 1, metric_definition_id, definition_version_id, id, scope_type, scope_key, period_type, period_start,
                             period_end, as_of, component, 'published', value_int, n from ledger.metric_values where id = '0192f2a0-0000-7000-8000-0000000f0403' $$,
                   'LEDGER.NOT_PUBLISHABLE%', 'ledger.publication_matches_snapshot_hash: published figures come only from freeze or restatement computations');
insert into ledger.published_figures (id, publication_id, revision_no, metric_definition_id, definition_version_id, metric_value_id, scope_type, scope_key,
  period_type, period_start, period_end, as_of, component, state, suppression_reason, value_int, n)
select v.pid, '0192f2a0-0000-7000-8000-0000000f0701', 1, m.metric_definition_id, m.definition_version_id, m.id, m.scope_type, m.scope_key, m.period_type,
       m.period_start, m.period_end, m.as_of, m.component, v.state, v.reason, v.val, v.n
  from ledger.metric_values m
  join (values ('0192f2a0-0000-7000-8000-0000000f0404'::uuid, '0192f2a0-0000-7000-8000-0000000f0801'::uuid, 'published', null, 45::bigint, 45),
               ('0192f2a0-0000-7000-8000-0000000f0405'::uuid, '0192f2a0-0000-7000-8000-0000000f0802'::uuid, 'suppressed', 'below_min_n', null::bigint, null::int))
       as v(mid, pid, state, reason, val, n) on v.mid = m.id;
insert into ledger.publication_artifacts (publication_id, revision_no, kind, file_id, sha256)
values ('0192f2a0-0000-7000-8000-0000000f0701', 1, 'csv', :'csv_file', repeat('8', 64));
insert into ledger.publication_artifacts (publication_id, revision_no, kind, file_id, sha256, signing_key_ref)
values ('0192f2a0-0000-7000-8000-0000000f0701', 1, 'signature', :'csv_file', repeat('8', 64), 'art-2026-10-cnledgertest');
select throws_like($$ insert into ledger.publication_artifacts (publication_id, revision_no, kind, file_id, sha256)
                      values ('0192f2a0-0000-7000-8000-0000000f0701', 1, 'signature', gen_random_uuid(), repeat('8', 64)) $$,
                   '%', 'ledger.publication_matches_snapshot_hash: a signature artefact names its key and a registered file');
update ledger.publications set status = 'ready' where id = '0192f2a0-0000-7000-8000-0000000f0701';
update ledger.publications set status = 'published', published_at = now(), published_by = gen_random_uuid(), decision_record_id = gen_random_uuid()
 where id = '0192f2a0-0000-7000-8000-0000000f0701';
select throws_like($$ update ledger.publications set status = 'ready' where id = '0192f2a0-0000-7000-8000-0000000f0701' $$,
                   'LEDGER.PUBLICATION_IMMUTABLE%', 'ledger.restatement_never_edits_published_row: a published report is never withdrawn');
select tests.reset_actor();
select * from tests.assert_append_only('ledger.published_figures');
select * from tests.assert_append_only('ledger.publication_artifacts');
select * from tests.assert_append_only('ledger.freeze_signoffs');

-- Restatement: a new published row supersedes, the old one stays (LED-10).
select tests.act_as_writer('ledger');
insert into ledger.restatements (id, metric_definition_id, quarter_freeze_id, publication_id, cause, reason_public, old_published_figure_ids, proposed_by)
values ('0192f2a0-0000-7000-8000-0000000f0901', '0192f2a0-0000-7000-8000-0000000f0101', '0192f2a0-0000-7000-8000-0000000f0501',
        '0192f2a0-0000-7000-8000-0000000f0701', 'late_records', 'Late pay lines were added.', array['0192f2a0-0000-7000-8000-0000000f0801'::uuid],
        '0192f2a0-0000-7000-8000-0000000f0a01');
select throws_like($$ update ledger.restatements set status = 'approved', decided_by = proposed_by, decided_at = now(), decision_record_id = gen_random_uuid(),
                        recomputation_id = '0192f2a0-0000-7000-8000-0000000f0302' where id = '0192f2a0-0000-7000-8000-0000000f0901' $$,
                   '%ck_restatements__decider%', 'ledger.restatement_never_edits_published_row: the decider differs from the proposer');
insert into ledger.published_figures (publication_id, revision_no, metric_definition_id, definition_version_id, metric_value_id, scope_type, scope_key,
  period_type, period_start, period_end, as_of, component, state, value_int, n, supersedes_id, restatement_id)
select publication_id, 2, metric_definition_id, definition_version_id, metric_value_id, scope_type, scope_key, period_type, period_start, period_end, as_of,
       component, 'restated', 46, 46, id, '0192f2a0-0000-7000-8000-0000000f0901'
  from ledger.published_figures where id = '0192f2a0-0000-7000-8000-0000000f0801';
select throws_like($$ update ledger.published_figures set value_int = 46 where id = '0192f2a0-0000-7000-8000-0000000f0801' $$,
                   '%', 'ledger.restatement_never_edits_published_row: the original published row is never edited');
select tests.reset_actor();
select is((select count(*)::int from ledger.published_figures where metric_value_id = '0192f2a0-0000-7000-8000-0000000f0404'), 2,
          'ledger.restatement_never_edits_published_row: the restated row sits beside the original');

-- Public and tenant reads.
select tests.act_as_anon();
select is(tests.visible_count('ledger.published_figures'), 3, 'ledger.rls.published_figures_public_reads_published');
select is(tests.visible_count('ledger.shortfall_notes'), 1, 'ledger.rls.shortfall_notes_public_after_publication');
select is(tests.visible_count('ledger.metric_definitions'), 1, 'ledger.rls.metric_definitions_public_reads_published');
select is(tests.visible_count('ledger.metric_definition_versions'), 1, 'ledger.rls.metric_definition_versions_public_reads_active');
select throws_ok($$ select * from ledger.quarter_freezes $$, '42501', null, 'ledger.rls.quarter_freezes_anon_denied');
select tests.act_as_staff(:'stf_data');
select is(tests.visible_count('ledger.quarter_freezes') + tests.visible_count('ledger.freeze_signoffs'), 2, 'ledger.rls.freeze_staff_with_grant_reads');
select tests.act_as_staff(:'stf_support');
select is(tests.visible_count('ledger.quarter_freezes'), 0, 'ledger.rls.quarter_freezes_staff_without_grant_denied');
select tests.reset_actor();

-- Project exports (tenant, signed, append-only; SOW retention).
select tests.act_as_writer('ledger');
insert into ledger.project_ledger_exports (lab_org_id, project_id, period_type, period_start, period_end, format, file_id, sha256, signature, signing_key_ref, requested_by)
values (:'lab_a', :prj, 'project_to_date', '2026-10-01', '2026-12-31', 'pdf', :'export_file', repeat('9', 64), repeat('A', 88), 'art-2026-10-cnledgertest', gen_random_uuid());
select tests.reset_actor();
select * from tests.assert_append_only('ledger.project_ledger_exports');
select * from tests.assert_cross_tenant_denied('ledger.project_ledger_exports', :'lab_a', :'lab_b');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is(tests.visible_count('ledger.project_ledger_exports'), 1, 'ledger.rls.project_ledger_exports_tenant_reads');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is(tests.visible_count('ledger.project_ledger_exports'), 0, 'ledger.rls.project_ledger_exports_without_export_permission_denied');
select tests.act_as_retention();
select lives_ok($$ delete from ledger.metric_values where id = '0192f2a0-0000-7000-8000-0000000f0402' $$,
                'ledger.rls.live_values_retention_deletable (ledger.live_value_retention_days)');
select is((select count(*)::int from ledger.metric_values), 2, 'ledger.rls.retention_never_sees_freeze_values');
select tests.reset_actor();
select is((select count(*)::int from ledger.metric_values where computation_id = '0192f2a0-0000-7000-8000-0000000f0302'), 2,
          'ledger.rls.freeze_values_survive_retention');

select * from finish();
rollback;
