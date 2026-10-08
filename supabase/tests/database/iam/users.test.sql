-- iam.users (10 §2.2, §6.2): owner, staff (accounts:read_masked), owner preference updates by column grant,
-- writer and system; status derived by trigger.
begin;
select plan(14);

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as usr_1 \gset
select tests.practitioner_user(:'prc_2') as usr_2 \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_staff(array['support_agent']) as stf_support \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from iam.users), 1, 'iam.rls.users_owner_reads_own');
select is((select count(*)::int from iam.users where id = :'usr_2'), 0, 'iam.rls.users_other_user_denied');
select is((select count(*)::int from iam.users where id = :'usr_1'), 1, 'iam.rls.users_owner_row_is_own');
-- Preferences only, through the column grant (10 §6.2 users__update__owner_prefs).
update iam.users set locale = 'en-GB', time_zone = 'Europe/London' where id = :'usr_1';
select is((select locale from iam.users where id = :'usr_1'), 'en-GB', 'iam.rls.users_owner_updates_prefs');
select throws_ok($$ update iam.users set status = 'deleted' $$, '42501', null, 'iam.rls.users_owner_cannot_set_status');
select is((select count(*)::int from iam.users where id = :'usr_2' and locale = 'en'), 0, 'iam.rls.users_owner_cannot_see_others');

select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from iam.users), 1, 'iam.rls.users_lab_member_reads_only_self');

select tests.act_as_staff(:'stf_support');
select ok((select count(*)::int from iam.users) >= 12, 'iam.rls.users_staff_with_grant_reads');
select tests.act_as_staff(:'stf_qa');
select is((select count(*)::int from iam.users where id <> :'stf_qa'), 0, 'iam.rls.users_staff_without_grant_denied');

select tests.act_as_anon();
select throws_ok($$ select * from iam.users $$, '42501', null, 'iam.rls.users_anon_denied');

select tests.act_as_system();
select ok((select count(*)::int from iam.users) >= 12, 'iam.rls.users_system_reads_all');

-- Status is derived from its inputs (users__derive_status).
select tests.reset_actor();
select tests.act_as_writer('iam');
update iam.users set access_limited_at = now(), status = 'active' where id = :'usr_2';
select is((select status from iam.users where id = :'usr_2'), 'limited', 'iam.users.status_derived_limited');
update iam.users set deleted_at = now() where id = :'usr_2';
select is((select status from iam.users where id = :'usr_2'), 'deleted', 'iam.users.status_derived_deleted');
select throws_ok($$ delete from iam.users $$, '42501', null, 'iam.rls.users_writer_cannot_delete');

select * from finish();
rollback;
