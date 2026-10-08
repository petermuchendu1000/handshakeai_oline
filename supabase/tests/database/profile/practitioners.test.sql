-- profile.practitioners (11 §2.2, §6.2; 35 R-014, R-069): owner, staff with profiles:read_masked, owner edits
-- by column grant, writer and system; the practitioner_id claim is validated against user_id (00 §5.3).
begin;
select plan(15);

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_staff(array['vetting_reviewer']) as stf_vet \gset
select tests.make_staff(array['support_agent']) as stf_support \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from profile.practitioners), 1, 'profile.rls.practitioners_owner_reads_own');
select is((select id from profile.practitioners), :'prc_1'::uuid, 'profile.rls.practitioners_owner_row');
update profile.practitioners set professional_name = 'CANARY-NAME-EDIT', declares_no_linkedin = true where id = :'prc_1';
select is((select professional_name from profile.practitioners where id = :'prc_1'), 'CANARY-NAME-EDIT', 'profile.rls.practitioners_owner_updates_own_fields');
select throws_ok($$ update profile.practitioners set status = 'closed' $$, '42501', null, 'profile.rls.practitioners_owner_cannot_set_status');
select throws_ok($$ update profile.practitioners set handle = 'canary-handle' $$, '42501', null, 'profile.rls.practitioners_handle_only_through_command');

-- A practitioner_id claim that does not belong to the user is rejected (00 §5.3).
select tests.set_claims(app.claims() || jsonb_build_object('practitioner_id', :'prc_2'));
select is((select count(*)::int from profile.practitioners), 0, 'profile.rls.practitioners_forged_claim_reads_nothing');

select tests.act_as_practitioner(:'prc_2');
select is((select count(*)::int from profile.practitioners where id = :'prc_1'), 0, 'profile.rls.practitioners_other_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from profile.practitioners), 0, 'profile.rls.practitioners_lab_denied');
select tests.act_as_staff(:'stf_vet');
select ok((select count(*)::int from profile.practitioners) >= 2, 'profile.rls.practitioners_staff_with_grant_reads');
select tests.act_as_staff(:'stf_support');
select ok((select count(*)::int from profile.practitioners) >= 2, 'profile.rls.practitioners_support_reads_masked');
select tests.act_as_staff(:'stf_qa');
select is((select count(*)::int from profile.practitioners), 0, 'profile.rls.practitioners_staff_without_grant_denied');
select tests.act_as_anon();
select throws_ok($$ select * from profile.practitioners $$, '42501', null, 'profile.rls.practitioners_anon_denied');

select tests.reset_actor();
select tests.act_as_writer('profile');
select throws_ok($$ update profile.practitioners set handle = 'Not-Valid' $$, '23514', null, 'profile.practitioners.handle_format (35 R-014)');
select throws_ok(format($$ insert into profile.practitioners (user_id) values (%L) $$, tests.practitioner_user(:'prc_1')),
                 '23505', null, 'profile.practitioners.one_per_user');
select tests.act_as_system();
select ok((select count(*)::int from profile.practitioners) >= 2, 'profile.rls.practitioners_system_reads');

select * from finish();
rollback;
