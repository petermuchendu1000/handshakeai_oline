-- work.lab_submission_v after 20261009150000: the lab sees its own pseudonym for the author (X10), never another
-- tenant's or a referee_network code, and the five definer-view conditions still hold.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.wrk_type_version('pairwise') as btv \gset
select tests.wrk_config(:'lab_a', :'btv') as bcv \gset
select tests.wrk_brief(tests.wrk_item(:'bcv'), :'prc') as brf \gset
select tests.wrk_open(:'brf') as wss \gset
select tests.wrk_submit(:'brf', :'wss') as sub \gset

insert into profile.pseudonyms (practitioner_id, audience_type, scope_id, code) values
  (:'prc', 'lab_org', :'lab_a', 'P-7K2Q'),
  (:'prc', 'lab_org', :'lab_b', 'P-9XWM'),
  (:'prc', 'referee_network', null, 'RF-4TZB');

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is((select pseudonym from work.lab_submission_v where submission_id = :'sub'), 'P-7K2Q',
          'work.lab_submission_v_shows_lab_pseudonym: the tenant''s own lab_org pseudonym');
select is((select count(*)::int from work.lab_submission_v where pseudonym in ('P-9XWM','RF-4TZB')), 0,
          'work.lab_submission_v_shows_lab_pseudonym: never another tenant''s or a referee_network code');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is((select count(*)::int from work.lab_submission_v), 0,
          'work.lab_submission_v_denies_other_tenants: still nothing without content:read');
select tests.act_as_lab(tests.lab_admin(:'lab_b'), :'lab_b');
select is((select count(*)::int from work.lab_submission_v where submission_id = :'sub'), 0,
          'work.lab_submission_v_denies_other_tenants: another tenant reads nothing, pseudonym or not');
select tests.reset_actor();

select is((select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'work.lab_submission_v'::regclass), 'work_lab_reader',
          'work.lab_submission_v: owner re-assigned to work_lab_reader after apply_schema_ownership');
select is((select count(*)::int from pg_class c where c.relowner = 'work_lab_reader'::regrole), 1,
          'work.lab_submission_v: work_lab_reader owns nothing else');
select ok(not has_schema_privilege('work_lab_reader', 'work', 'create'), 'work.lab_submission_v: the temporary CREATE grant was revoked');
select ok(pg_get_viewdef('work.lab_submission_v'::regclass) ~ 'profile\.pseudonyms' and pg_get_viewdef('work.lab_submission_v'::regclass) ~ 'lab_org',
          'work.lab_submission_v: joins the lab_org pseudonyms 11 grants to work_lab_reader');

select * from finish();
rollback;
