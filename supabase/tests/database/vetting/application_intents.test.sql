-- vetting.application_intents (12 §2.2, E-01): system-only, LinkedIn or declaration, eligibility acknowledged,
-- one open intent per email and target, purge of expired or converted intents by app_retention only.
begin;
\ir _fixtures.psql
select plan(9);

select tests.make_practitioner() as prc \gset
select tests.make_staff(array['vetting_reviewer']) as rev \gset
select encode(sha256('canary@example.test'::bytea), 'hex') as email_hash, gen_random_uuid() as panel \gset

select tests.act_as_writer('vetting');
insert into vetting.application_intents (email_sha256, target_type, panel_id, display_name, declares_no_linkedin, agreement_version_id,
                                         eligibility_ack, source, expires_at)
values (:'email_hash', 'panel', :'panel', 'CANARY APPLICANT', true, gen_random_uuid(), true, 'panel_page', now() + interval '7 days')
returning id as api \gset
select throws_like(format($$ insert into vetting.application_intents (email_sha256, target_type, panel_id, display_name, agreement_version_id,
                               eligibility_ack, source, expires_at) values (%L, 'panel', %L, 'X', gen_random_uuid(), true, 'direct', now() + interval '1 day') $$,
                          :'email_hash', :'panel'), '%ck_application_intents__linkedin_or_declaration%', 'vetting.application_intents_linkedin_or_declaration');
select throws_like(format($$ insert into vetting.application_intents (email_sha256, target_type, panel_id, display_name, declares_no_linkedin,
                               agreement_version_id, source, expires_at) values (%L, 'panel', gen_random_uuid(), 'X', true, gen_random_uuid(), 'direct', now()) $$,
                          :'email_hash'), '%ck_application_intents__eligibility_ack%', 'vetting.application_intents_eligibility_acknowledged');
select throws_like(format($$ insert into vetting.application_intents (email_sha256, target_type, panel_id, display_name, declares_no_linkedin,
                               agreement_version_id, eligibility_ack, source, expires_at) values (%L, 'panel', %L, 'X', true, gen_random_uuid(), true,
                               'direct', now() + interval '1 day') $$, :'email_hash', :'panel'),
                   '%uq_application_intents__open_target%', 'vetting.application_intents_one_open_per_email_and_target');
select tests.reset_actor();

select tests.act_as_practitioner(:'prc');
select throws_like($$ select count(*) from vetting.application_intents $$, '%permission denied%', 'vetting.rls.application_intents_practitioner_denied');
select tests.act_as_staff(:'rev');
select throws_like($$ select count(*) from vetting.application_intents $$, '%permission denied%', 'vetting.rls.application_intents_staff_denied');
select tests.act_as_anon();
select throws_like($$ select count(*) from vetting.application_intents $$, '%permission denied%', 'vetting.rls.application_intents_anon_denied');
select tests.act_as_system();
select is(tests.visible_count('vetting.application_intents'), 1, 'vetting.rls.application_intents_system_reads');
select tests.act_as_retention();
delete from vetting.application_intents where id = :'api';
select is((select count(*)::int from vetting.application_intents where id = :'api'), 1, 'vetting.rls.application_intents_retention_keeps_unexpired');
select tests.reset_actor();
update vetting.application_intents set expires_at = now() - interval '1 minute' where id = :'api';
select tests.act_as_retention();
delete from vetting.application_intents where id = :'api';
select tests.reset_actor();
select is((select count(*)::int from vetting.application_intents where id = :'api'), 0, 'vetting.rls.application_intents_retention_purges_expired');

select * from finish();
rollback;
