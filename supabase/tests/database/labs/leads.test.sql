-- labs.leads (13 §2.2, §3.2, §6.2): staff-only pre-tenant leads; one open lead per email; retention deletes
-- unconverted leads only.
begin;
\ir _fixtures.psql
select plan(9);

select tests.make_tenant('A') as lab_a \gset
select tests.make_staff(array['delivery_lead']) as dl \gset
select tests.make_staff(array['support_agent']) as support \gset
select tests.make_practitioner() as prc \gset

select tests.act_as_writer('labs');
insert into labs.leads (work_email, email_domain, full_name, organisation_name, organisation_type, consent_version_id)
values ('canary@example.test', 'example.test', 'CANARY LEAD', 'Canary Org', 'frontier_lab', gen_random_uuid()) returning id as lead \gset
select tests.reset_actor();

select ok((select ref ~ '^LD-[0-9A-HJKMNP-TV-Z]{6}$' from labs.leads where id = :'lead'), 'labs.leads_ref_is_random_crockford');
select throws_like($$ insert into labs.leads (work_email, email_domain, full_name, organisation_name, organisation_type, consent_version_id)
                      values ('CANARY@example.test', 'example.test', 'X', 'Y', 'other', gen_random_uuid()) $$,
                   '%ck_leads__work_email%', 'labs.leads_work_email_lower_case');
select throws_like($$ insert into labs.leads (work_email, email_domain, full_name, organisation_name, organisation_type, consent_version_id)
                      values ('canary@example.test', 'example.test', 'X', 'Y', 'other', gen_random_uuid()) $$,
                   '%uq_leads__open_email%', 'labs.leads_one_open_lead_per_email');

select tests.act_as_staff(:'dl');
select is(tests.visible_count('labs.leads'), 1, 'labs.rls.leads_staff_with_grant_reads');
select tests.act_as_staff(:'support');
select is(tests.visible_count('labs.leads'), 0, 'labs.rls.leads_staff_without_grant_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('labs.leads'), 0, 'labs.rls.leads_lab_denied');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('labs.leads'), 0, 'labs.rls.leads_practitioner_denied');
select tests.act_as_system();
select is(tests.visible_count('labs.leads'), 1, 'labs.rls.leads_system_reads');
select tests.act_as_retention();
select lives_ok(format($$ delete from labs.leads where id = %L $$, :'lead'), 'labs.rls.leads_retention_deletes_unconverted');

select * from finish();
rollback;
