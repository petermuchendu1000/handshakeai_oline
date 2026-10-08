-- platform.reference_codes (26 §2.2, §4.9): ERR- codes recorded on any request path; support reads them.
begin;
select plan(6);

select tests.make_staff(array['support_agent']) as stf_support \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset
select tests.act_as_anon();
select platform.record_error_reference(gen_random_uuid(), 'INTERNAL', 500, 'S-07', 'header') as ref \gset
select ok(app.is_ref(:'ref', 'ERR'), 'platform.reference_codes.err_code_format');
select tests.reset_actor();
select is((select actor_kind from platform.reference_codes where code = :'ref'), 'anonymous', 'platform.reference_codes.actor_kind_recorded');
select tests.act_as_staff(:'stf_support');
select is((select count(*)::int from platform.reference_codes where code = :'ref'), 1, 'platform.rls.reference_codes_support_reads');
select tests.act_as_staff(:'stf_qa');
select is((select count(*)::int from platform.reference_codes), 0, 'platform.rls.reference_codes_other_staff_denied');
select tests.act_as_anon();
select throws_ok($$ select * from platform.reference_codes $$, '42501', null, 'platform.rls.reference_codes_anon_denied');
select tests.act_as_system();
select is((select count(*)::int from platform.reference_codes where code = :'ref'), 1, 'platform.rls.reference_codes_system_reads');

select * from finish();
rollback;
