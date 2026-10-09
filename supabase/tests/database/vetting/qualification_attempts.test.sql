-- vetting.qualification_attempts (12 §2.2, §3.3): vetting.rule_lock_attempt_pinned_version (VET-6),
-- vetting.one_open_attempt (VET-10), expired and withdrawn attempts never count, the §3.3 transitions, reads by
-- owner, assigned grader and field-scoped staff.
begin;
\ir _fixtures.psql
select plan(15);

select gen_random_uuid() as field \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner('referee') as referee \gset
select tests.make_staff(array['vetting_reviewer'], null, array[:'field']::uuid[]) as rev \gset
select tests.make_staff(array['vetting_reviewer'], null, array[gen_random_uuid()]) as rev_other \gset
select tests.make_tenant('A') as lab_a \gset
select tests.vetting_qualification(:'field') as qav \gset
select qualification_id as qal from vetting.qualification_versions where id = :'qav' \gset
select tests.vetting_qualification_draft(:'field') as qav_draft \gset

insert into vetting.qualification_attempts (practitioner_id, qualification_version_id, qualification_id, attempt_no, resume_by)
values (:'prc', :'qav', :'qal', 1, now() + interval '7 days') returning id as qat \gset
select throws_like(format($$ insert into vetting.qualification_attempts (practitioner_id, qualification_version_id, qualification_id, attempt_no, resume_by)
                             values (%L, %L, %L, 2, now() + interval '7 days') $$, :'prc', :'qav', :'qal'),
                   '%uq_qualification_attempts__open%', 'vetting.one_open_attempt');
select throws_like(format($$ insert into vetting.qualification_attempts (practitioner_id, qualification_version_id, qualification_id, attempt_no, resume_by)
                             select %L, id, qualification_id, 1, now() + interval '7 days' from vetting.qualification_versions where id = %L $$, :'prc', :'qav_draft'),
                   '%VETTING.QUALIFICATION_NOT_PUBLISHED%', 'vetting.rule_lock_attempt_pinned_version (pins a published version)');
select throws_like(format($$ update vetting.qualification_attempts set qualification_version_id = %L where id = %L $$, :'qav_draft', :'qat'),
                   '%VETTING.ATTEMPT_VERSION_PINNED%', 'vetting.rule_lock_attempt_pinned_version');
-- A new version published mid-attempt does not move the pin.
select qualification_id as qal2 from vetting.qualification_versions where id = :'qav_draft' \gset
update vetting.qualification_versions set status = 'superseded' where id = :'qav';
select is((select qualification_version_id from vetting.qualification_attempts where id = :'qat'), :'qav'::uuid,
          'vetting.rule_lock_attempt_pinned_version (superseded version stays pinned)');
select throws_like(format($$ update vetting.qualification_attempts set status = 'expired' where id = %L $$, :'qat'),
                   '%ck_qualification_attempts__not_counted%', 'vetting.qualification_attempts_expired_never_counts');
select throws_like(format($$ update vetting.qualification_attempts set status = 'submitted' where id = %L $$, :'qat'),
                   '%ck_qualification_attempts__submitted%', 'vetting.qualification_attempts_submit_needs_attestation');
select throws_like(format($$ update vetting.qualification_attempts set status = 'result_issued' where id = %L $$, :'qat'),
                   '%VETTING.INVALID_STATE%', 'vetting.qualification_attempts_transitions');
update vetting.qualification_attempts set grader_id = :'referee' where id = :'qat';

select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('vetting.qualification_attempts'), 1, 'vetting.rls.qualification_attempts_owner_reads');
select tests.act_as_practitioner(:'referee');
select is(tests.visible_count('vetting.qualification_attempts'), 1, 'vetting.rls.qualification_attempts_grader_reads');
select tests.act_as_staff(:'rev');
select is(tests.visible_count('vetting.qualification_attempts'), 1, 'vetting.rls.qualification_attempts_staff_in_field_reads');
select tests.act_as_staff(:'rev_other');
select is(tests.visible_count('vetting.qualification_attempts'), 0, 'vetting.rls.qualification_attempts_staff_out_of_field_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('vetting.qualification_attempts'), 0, 'vetting.rls.qualification_attempts_lab_denied');
select tests.act_as_anon();
select throws_like($$ select count(*) from vetting.qualification_attempts $$, '%permission denied%', 'vetting.rls.qualification_attempts_anon_denied');
select tests.act_as_writer('vetting');
select lives_ok(format($$ update vetting.qualification_attempts set status = 'withdrawn', counts_toward_limit = false where id = %L $$, :'qat'),
                'vetting.qualification_attempts_withdraw_not_counted');
select tests.reset_actor();
select throws_like(format($$ delete from vetting.qualification_attempts where id = %L $$, :'qat'), '%VETTING.INVALID_STATE%', 'vetting.qualification_attempts_never_deleted');

select * from finish();
rollback;
