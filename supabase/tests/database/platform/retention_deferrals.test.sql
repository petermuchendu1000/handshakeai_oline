-- platform.retention_deferrals (26 §2.2, 35 R-122): append-only; staff retention:read.
begin;
select plan(8);

select tests.make_practitioner() as prc_1 \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset
select tests.act_as_writer('platform');
insert into platform.legal_holds (scope_type, scope_id, reason_code, reference, status, placed_by_staff_member_id, placed_at)
values ('practitioner', :'prc_1', 'open_case', 'CASE-1', 'active', gen_random_uuid(), now()) returning id as hold \gset
select tests.reset_actor();
select tests.act_as_writer('profile');
select platform.defer_erasure(:'hold', 'account_deletion', 'cv_document', 'profile', 'profile.retention_erase', array[gen_random_uuid()], null, :'prc_1') as dfr \gset
select throws_like(format($$ select platform.defer_erasure(%L, 'account_deletion', 'cv_document', 'pay', 'pay.erase', array[gen_random_uuid()]) $$, :'hold'),
                   '%PLATFORM.FORBIDDEN%', 'platform.retention_deferrals.module_defers_own_erasures_only');
select tests.reset_actor();
select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from platform.retention_deferrals), 1, 'platform.rls.retention_deferrals_staff_reads');
select tests.act_as_staff(:'stf_qa');
select is((select count(*)::int from platform.retention_deferrals), 0, 'platform.rls.retention_deferrals_staff_without_grant_denied');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.retention_deferrals), 0, 'platform.rls.retention_deferrals_practitioner_denied');
select tests.reset_actor();
select * from tests.assert_append_only('platform.retention_deferrals');
select tests.act_as_system();
select is((select count(*)::int from platform.retention_deferrals), 1, 'platform.rls.retention_deferrals_system_reads');

select * from finish();
rollback;
