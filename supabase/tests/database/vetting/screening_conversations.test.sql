-- vetting.screening_conversations (12 §2.2, §3.6, v1): C15
--   vetting.c15_recording_deleted_on_schedule (every recording carries its deletion date; app_retention clears it only
--   on or after that date; the job and receipt are app-level), vetting.c15_screening_not_lab_visible (VET-14),
--   recording id never readable through the request role, reads by owner and screening:read staff.
begin;
\ir _fixtures.psql
select plan(14);

select gen_random_uuid() as field \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as other_prc \gset
select tests.make_staff(array['vetting_reviewer']) as rev \gset
select tests.make_staff(array['qa_lead']) as qa \gset
select tests.make_tenant('A') as lab_a \gset
select tests.vetting_graded_attempt(:'prc', tests.vetting_qualification(:'field')) as qat \gset
select tests.make_file('practitioner', null, :'prc') as rec_file \gset

select throws_like(format($$ insert into vetting.screening_conversations (attempt_id, format, status, question_set_version, recording_file_id)
                             values (%L, 'live_person', 'completed', 1, %L) $$, :'qat', :'rec_file'),
                   '%ck_screening_conversations__recording_delete_on%', 'vetting.c15_recording_deleted_on_schedule (recording needs a deletion date)');
insert into vetting.screening_conversations (attempt_id, format, status, question_set_version, recording_file_id, recording_delete_on)
values (:'qat', 'live_person', 'completed', 1, :'rec_file', current_date + 30) returning id as scn \gset
select throws_like(format($$ insert into vetting.screening_conversations (attempt_id, format, status, question_set_version) values (%L, 'written', 'booked', 1) $$,
                          tests.vetting_graded_attempt(:'other_prc', tests.vetting_qualification(:'field'))),
                   '%ck_screening_conversations__live_person%', 'vetting.screening_conversations_booking_is_live_person');

-- Retention clears the recording only once the date has come.
select tests.act_as_retention();
update vetting.screening_conversations set recording_file_id = null, recording_deleted_at = now() where id = :'scn';
select tests.reset_actor();
select isnt((select recording_file_id from vetting.screening_conversations where id = :'scn'), null, 'vetting.c15_recording_deleted_on_schedule (not before the date)');
update vetting.screening_conversations set recording_delete_on = current_date where id = :'scn';
select tests.act_as_retention();
update vetting.screening_conversations set recording_file_id = null, recording_deleted_at = now() where id = :'scn';
select tests.reset_actor();
select is((select recording_file_id from vetting.screening_conversations where id = :'scn'), null, 'vetting.c15_recording_deleted_on_schedule');

update vetting.screening_conversations set recording_file_id = :'rec_file', recording_deleted_at = null, recording_delete_on = current_date + 30 where id = :'scn';
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('vetting.screening_conversations'), 1, 'vetting.rls.screening_conversations_owner_reads');
select throws_like($$ select recording_file_id from vetting.screening_conversations $$, '%permission denied%',
                   'vetting.rls.screening_conversations_recording_never_readable_by_request_role');
select tests.act_as_practitioner(:'other_prc');
select is(tests.visible_count('vetting.screening_conversations'), 0, 'vetting.rls.screening_conversations_other_practitioner_denied');
select tests.act_as_staff(:'rev');
select is(tests.visible_count('vetting.screening_conversations'), 1, 'vetting.rls.screening_conversations_staff_screening_read');
select tests.act_as_staff(:'qa');
select is(tests.visible_count('vetting.screening_conversations'), 0, 'vetting.rls.screening_conversations_staff_without_screening_read_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('vetting.screening_conversations'), 0, 'vetting.c15_screening_not_lab_visible');
select tests.act_as_anon();
select throws_like($$ select count(*) from vetting.screening_conversations $$, '%permission denied%', 'vetting.rls.screening_conversations_anon_denied');
select tests.reset_actor();
-- No lab-facing policy and no lab permission exists on any vetting table (12 §6.1, L-09).
select is_empty($$ select tablename || ' ' || policyname from pg_policies where schemaname = 'vetting'
                    and (qual ~ 'has_lab_permission' or coalesce(with_check, '') ~ 'has_lab_permission') $$,
                'vetting.c15_screening_not_lab_visible (no lab policy in vetting)');
select is_empty($$ select p.code from iam.permissions p where p.owner_module = 'vetting' and p.actor_kind <> 'staff' $$,
                'vetting.c15_screening_not_lab_visible (no lab permission on vetting data)');
select is_empty($$ select c.oid::regclass::text from pg_class c where c.relnamespace = 'vetting'::regnamespace and c.relkind in ('r','v')
                     and c.relname ~ '(export|gold|training)' $$, 'vetting.c15_answers_not_training_data (no export path in vetting)');

select * from finish();
rollback;
