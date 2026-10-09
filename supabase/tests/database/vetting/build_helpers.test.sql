-- 12 build helpers (20261009120000): engagement links readable without tenant data by applicants and anonymous
-- visitors through the definer helper; the step templates and D-47 fields are seeded as operational parameters.
begin;
\ir _fixtures.psql
select plan(7);

select gen_random_uuid() as field \gset
select gen_random_uuid() as eng \gset
select tests.make_tenant('A') as lab_a \gset
select tests.vetting_qualification(:'field') as qav \gset
select qualification_id as qal from vetting.qualification_versions where id = :'qav' \gset
insert into vetting.qualification_engagements (qualification_id, lab_org_id, engagement_id, accepted_band_code)
values (:'qal', :'lab_a', :'eng', 'meets');
select tests.make_practitioner() as prc \gset

select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from vetting.qualification_engagements), 0, 'vetting.engagement_links_table_staff_only (practitioner reads no rows)');
select is((select accepted_band_code from vetting.engagement_qualification_links(:'eng')), 'meets', 'vetting.engagement_links_helper_for_applicants');
select tests.act_as_anon();
select is((select count(*)::int from vetting.engagement_qualification_links(:'eng')), 1, 'vetting.engagement_links_helper_public');
select tests.reset_actor();
select is((select count(*)::int from vetting.engagement_qualification_links(gen_random_uuid())), 0, 'vetting.engagement_links_helper_unknown_engagement');

select ok((select value ? 'profile' and value ? 'decision' from platform.get_parameter('vetting.step_templates')), 'vetting.step_templates_seeded');
select is((select (value -> 'background_check' ->> 'is_paid')::boolean from platform.get_parameter('vetting.step_templates')), true, 'vetting.step_templates_paid_background_check');
select is((select value from platform.get_parameter('vetting.second_reviewer_decline_fields')), '["medicine", "law"]'::jsonb, 'vetting.d47_second_reviewer_fields_seeded');

select * from finish();
rollback;
