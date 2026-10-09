-- labs.standard_releases (13 §2.2, §3.10, §4.6, §4.7): C3 Rule Lock
--   labs.c3_release_rejects_grace_below_minimum (L2, database last line), labs.c3_urgent_release_requires_three_people,
--   labs.c1_retraining_release_requires_published_module (L5), labs.c3_release_not_withdrawable_after_effect (L6),
--   status-only updates, practitioner and tenant reads, cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(22);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select (:'w'::jsonb ->> 'project') as prj \gset
select tests.make_practitioner() as prc \gset

-- A fresh draft version on a fresh Standard for each release attempt.
create function pg_temp.new_version() returns uuid language plpgsql as $$
declare v_stn uuid := tests.labs_standard((select lab_org_id from labs.projects where id = current_setting('t.prj')::uuid), current_setting('t.prj')::uuid);
begin
  return tests.labs_standard_version((select lab_org_id from labs.standards where id = v_stn), v_stn);
end $$;
select set_config('t.prj', :'prj', true);
create function pg_temp.release_sql(p_version uuid, p_change_type text, p_effective interval, p_min_days int,
                                    p_publisher uuid, p_second uuid, p_legal uuid, p_retraining boolean default false,
                                    p_module uuid default null) returns text language sql as $$
  select format($q$ insert into labs.standard_releases (lab_org_id, standard_id, standard_version_id, change_type, reason_for_practitioners,
                      published_at, effective_at, grace_ends_at, min_grace_parameter_key, min_grace_days_applied, published_by_user_id,
                      second_approver_user_id, legal_approver_user_id, decision_record_id, requires_retraining, refresher_training_module_id)
                    select v.lab_org_id, v.standard_id, v.id, %L, 'The threshold for clause 1 moves from 3 to 4.', now(), now() + %L::interval,
                           now() + %L::interval + interval '7 days', 'C3.min_grace_days.' || %L, %s, %L, %L, %L, gen_random_uuid(), %L, %L
                      from labs.standard_versions v where v.id = %L $q$,
                p_change_type, p_effective, p_effective, p_change_type, p_min_days, p_publisher, p_second, p_legal, p_retraining, p_module, p_version);
$$;
select gen_random_uuid() as u1, gen_random_uuid() as u2, gen_random_uuid() as u3 \gset

-- L2: effective_at is at least min_grace_days_applied days after publication.
select throws_like(pg_temp.release_sql(pg_temp.new_version(), 'threshold_change', '1 day', 7, :'u1', :'u2', null),
                   '%ck_standard_releases__grace_minimum%', 'labs.c3_release_rejects_grace_below_minimum');
select lives_ok(pg_temp.release_sql(pg_temp.new_version(), 'threshold_change', '8 days', 7, :'u1', :'u2', null),
                'labs.c3_release_rejects_grace_below_minimum (minimum grace accepted)');
select throws_like(pg_temp.release_sql(pg_temp.new_version(), 'clarification', '-1 day', 0, :'u1', :'u2', null),
                   '%ck_standard_releases__%', 'labs.standard_releases_effective_after_publication');

-- Two people (one for initial); safety_urgent needs a third, Legal, distinct from both.
select throws_like(pg_temp.release_sql(pg_temp.new_version(), 'clarification', '5 days', 3, :'u1', :'u1', null),
                   '%ck_standard_releases__two_person%', 'labs.standard_releases_two_person (same person)');
select throws_like(pg_temp.release_sql(pg_temp.new_version(), 'clarification', '5 days', 3, :'u1', null, null),
                   '%ck_standard_releases__two_person%', 'labs.standard_releases_two_person (missing second approver)');
select lives_ok(pg_temp.release_sql(pg_temp.new_version(), 'initial', '0 days', 0, :'u1', null, null),
                'labs.standard_releases_initial_needs_one_person');
select throws_like(pg_temp.release_sql(pg_temp.new_version(), 'safety_urgent', '0 days', 0, :'u1', :'u2', null),
                   '%ck_standard_releases__legal%', 'labs.c3_urgent_release_requires_three_people (no Legal)');
select throws_like(pg_temp.release_sql(pg_temp.new_version(), 'safety_urgent', '0 days', 0, :'u1', :'u2', :'u2'),
                   '%ck_standard_releases__legal%', 'labs.c3_urgent_release_requires_three_people (Legal is the second approver)');
select lives_ok(pg_temp.release_sql(pg_temp.new_version(), 'safety_urgent', '0 days', 0, :'u1', :'u2', :'u3'),
                'labs.c3_urgent_release_requires_three_people (three people)');

-- L5 (C1): retraining needs a published refresher teaching the new version.
select pg_temp.new_version() as vr \gset
insert into labs.training_modules (lab_org_id, standard_version_id, kind, version_no, title, lessons, knowledge_check, estimate_min_seconds,
                                   estimate_max_seconds, cap_seconds)
values (:'lab_a', :'vr', 'refresher', 1, 'What changed', '[]', '[]', 600, 900, 1200) returning id as trm \gset
select throws_like(pg_temp.release_sql(:'vr', 'threshold_change', '8 days', 7, :'u1', :'u2', null, true, :'trm'),
                   '%LABS.RETRAINING_MODULE_MISSING%', 'labs.c1_retraining_release_requires_published_module (draft module)');
select throws_like(pg_temp.release_sql(:'vr', 'threshold_change', '8 days', 7, :'u1', :'u2', null, true, null),
                   '%LABS.RETRAINING_MODULE_MISSING%', 'labs.c1_retraining_release_requires_published_module (no module)');
update labs.training_modules set status = 'published', content_sha256 = repeat('d', 64), published_at = now(), published_by = gen_random_uuid()
 where id = :'trm';
select lives_ok(pg_temp.release_sql(:'vr', 'threshold_change', '8 days', 7, :'u1', :'u2', null, true, :'trm'),
                'labs.c1_retraining_release_requires_published_module');

-- L6: withdrawable only before effect; effective and withdrawn are terminal; only status and withdrawal facts change.
select tests.labs_submit_version((:'w'::jsonb ->> 'version')::uuid);
select tests.labs_schedule_version(:'lab_a', (:'w'::jsonb ->> 'version')::uuid, now() - interval '1 hour') as rel_past \gset
select throws_like(format($$ update labs.standard_releases set status = 'withdrawn', withdrawn_at = now(), withdrawal_reason = 'Wrong.',
                                 withdrawal_decision_record_id = gen_random_uuid() where id = %L $$, :'rel_past'),
                   '%LABS.RELEASE_ALREADY_EFFECTIVE%', 'labs.c3_release_not_withdrawable_after_effect');
select pg_temp.new_version() as vf \gset
select tests.labs_submit_version(:'vf');
select tests.labs_schedule_version(:'lab_a', :'vf', now() + interval '5 days') as rel_future \gset
select lives_ok(format($$ update labs.standard_releases set status = 'withdrawn', withdrawn_at = now(), withdrawal_reason = 'Found wrong before effect.',
                              withdrawal_decision_record_id = gen_random_uuid() where id = %L $$, :'rel_future'),
                'labs.c3_release_withdrawable_before_effect');
select throws_like(format($$ update labs.standard_releases set status = 'published' where id = %L $$, :'rel_future'),
                   '%LABS.RELEASE_TRANSITION_INVALID%', 'labs.standard_releases_withdrawn_is_terminal');
select throws_like(format($$ update labs.standard_releases set reason_for_practitioners = 'Edited later.' where id = %L $$, :'rel_past'),
                   '%LABS.RELEASE_IMMUTABLE%', 'labs.standard_releases_status_only');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select ok(tests.visible_count('labs.standard_releases') >= 5, 'labs.rls.standard_releases_tenant_metadata_reads');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('labs.standard_releases'), 0, 'labs.rls.standard_releases_practitioner_not_engaged_denied');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('labs.standard_releases', :'lab_a', :'lab_b');

select * from finish();
rollback;
